"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Copy, MessageSquare, QrCode, Share2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useCreateRoom } from "@/hooks/useRooms";
import { uploadFile } from "@/api/files.api";
import { getRoomDetail } from "@/api/rooms.api";
import { Avatar } from "@/components/Avatar";
import { formatBytes, roomPath, splitFilename } from "@/lib/format";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

const MAX_UPLOAD = 50 * 1024 * 1024; // matches the server's MAX_FILE_SIZE

type Phase = "idle" | "sending" | "done";
interface Room { code: string; name: string; expires_at?: number }
interface Sent { name: string; size: number }
interface QS { phase: Phase; room: Room | null; files: Sent[]; current: number; failed: string[]; progress: number }

// The share card lives outside React: browsing to a guide and back (client navigation) keeps
// the upload running and the code on screen. A finished card is also kept in sessionStorage so
// a refresh doesn't lose it. A half-done upload can't survive a refresh: beforeunload warns.
const IDLE: QS = { phase: "idle", room: null, files: [], current: 0, failed: [], progress: 0 };
const KEY = "quicksend";
let qs: QS | null = null; // null until first read on the client
const subs = new Set<() => void>();
function read(): QS {
  if (qs) return qs;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null") as QS | null;
    const open = saved?.room?.expires_at ? saved.room.expires_at > Date.now() / 1000 : false;
    qs = saved?.phase === "done" && open ? saved : IDLE;
  } catch {
    qs = IDLE;
  }
  return qs;
}
function setQs(patch: Partial<QS>) {
  qs = { ...read(), ...patch };
  try {
    if (qs.phase === "done") sessionStorage.setItem(KEY, JSON.stringify(qs));
    else sessionStorage.removeItem(KEY);
  } catch {
    // private mode / storage full: the card just won't survive a refresh
  }
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/**
 * Drop a file, get a code. The room is created first (one quick request), so the code is on
 * screen to share while the files are still uploading: whoever joins sees them land live.
 *
 * Low-end friendly: files upload one at a time (no bandwidth fight on slow links, and the bar
 * means something), progress renders at most once per frame, animations are CSS/SVG only.
 */
export function QuickSend({ onStartChat, incoming }: { onStartChat: () => void; incoming?: File[] | null }) {
  const router = useRouter();
  const createRoom = useCreateRoom();
  const inputRef = useRef<HTMLInputElement>(null);

  const { phase, room, files, current, failed, progress } = useSyncExternalStore(subscribe, read, () => IDLE); // progress: 0..1 over all bytes
  const [dragging, setDragging] = useState(false);

  const busy = phase === "sending";
  const joined = useJoined(room?.code);

  // Leaving mid-upload would cut the file off: ask first
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const send = useCallback(
    async (picked: File[]) => {
      if (busy || !picked.length) return;
      const tooBig = picked.filter((f) => f.size > MAX_UPLOAD);
      const ok = picked.filter((f) => f.size <= MAX_UPLOAD && f.size > 0);
      if (tooBig.length) toast.error(`${tooBig.length === 1 ? tooBig[0].name : `${tooBig.length} files`} over 50 MB, skipped`);
      if (!ok.length) return;

      setQs({ ...IDLE, phase: "sending", files: ok.map((f) => ({ name: f.name, size: f.size })) });

      let r: Room;
      try {
        r = await createRoom.mutateAsync(undefined);
        setQs({ room: { code: r.code, name: r.name, expires_at: r.expires_at } });
      } catch (err) {
        setQs(IDLE);
        return void toast.error((err as Error).message || "Couldn't start sharing. Try again.");
      }

      const total = ok.reduce((s, f) => s + f.size, 0);
      let doneBytes = 0;
      let frame = 0;
      let latest = 0;
      const bad: string[] = [];
      for (let i = 0; i < ok.length; i++) {
        setQs({ current: i });
        try {
          const res = await uploadFile(r.code, ok[i], false, (f) => {
            latest = (doneBytes + f * ok[i].size) / total;
            // XHR can fire progress hundreds of times a second: paint once per frame
            frame ||= requestAnimationFrame(() => {
              frame = 0;
              setQs({ progress: latest });
            });
          });
          if (res.ok === false) throw new Error(res.error.message);
        } catch {
          bad.push(ok[i].name);
        }
        doneBytes += ok[i].size;
        setQs({ progress: doneBytes / total });
      }
      cancelAnimationFrame(frame);
      setQs({ failed: bad, phase: "done" });
      if (bad.length === ok.length) toast.error("Upload failed. Check your connection and try again.");
    },
    [busy, createRoom]
  );

  // Files from the phone's share sheet: start sharing them straight away
  const sentIncoming = useRef<File[] | null>(null);
  useEffect(() => {
    if (!incoming || sentIncoming.current === incoming) return;
    sentIncoming.current = incoming;
    send(incoming);
  }, [incoming, send]);

  // Paste a file anywhere on the page (screenshots straight from the clipboard)
  useEffect(() => {
    if (phase !== "idle") return;
    const onPaste = (e: ClipboardEvent) => {
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (pasted.length) {
        e.preventDefault();
        send(pasted);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [phase, send]);

  // Drop anywhere on the page, not just on the box
  useEffect(() => {
    if (phase !== "idle") return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => hasFiles(e) && (depth++, setDragging(true));
    const leave = (e: DragEvent) => hasFiles(e) && --depth <= 0 && ((depth = 0), setDragging(false));
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      send(Array.from(e.dataTransfer!.files));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [phase, send]);

  const reset = () => setQs(IDLE);

  if (phase === "idle") {
    return (
      <>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Choose files to share"
          className={cn(
            "group flex w-full flex-col items-center justify-center gap-3 rounded-xl border-[1.5px] border-dashed px-4 py-6 text-center outline-none transition-colors active:scale-[0.99] sm:py-8",
            "focus-visible:ring-2 focus-visible:ring-ring",
            dragging ? "border-primary bg-primary/[0.06]" : "hover:border-foreground/30 hover:bg-accent/60"
          )}
        >
          <UploadArt dragging={dragging} />
          <span className="space-y-1">
            <span className="block font-medium">
              {dragging ? "Drop to share" : (
                <>
                  <span className="[@media(pointer:coarse)]:hidden">Drop files to share</span>
                  <span className="hidden [@media(pointer:coarse)]:inline">Tap to choose files</span>
                </>
              )}
            </span>
            <span className="block text-sm text-muted-foreground">
              <span className="[@media(pointer:coarse)]:hidden">
                or <span className="text-foreground underline underline-offset-2">browse</span>, or paste.{" "}
              </span>
              Up to 50 MB each.
            </span>
          </span>
        </button>
        {/* Chat-first people need a real button, not a text link. Hidden once an upload starts. */}
        <Button variant="outline" className="mt-3 h-11 w-full" onClick={onStartChat}>
          <MessageSquare />
          Start a chat room
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            send(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </>
    );
  }

  const path = room ? roomPath(room) : "";
  const allFailed = phase === "done" && failed.length === files.length;
  const total = files.reduce((s, f) => s + f.size, 0);
  return (
    <div className="qs-pop space-y-4" aria-live="polite">
      <div className="flex items-center gap-4">
        <ProgressRing value={progress} working={phase === "sending"} showPercent={!!room} done={phase === "done" && !allFailed} failed={allFailed} />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {phase === "sending"
              ? `Uploading ${files.length > 1 ? `${current + 1} of ${files.length}` : ""}`.trim()
              : allFailed
                ? "Upload failed"
                : failed.length
                  ? `${files.length - failed.length} of ${files.length} shared`
                  : "Ready to share"}
          </p>
          {phase === "sending" && !room ? (
            <p className="text-sm text-muted-foreground">Creating your room…</p>
          ) : failed.length && !allFailed ? (
            <p className="truncate text-sm text-muted-foreground">Couldn&apos;t upload {failed.join(", ")}</p>
          ) : (
            // Which file: the one uploading now, or the first one once done (+ how many others)
            <p className="flex min-w-0 items-baseline gap-1 whitespace-nowrap text-sm text-muted-foreground">
              <ShortName name={files[phase === "sending" ? current : 0]?.name ?? ""} />
              {phase !== "sending" && files.length > 1 && <span className="shrink-0">+ {files.length - 1} more</span>}
              <span className="shrink-0">
                · {phase === "sending" ? `${formatBytes(progress * total)} of ${formatBytes(total)}` : formatBytes(total)}
              </span>
            </p>
          )}
        </div>
        {phase === "done" && (
          <button onClick={reset} className="-m-1 rounded-md p-2.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Share something else">
            <X className="size-4" />
          </button>
        )}
      </div>

      {!allFailed && (
        <>
          <div className="rounded-lg bg-muted/60 px-3 py-3 text-center">
            <p className="text-xs text-muted-foreground">
              {phase === "sending" ? "Share this code now, files appear as they land" : "Code to share"}
            </p>
            {room ? (
              <p className="mt-1 font-mono text-[1.75rem] font-semibold tracking-[0.22em]">
                {room.code.split("").map((c, i) => (
                  <span key={i} className="qs-char inline-block" style={{ animationDelay: `${i * 45}ms` }}>
                    {c}
                  </span>
                ))}
              </p>
            ) : (
              <div className="mx-auto mt-2 flex h-[34px] w-fit items-center gap-2" aria-label="Getting your code">
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className="h-6 w-5 animate-pulse rounded bg-foreground/10" />
                ))}
              </div>
            )}
          </div>
          {room && <ShareActions path={path} code={room.code} />}
          {joined.length > 0 && (
            <div key={joined.length} className="qs-pop flex items-center gap-2.5 rounded-lg border border-success/30 bg-success/[0.07] px-3 py-2 text-sm" role="status">
              <span className="flex -space-x-2">
                {joined.slice(-3).map((n, i) => (
                  <Avatar key={i} name={n} className="size-6 text-[10px] ring-2 ring-card" />
                ))}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{joined.at(-1)}</span>
                {joined.length === 1 ? " joined" : ` and ${joined.length - 1} other${joined.length > 2 ? "s" : ""} are in`}
              </span>
              <span className="qs-ping size-2 shrink-0 rounded-full bg-success" aria-hidden />
            </div>
          )}
        </>
      )}

      <Button className="h-11 w-full" variant={allFailed ? "outline" : "default"} disabled={!room && !allFailed} onClick={allFailed ? reset : () => router.push(path)}>
        {allFailed ? "Try again" : "Open room"}
        {!allFailed && <ArrowRight />}
      </Button>
    </div>
  );
}

function ShareActions({ path, code }: { path: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const url = typeof window === "undefined" ? path : window.location.origin + path;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    if (!(await copyText(url))) return void toast.error("Couldn't copy the link");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const toggleQr = async () => {
    if (qr) return setQr(null);
    // Loaded only when asked for: keeps the qrcode library off the first page load
    const QRCode = (await import("qrcode")).default;
    setQr(await QRCode.toString(url, { type: "svg", margin: 4, errorCorrectionLevel: "M" }));
  };

  return (
    <>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={copy}>
          {copied ? <Check className="text-success" /> : <Copy />}
          {copied ? "Copied" : "Copy link"}
        </Button>
        {canShare && (
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => navigator.share({ title: "FastShare", text: `Files for you on FastShare (code ${code})`, url }).catch(() => {})}
          >
            <Share2 />
            Share
          </Button>
        )}
        <Button variant="outline" size="icon" className="size-10 shrink-0" onClick={toggleQr} aria-label={qr ? "Hide QR code" : "Show QR code"} aria-pressed={!!qr}>
          <QrCode />
        </Button>
      </div>
      {qr && (
        <div
          className="qs-pop mx-auto aspect-square w-full max-w-[200px] rounded-xl bg-white p-0.5 [&_svg]:h-full [&_svg]:w-full"
          role="img"
          aria-label={`QR code for room ${code}`}
          // SVG generated locally by the qrcode library from our own URL
          dangerouslySetInnerHTML={{ __html: qr }}
        />
      )}
    </>
  );
}

/**
 * Upload ring. While anything is in flight a glowing arc keeps orbiting, so a slow network
 * (or a browser that reports progress in big jumps) never looks frozen; the real fill and a
 * percentage sit on top. Glow is a wide faint stroke, not a CSS filter: cheap on low-end GPUs.
 */
function ProgressRing({ value, working, showPercent, done, failed }: { value: number; working: boolean; showPercent: boolean; done: boolean; failed: boolean }) {
  const C = 2 * Math.PI * 20;
  const pct = Math.round(Math.min(1, value) * 100);
  return (
    <div className="relative size-12 shrink-0" aria-hidden>
      <svg viewBox="0 0 48 48" className="size-full -rotate-90 overflow-visible">
        <circle cx="24" cy="24" r="20" className="fill-none stroke-muted" strokeWidth="4" />
        {working && (
          <g className="qs-orbit">
            <circle cx="24" cy="24" r="20" className="fill-none stroke-primary/20" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${C * 0.2} ${C}`} />
            <circle cx="24" cy="24" r="20" className="fill-none stroke-primary/60" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${C * 0.2} ${C}`} />
          </g>
        )}
        <circle
          cx="24" cy="24" r="20"
          className={cn("fill-none transition-[stroke-dashoffset] duration-300 ease-out", failed ? "stroke-destructive" : done ? "stroke-success" : "stroke-primary")}
          strokeWidth="4" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, value))}
          // Hide the round cap's dot at 0%
          opacity={value > 0 || done || failed ? 1 : 0}
        />
        {done && <path d="M16 25 l5.5 5.5 L32 19" className="qs-check fill-none stroke-success" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" transform="rotate(90 24 24)" />}
        {failed && <path d="M18 18 L30 30 M30 18 L18 30" className="fill-none stroke-destructive" strokeWidth="3.5" strokeLinecap="round" transform="rotate(90 24 24)" />}
      </svg>
      {working && showPercent && (
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums">{pct}%</span>
      )}
    </div>
  );
}

/** Stacked documents with an arrow that lifts out: bobs gently, rises on drag-over. */
function UploadArt({ dragging }: { dragging: boolean }) {
  return (
    <svg viewBox="0 0 96 72" className="h-16 w-24" aria-hidden>
      <g className={cn("qs-sheets", dragging && "qs-sheets-open")}>
        <rect x="22" y="14" width="36" height="46" rx="5" className="qs-sheet-back fill-muted stroke-border" />
        <rect x="38" y="14" width="36" height="46" rx="5" className="qs-sheet-mid fill-muted stroke-border" />
        <rect x="30" y="10" width="36" height="48" rx="5" className="fill-card stroke-foreground/25" />
        <rect x="37" y="42" width="22" height="3" rx="1.5" className="fill-border" />
        <rect x="37" y="48" width="14" height="3" rx="1.5" className="fill-border" />
      </g>
      <g className={cn("qs-arrow", dragging && "qs-arrow-up")}>
        <circle cx="48" cy="28" r="11" className="fill-primary" />
        <path d="M48 33.5 v-11 M43 27 l5-5 5 5" className="fill-none stroke-primary-foreground" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/**
 * Names of people who joined my new room, live. Listens on the room's realtime channel for the
 * server's "join" signal, then reads the member list (the signal carries no names by design).
 * Supabase is imported only once a room exists, keeping it off the home page's first load.
 */
function useJoined(code: string | undefined) {
  // Keyed by room, so sharing again starts from nobody without resetting state in the effect
  const [state, setState] = useState<{ code?: string; names: string[] }>({ names: [] });
  useEffect(() => {
    if (!code) return;
    let stop = () => {};
    let cancelled = false;
    const refresh = async () => {
      const res = await getRoomDetail(code).catch(() => null);
      if (!cancelled && res?.ok) setState({ code, names: res.data.members.filter((m) => !m.me).sort((a, b) => a.joined_at - b.joined_at).map((m) => m.name) });
      return res?.ok ? res.data.realtime_key : undefined;
    };
    (async () => {
      const key = await refresh();
      const supabase = key && (await import("@/lib/supabase-browser")).getBrowserSupabase();
      if (!supabase || cancelled) return;
      const channel = supabase
        .channel(`room:${key}`)
        .on("broadcast", { event: "room" }, ({ payload }) => payload?.op === "join" && refresh())
        .subscribe();
      stop = () => void supabase.removeChannel(channel);
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [code]);
  return state.code === code ? state.names : [];
}

// Long names cut in the middle of the name, never the extension: "holiday-vid….mp4"
// (same idea as FilesPanel's FileName, kept here so the home page doesn't load FilesPanel)
function ShortName({ name }: { name: string }) {
  const { base, ext } = splitFilename(name);
  return (
    <span className="flex min-w-0 text-foreground/80" title={name}>
      <span className="truncate">{base}</span>
      <span className="shrink-0">{ext}</span>
    </span>
  );
}
