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
 * The receiver either streams to a file on disk (accept with a sink, desktop Chrome/Edge) or holds
 * the file in memory and saves it at the end (everything else; fine up to ~1-2 GB).
 */

type Send = (to: number, data: Record<string, unknown>) => boolean;

export interface IncomingOffer {
  id: string;
  from: number;
  fromName: string;
  name: string;
  size: number;
}

/** Where the receiver writes chunks as they arrive (a FileSystemWritableFileStream). */
export interface Sink {
  write(data: ArrayBuffer): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

interface Callbacks {
  onIncoming: (offer: IncomingOffer) => void;
  /** The direct connection is open and bytes are starting to flow */
  onOpen: (id: string) => void;
  /** Bytes the other side has (sender: handed to the network; receiver: arrived) */
  onProgress: (id: string, bytes: number) => void;
  /** file is null when it was streamed straight to disk */
  onReceived: (id: string, file: File | null) => void;
  onSent: (id: string) => void;
  onFail: (id: string, reason: string) => void;
}

/** Messages up to 256 KB where both browsers allow it (Chrome), else whatever the peer advertises */
const MAX_CHUNK = 256 * 1024;
/** Read the file in big blocks (one disk read per 4 MB) and prefetch the next while sending */
const BLOCK = 4 * 1024 * 1024;
/** Keep up to 8 MB queued so the link never idles; Chrome closes the channel past 16 MB */
const HIGH_WATER = 8 * 1024 * 1024;
const LOW_WATER = 2 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 15_000;
const ACCEPT_TIMEOUT_MS = 60_000;
const CONFIRM_TIMEOUT_MS = 30_000;
const STUN = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

interface Session {
  id: string;
  peer: number;
  role: "send" | "receive";
  file?: File;
  name: string;
  size: number;
  pc?: RTCPeerConnection;
  dc?: RTCDataChannel;
  pendingIce: RTCIceCandidateInit[];
  received: ArrayBuffer[];
  sink?: Sink;
  writes: Promise<void>;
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

  private session(id: string, peer: number, role: Session["role"], name: string, size: number, file?: File): Session {
    const s: Session = { id, peer, role, file, name, size, pendingIce: [], received: [], writes: Promise.resolve(), bytes: 0 };
    this.sessions.set(id, s);
    return s;
  }

  /** Offer a file to a member; they get an Accept / Decline prompt. Returns the transfer id. */
  offer(to: number, file: File): string {
    const id = crypto.randomUUID();
    const s = this.session(id, to, "send", file.name, file.size, file);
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

  /** sink: stream to disk instead of memory (pass one from showSaveFilePicker) */
  accept(id: string, sink?: Sink) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.sink = sink;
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

  /** Either side, at any point */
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
        this.session(id, sig.from, "receive", name, size);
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
        if (s && s.peer === sig.from) this.fail(s, "They declined", false);
        return;
      case "cancel":
        if (s && s.peer === sig.from) {
          const why = typeof sig.why === "string" ? sig.why.slice(0, 140) : "";
          this.fail(s, why ? `Stopped on their side: ${why}` : "They cancelled the transfer", false);
        }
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
        s.dc = dc;
        dc.binaryType = "arraybuffer";
        dc.onopen = () => {
          clearTimeout(s.timer);
          this.cb.onOpen(s.id);
        };
        dc.onmessage = (m) => {
          if (typeof m.data === "string") return m.data === "done" ? void this.finishReceive(s) : undefined;
          const buf = m.data as ArrayBuffer;
          if (s.sink) {
            const sink = s.sink;
            s.writes = s.writes.then(() => sink.write(buf));
            s.writes.catch(() => this.fail(s, "Couldn't write the file to disk"));
          } else s.received.push(buf);
          s.bytes += buf.byteLength;
          this.cb.onProgress(s.id, s.bytes);
        };
      };
    }
    return pc;
  }

  private armConnectTimeout(s: Session) {
    clearTimeout(s.timer);
    s.timer = setTimeout(
      () => this.fail(s, "Couldn't connect directly. Direct send only works when both devices can reach each other, usually the same Wi-Fi."),
      CONNECT_TIMEOUT_MS
    );
  }

  /** Sender: stream the file in chunks, pausing while the channel's buffer is full. */
  private pump(s: Session, dc: RTCDataChannel) {
    s.dc = dc;
    dc.bufferedAmountLowThreshold = LOW_WATER;
    const drained = () =>
      new Promise<void>((resolve) => {
        dc.addEventListener("bufferedamountlow", () => resolve(), { once: true });
        dc.addEventListener("close", () => resolve(), { once: true });
      });
    // The receiver confirms once it has every byte (and saved it), so we don't close too early
    dc.onmessage = (m) => {
      if (m.data !== "got" || s.done) return;
      this.cb.onSent(s.id);
      this.cleanup(s);
    };
    dc.onopen = async () => {
      clearTimeout(s.timer);
      this.cb.onOpen(s.id);
      const file = s.file!;
      const chunk = Math.min(MAX_CHUNK, s.pc?.sctp?.maxMessageSize || 64 * 1024);
      try {
        let next = file.slice(0, BLOCK).arrayBuffer();
        for (let offset = 0; offset < s.size; offset += BLOCK) {
          const block = await next;
          if (offset + BLOCK < s.size) next = file.slice(offset + BLOCK, offset + 2 * BLOCK).arrayBuffer();
          for (let i = 0; i < block.byteLength; i += chunk) {
            if (s.done) return;
            if (dc.bufferedAmount > HIGH_WATER) await drained();
            if (dc.readyState !== "open") throw new Error("closed");
            dc.send(new Uint8Array(block, i, Math.min(chunk, block.byteLength - i)));
            this.cb.onProgress(s.id, Math.min(s.size, Math.max(0, offset + i + chunk - dc.bufferedAmount)));
          }
        }
        dc.send("done");
        s.timer = setTimeout(() => this.fail(s, "They didn't confirm they got the whole file"), CONFIRM_TIMEOUT_MS);
      } catch {
        this.fail(s, "The transfer was interrupted");
      }
    };
  }

  private async finishReceive(s: Session) {
    if (s.done) return;
    if (s.bytes !== s.size) return this.fail(s, "The file arrived incomplete");
    let file: File | null = null;
    try {
      if (s.sink) {
        await s.writes;
        await s.sink.close();
        s.sink = undefined;
      } else {
        file = new File(s.received, s.name);
        s.received = [];
      }
    } catch {
      return this.fail(s, "Couldn't write the file to disk");
    }
    if (s.done) return;
    if (s.dc?.readyState === "open") s.dc.send("got");
    this.cb.onReceived(s.id, file);
    // Give "got" a moment to reach the sender before the connection closes
    this.cleanup(s, 1000);
  }

  /** tell: let the other device know why (skip when they told us) */
  private fail(s: Session, reason: string, tell = true) {
    if (s.done) return;
    if (tell) this.send(s.peer, { t: "cancel", id: s.id, why: reason });
    if (s.pc) console.warn("[direct-send] failed", { reason, ice: s.pc.iceConnectionState, gathering: s.pc.iceGatheringState });
    this.cb.onFail(s.id, reason);
    this.cleanup(s);
  }

  private cleanup(s: Session, closeAfterMs = 0) {
    s.done = true;
    clearTimeout(s.timer);
    s.sink?.abort().catch(() => {});
    s.received = [];
    const pc = s.pc;
    if (closeAfterMs) setTimeout(() => pc?.close(), closeAfterMs);
    else pc?.close();
    this.sessions.delete(s.id);
  }

  destroy() {
    for (const s of this.sessions.values()) this.cleanup(s);
  }
}
