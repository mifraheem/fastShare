/**
 * Direct send: a file goes straight from one browser to another (WebRTC data channel),
 * never touching the server or storage, so there's no 50 MB cap and nothing is kept.
 *
 * Signalling (offer/accept/SDP/ICE) rides the room's private realtime channel, addressed to one member.
 * STUN only (no TURN): browsers hide local IPs behind mDNS ".local" names that many phones/routers
 * can't resolve, so with no STUN a same-Wi-Fi pair often had zero usable candidates. STUN just tells
 * each browser its address; the bytes still go device to device. Without TURN there's no relay, so
 * when no direct path exists it fails fast (the UI then offers a normal upload).
 *
 * ponytail: the receiver holds the whole file in memory before saving; fine up to ~1-2 GB,
 * stream to disk (File System Access API) if people start sending bigger files.
 */

type Send = (to: number, data: Record<string, unknown>) => boolean;

export interface IncomingOffer {
  id: string;
  from: number;
  fromName: string;
  name: string;
  size: number;
}

interface Callbacks {
  onIncoming: (offer: IncomingOffer) => void;
  /** 0..1, for either direction */
  onProgress: (id: string, fraction: number) => void;
  onReceived: (id: string, file: File) => void;
  onSent: (id: string) => void;
  onFail: (id: string, reason: string) => void;
}

const CHUNK = 64 * 1024;
const HIGH_WATER = 4 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 15_000;
const ACCEPT_TIMEOUT_MS = 60_000;
const STUN = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

interface Session {
  id: string;
  peer: number;
  role: "send" | "receive";
  file?: File;
  name: string;
  size: number;
  pc?: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
  received: ArrayBuffer[];
  bytes: number;
  timer?: ReturnType<typeof setTimeout>;
  done?: boolean;
}

export const directSendSupported = () => typeof RTCPeerConnection !== "undefined";

export class DirectSend {
  private sessions = new Map<string, Session>();

  /**
   * nameCodec: encrypted rooms encrypt the file name before it crosses the realtime channel
   * (the file bytes themselves go peer to peer over DTLS).
   */
  constructor(
    private send: Send,
    private myName: () => string,
    private cb: Callbacks,
    private nameCodec?: () => Promise<{ encode: (n: string) => Promise<string>; decode: (n: string) => Promise<string> } | null>
  ) {}

  /** Offer a file to a member; they get an Accept / Decline prompt. Returns the transfer id. */
  offer(to: number, file: File): string {
    const id = crypto.randomUUID();
    const s: Session = { id, peer: to, role: "send", file, name: file.name, size: file.size, pendingIce: [], received: [], bytes: 0 };
    this.sessions.set(id, s);
    void (async () => {
      const codec = await this.nameCodec?.();
      const name = codec ? await codec.encode(file.name) : file.name;
      if (!this.send(to, { t: "offer", id, name, size: file.size, fromName: this.myName() })) {
        return this.fail(s, "Not connected to the room right now");
      }
      s.timer = setTimeout(() => this.fail(s, "They didn't answer"), ACCEPT_TIMEOUT_MS);
    })();
    return id;
  }

  accept(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.makePeer(s);
    this.send(s.peer, { t: "accept", id });
    this.armConnectTimeout(s);
  }

  decline(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.send(s.peer, { t: "decline", id });
    this.cleanup(s);
  }

  cancel(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.send(s.peer, { t: "cancel", id });
    this.cleanup(s);
  }

  /** Feed every peer signal addressed to me into this. */
  async handle(sig: { from: number; [k: string]: unknown }) {
    const id = String(sig.id ?? "");
    const s = this.sessions.get(id);
    switch (sig.t) {
      case "offer": {
        if (this.sessions.has(id)) return;
        const size = Number(sig.size) || 0;
        const codec = await this.nameCodec?.();
        const raw = String(sig.name ?? "file");
        const name = (codec ? await codec.decode(raw) : raw).replace(/[\\/]/g, "_").slice(0, 200) || "file";
        this.sessions.set(id, { id, peer: sig.from, role: "receive", name, size, pendingIce: [], received: [], bytes: 0 });
        this.cb.onIncoming({ id, from: sig.from, fromName: String(sig.fromName ?? "Someone").slice(0, 30), name, size });
        return;
      }
      case "accept": {
        if (!s || s.role !== "send" || s.peer !== sig.from) return;
        clearTimeout(s.timer);
        const pc = this.makePeer(s);
        const dc = pc.createDataChannel("file", { ordered: true });
        this.pump(s, dc);
        await pc.setLocalDescription(await pc.createOffer());
        this.send(s.peer, { t: "sdp", id, sdp: pc.localDescription?.toJSON() });
        this.armConnectTimeout(s);
        return;
      }
      case "decline":
        if (s && s.peer === sig.from) this.fail(s, "They declined");
        return;
      case "cancel":
        if (s && s.peer === sig.from) this.fail(s, "The transfer was cancelled");
        return;
      case "sdp": {
        if (!s?.pc || s.peer !== sig.from) return;
        const desc = sig.sdp as RTCSessionDescriptionInit;
        await s.pc.setRemoteDescription(desc);
        for (const c of s.pendingIce.splice(0)) await s.pc.addIceCandidate(c).catch(() => {});
        if (desc.type === "offer") {
          await s.pc.setLocalDescription(await s.pc.createAnswer());
          this.send(s.peer, { t: "sdp", id, sdp: s.pc.localDescription?.toJSON() });
        }
        return;
      }
      case "ice": {
        if (!s?.pc || s.peer !== sig.from) return;
        const c = sig.c as RTCIceCandidateInit;
        if (s.pc.remoteDescription) await s.pc.addIceCandidate(c).catch(() => {});
        else s.pendingIce.push(c);
        return;
      }
    }
  }

  private makePeer(s: Session) {
    const pc = new RTCPeerConnection({ iceServers: STUN });
    s.pc = pc;
    pc.onicecandidate = (e) => e.candidate && this.send(s.peer, { t: "ice", id: s.id, c: e.candidate.toJSON() });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") this.fail(s, "The direct connection dropped");
    };
    if (s.role === "receive") {
      pc.ondatachannel = (e) => {
        const dc = e.channel;
        dc.binaryType = "arraybuffer";
        dc.onopen = () => clearTimeout(s.timer);
        dc.onmessage = (m) => {
          if (typeof m.data === "string") return m.data === "done" ? this.finishReceive(s) : undefined;
          s.received.push(m.data as ArrayBuffer);
          s.bytes += (m.data as ArrayBuffer).byteLength;
          this.cb.onProgress(s.id, s.size ? s.bytes / s.size : 0);
        };
      };
    }
    return pc;
  }

  private armConnectTimeout(s: Session) {
    clearTimeout(s.timer);
    s.timer = setTimeout(
      () => this.fail(s, "Couldn't connect directly. Direct send only works when both devices are on the same network."),
      CONNECT_TIMEOUT_MS
    );
  }

  /** Sender: stream the file in chunks, pausing while the channel's buffer is full. */
  private pump(s: Session, dc: RTCDataChannel) {
    dc.bufferedAmountLowThreshold = HIGH_WATER / 4;
    dc.onopen = async () => {
      clearTimeout(s.timer);
      try {
        for (let offset = 0; offset < s.size; offset += CHUNK) {
          if (s.done) return;
          if (dc.bufferedAmount > HIGH_WATER) {
            await new Promise<void>((resolve) => dc.addEventListener("bufferedamountlow", () => resolve(), { once: true }));
          }
          dc.send(await s.file!.slice(offset, offset + CHUNK).arrayBuffer());
          this.cb.onProgress(s.id, Math.min(1, (offset + CHUNK) / s.size));
        }
        dc.send("done");
        // Let the buffer drain before closing
        while (dc.bufferedAmount > 0 && dc.readyState === "open") await new Promise((r) => setTimeout(r, 100));
        this.cb.onSent(s.id);
        this.cleanup(s);
      } catch {
        this.fail(s, "The transfer was interrupted");
      }
    };
  }

  private finishReceive(s: Session) {
    if (s.done) return;
    if (s.bytes !== s.size) return this.fail(s, "The file arrived incomplete");
    const file = new File(s.received, s.name);
    s.received = [];
    this.cb.onReceived(s.id, file);
    this.cleanup(s);
  }

  private fail(s: Session, reason: string) {
    if (s.done) return;
    if (s.pc) console.warn("[direct-send] failed", { reason, ice: s.pc.iceConnectionState, gathering: s.pc.iceGatheringState });
    this.cb.onFail(s.id, reason);
    this.cleanup(s);
  }

  private cleanup(s: Session) {
    s.done = true;
    clearTimeout(s.timer);
    s.pc?.close();
    this.sessions.delete(s.id);
  }

  destroy() {
    for (const s of this.sessions.values()) this.cleanup(s);
  }
}
