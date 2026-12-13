"use client";

import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import { format, isToday, isYesterday } from "date-fns";
import { ArrowLeft, Copy, Check, ArrowUp, ChevronDown, ArrowDown, Trash2, Plus, Lock, LockOpen, QrCode, FolderDown, Sparkles, Loader2, Paperclip, ClipboardPaste, UserPlus, Link2, WifiOff, Upload, Reply, X, Flame, Bell, BellOff, ShieldCheck, KeyRound, Hourglass } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DisplayNameBadge } from "@/components/DisplayNameBadge";
import { ChatMessage } from "@/components/ChatMessage";
import { FilesPanel, FileName, type UploadJob } from "@/components/FilesPanel";
import { ChatFile } from "@/components/ChatFile";
import { PeoplePanel } from "@/components/PeoplePanel";
import { NotesPanel } from "@/components/NotesPanel";
import { Input } from "@/components/ui/input";
import { QrInviteDialog } from "@/components/QrInviteDialog";
import { FilePreviewDialog, mimeFor } from "@/components/FilePreviewDialog";

import { useDisplayName } from "@/contexts/DisplayNameContext";
import { useRoomDetail, useDeleteRoom, useExtendRoom, useJoinRoom, useLockRoom, useCreateRoom, useRoomSettings, useMemberActions } from "@/hooks/useRooms";
import { useRoomMessages, useSendMessage, useUpdateMessage, useDeleteMessage, useToggleReaction } from "@/hooks/useMessages";
import { useRoomFiles, useUploadFile, useDeleteFile, useDownloadFile } from "@/hooks/useFiles";
import { useRoomRealtime } from "@/hooks/useRoomRealtime";
import { useQueryClient } from "@tanstack/react-query";
import { TextShimmer } from "@/components/wensity/text-shimmer";
import { sanitizeMessageHtml } from "@/lib/sanitize";
import { formatCountdown, roomPath, generateRoomName } from "@/lib/format";
import { detectSecret } from "@/lib/secrets";
import { setTabBadge, clearTabBadge } from "@/lib/tabBadge";
import { saveRoomZip } from "@/lib/saveRoom";
import { copyText, shareOrCopy } from "@/lib/clipboard";
import { summarizeRoom, postSeen, joinErrorKind, type RoomDetailMember } from "@/api/rooms.api";
import { fetchDecryptedFile } from "@/api/files.api";
import { keyFromLink, saveRoomKey, roomKeyText, e2eeSupported, E2EE_OVERHEAD, roomKey, encryptText, decryptText } from "@/lib/e2ee";
import { DirectSend, directSendSupported, type Sink } from "@/lib/directSend";
import { DirectTransferDialog, type Transfer } from "@/components/DirectTransferDialog";
import { formatBytes } from "@/lib/format";
import { htmlToPlainText, isHtml } from "@/lib/sanitize";
import { FileItem } from "@/api/files.api";
import { cn } from "@/lib/utils";

type Panel = "chat" | "files" | "notes" | "people";

const EXTEND_OPTIONS = [
  { label: "Add 15 minutes", minutes: 15 },
  { label: "Add 30 minutes", minutes: 30 },
  { label: "Add 1 hour", minutes: 60 },
] as const;

/** Clipboard screenshots arrive as "image.png": give them a findable name. */
const namePasted = (f: File) =>
  /^image\.\w+$/.test(f.name)
    ? new File([f], `Screenshot ${format(new Date(), "yyyy-MM-dd HH.mm.ss")}.${f.name.split(".").pop()}`, { type: f.type })
    : f;

const MAX_UPLOAD = 50 * 1024 * 1024;
/** Direct sends above this stream to disk when the browser has a save picker */
const STREAM_TO_DISK_OVER = 256 * 1024 * 1024;
type SavePicker = (o: { suggestedName: string }) => Promise<{ createWritable(): Promise<Sink> }>;
const savePicker: SavePicker | undefined =
  typeof window !== "undefined" ? (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker?.bind(window) : undefined;

/**
 * Inline image in the chat: only small images (a thumbnail costs the full file, so keep slow
 * connections fast), never one-time files (the server refuses those anyway), never encrypted
 * rooms (the bytes would need decrypting first).
 */
const THUMB_MAX = 2 * 1024 * 1024;
const thumbFor = (f: FileItem, encrypted: boolean) =>
  !encrypted && !f.once && f.size <= THUMB_MAX && /\.(png|jpe?g|gif|webp|avif)$/i.test(f.filename)
    ? `/api/files/${f.id}/download?thumb=1`
    : undefined;

// Browser online/offline, as a store (no effect + setState)
const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

const isTypingTarget = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable);

/** Caret to the end of a contentEditable */
const caretToEnd = (el: HTMLElement) => {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
};

const dayLabel = (date: Date) =>
  isToday(date) ? "Today" : isYesterday(date) ? "Yesterday" : format(date, "EEEE, MMMM d");

export default function RoomView() {
  const params = useParams<{ roomName: string; roomCode: string }>();
  const roomCode = params?.roomCode ?? "";
  const urlName = params?.roomName ? decodeURIComponent(params.roomName).replace(/-/g, " ") : "";
  const router = useRouter();

  const [panel, setPanel] = useState<Panel>("chat");
  const [composerEmpty, setComposerEmpty] = useState(true);
  const [copied, setCopied] = useState(false);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [qrOpen, setQrOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [secretPrompt, setSecretPrompt] = useState<{ content: string; label: string } | null>(null);
  const [summary, setSummary] = useState<{ loading: boolean; text?: string; failed?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [droppingFile, setDroppingFile] = useState(false);
  const [uploads, setUploads] = useState<UploadJob[]>([]);
  const [replyTo, setReplyTo] = useState<{ id: number; sender: string; text: string } | null>(null);
  const [burnNext, setBurnNext] = useState(false);
  const [sidePanel, setSidePanel] = useState<"files" | "notes">("files");
  const [notesVersion, setNotesVersion] = useState(0);
  const [pinDialog, setPinDialog] = useState<null | "set">(null);
  const [pinValue, setPinValue] = useState("");
  const [joinPin, setJoinPin] = useState("");
  const [joinNeedsPin, setJoinNeedsPin] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [keyVersion, setKeyVersion] = useState(0);
  const [notify, setNotify] = useState(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const uploadQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const uploadIdRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);

  const { displayName } = useDisplayName();
  const queryClient = useQueryClient();
  const { data: room, error: roomError, isLoading: roomLoading, refetch: refetchRoom } = useRoomDetail(roomCode || undefined);
  const deleteRoomMutation = useDeleteRoom();
  const extendRoomMutation = useExtendRoom();
  const joinRoomMutation = useJoinRoom();
  const lockRoomMutation = useLockRoom(roomCode);
  const createRoomMutation = useCreateRoom();
  const settingsMutation = useRoomSettings(roomCode);
  const memberActions = useMemberActions(roomCode);
  const toggleReaction = useToggleReaction(roomCode);
  const directRef = useRef<DirectSend | null>(null);

  // Encrypted rooms: take the key from the link (#k=…), keep it in this browser, and drop it from the address bar
  useEffect(() => {
    const k = keyFromLink(window.location.href);
    if (!k || !roomCode) return;
    saveRoomKey(roomCode, k);
    history.replaceState(null, "", window.location.pathname + window.location.search);
    queryClient.invalidateQueries({ queryKey: ["rooms", roomCode] });
    requestAnimationFrame(() => setKeyVersion((v) => v + 1));
  }, [roomCode, queryClient]);
  // keyVersion re-reads after a key arrives
  const roomKeyRaw = keyVersion >= 0 && typeof window !== "undefined" ? roomKeyText(roomCode) : null;
  const needsKey = !!room?.encrypted && (!roomKeyRaw || !e2eeSupported());

  // Quiet-close rooms move their close time on every activity, so for them only the server's word counts
  const closed = !!room && (room.expired || (timeLeft === 0 && room.idle_secs == null));
  // Only load messages/files once we know we're a member of an open room
  const activeCode = room && !closed && !needsKey ? roomCode : "";
  const myMemberId = room?.members.find((m) => m.me)?.id;
  const me = useMemo(() => (myMemberId != null ? { id: myMemberId, name: displayName } : null), [myMemberId, displayName]);

  const refreshFiles = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["rooms", roomCode, "files"] }),
    [queryClient, roomCode]
  );

  // Realtime: instant signals, presence and typing; polling only as a fallback while disconnected.
  // (Handlers run after render, so they can use fetchNewer/resync declared just below.)
  const realtime = useRoomRealtime(closed ? undefined : room?.realtime_key, me, {
    onMessages: (s) => {
      if (s.op === "insert") {
        fetchNewer();
        if (room?.idle_secs != null) refetchRoom(); // activity pushed the close time
        if (s.by !== myMemberId) notifyBackground(`New message in ${room?.name ?? "your room"}`, "Open FastShare to read it.");
      } else resync();
    },
    onFiles: () => {
      refreshFiles();
      if (room?.idle_secs != null) refetchRoom();
    },
    onRoom: (s) => {
      if (s.op === "delete") {
        toast("The owner deleted this room");
        router.push("/");
      } else if (s.op === "members" && s.removed != null && s.removed === myMemberId) {
        toast.error("You were removed from this room");
        router.push("/");
      } else refetchRoom();
    },
    onNotes: (v) => setNotesVersion((cur) => Math.max(cur, v)),
    onPeer: (sig) => void directRef.current?.handle(sig),
    onConnected: () => {
      fetchNewer();
      refreshFiles();
      refetchRoom();
    },
  });
  const live = realtime.connected;
  const messagesQuery = useRoomMessages(activeCode, { live });
  const { fetchNewer, resync } = messagesQuery;

  const typers = realtime.typingNames;
  const typingLabel =
    typers.length === 0
      ? ""
      : typers.length === 1
        ? `${typers[0]} is typing…`
        : typers.length === 2
          ? `${typers[0]} and ${typers[1]} are typing…`
          : "Several people are typing…";

  const { data: messagesData, isLoading: messagesLoading } = messagesQuery;
  const sendMessageMutation = useSendMessage(roomCode, me);
  const updateMessageMutation = useUpdateMessage(roomCode);
  const deleteMessageMutation = useDeleteMessage(roomCode);
  const messages = useMemo(() => messagesData?.messages ?? [], [messagesData]);

  const { data: filesData, isLoading: filesLoading } = useRoomFiles(activeCode, { live });
  const uploadFileMutation = useUploadFile(roomCode);
  const deleteFileMutation = useDeleteFile(roomCode);
  const rawDownload = useDownloadFile(roomCode);
  const downloadFile = (id: number, name: string) =>
    rawDownload(id, name).catch((err) => toast.error((err as Error).message || "Download failed"));
  const loadEncryptedBlob = useCallback(
    (f: FileItem) => fetchDecryptedFile(roomCode, f.id, mimeFor(f.filename)),
    [roomCode]
  );
  const files = filesData?.files ?? [];

  /* ---------- Countdown ---------- */

  useEffect(() => {
    if (room?.expires_at == null) return;
    const update = () => {
      const n = Math.floor(Date.now() / 1000);
      setNowSec(n);
      setTimeLeft(Math.max(0, room.expires_at - n));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [room?.expires_at]);

  const lifetime = room ? Math.max(1, room.expires_at - room.created_at) : 1;
  const remainingRatio = timeLeft == null ? 1 : Math.min(1, timeLeft / lifetime);
  // Quiet rooms: "running out" means the hard limit; the quiet timer resets with every message
  const quietRoom = room?.idle_secs != null;
  const hardLeft = room ? Math.max(0, (room.hard_expires_at ?? room.expires_at) - nowSec) : null;
  const lowTime = quietRoom
    ? hardLeft != null && hardLeft > 0 && hardLeft <= 300
    : timeLeft != null && timeLeft > 0 && timeLeft <= 300;

  // A quiet room's countdown reached 0: ask the server whether it really closed (someone may have just posted)
  useEffect(() => {
    if (quietRoom && timeLeft === 0) refetchRoom();
  }, [quietRoom, timeLeft, refetchRoom]);


  /* ---------- Auto-scroll: follow new messages only when already at the bottom ---------- */

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior, block: "end" });
    atBottomRef.current = true;
    setShowScrollButton(false);
  }, []);

  /* ---------- Unread divider: "N unread messages" line, like WhatsApp ---------- */

  // Newest message time the user has actually seen (tab visible + scrolled to the bottom), kept per room
  const seenKey = `fastshare:seen:${roomCode}`;
  const readSeen = useCallback(
    () => (typeof window === "undefined" ? 0 : Number(localStorage.getItem(seenKey)) || 0),
    [seenKey]
  );
  // Divider sits before the first message from someone else newer than `after`; frozen while the user reads.
  // Keyed by room so switching rooms re-reads that room's value.
  const [unread, setUnread] = useState(() => ({ key: seenKey, after: readSeen() || null }));
  if (unread.key !== seenKey) setUnread({ key: seenKey, after: readSeen() || null });
  const unreadAfter = unread.key === seenKey ? unread.after : null;
  const setUnreadAfter = useCallback((after: number | null) => setUnread({ key: seenKey, after }), [seenKey]);
  const unreadRef = useRef<HTMLDivElement>(null);

  const badgeTitle = `${room?.name ?? urlName ?? "Room"} · FastShare`;
  const markSeen = useCallback(() => {
    if (document.visibilityState === "visible" && atBottomRef.current) {
      const newest = messages.findLast((m) => !m.pending)?.created_at ?? 0;
      if (newest > readSeen()) localStorage.setItem(seenKey, String(newest));
    }
    // "(3) Room · FastShare" + favicon dot while there are messages I haven't seen
    const seen = readSeen();
    setTabBadge(messages.filter((m) => !m.mine && !m.pending && m.created_at > seen).length, badgeTitle);
  }, [messages, seenKey, readSeen, badgeTitle]);

  useEffect(() => clearTabBadge, []);

  useEffect(() => {
    markSeen();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setUnreadAfter(readSeen()); // whatever arrived while away is now "unread"
      markSeen();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [markSeen, readSeen, setUnreadAfter]);

  // Coming back to the tab with unread messages: bring the divider into view
  useEffect(() => {
    unreadRef.current?.scrollIntoView({ block: "center" });
  }, [unreadAfter]);

  const handleMessagesScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottomRef.current = distance < 80;
    setShowScrollButton(distance > 240);
    markSeen();
  }, [markSeen]);

  const timelineCount = messages.length + (filesData?.files.length ?? 0) + uploads.length;
  useEffect(() => {
    const count = timelineCount;
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = count;
    if (count === 0) return;
    if (prev === 0) {
      // Opening the room: land on the unread divider if there is one, else the latest message
      if (unreadRef.current) unreadRef.current.scrollIntoView({ block: "center" });
      else scrollToBottom("auto");
    } else if (count > prev && atBottomRef.current) scrollToBottom("smooth");
  }, [timelineCount, scrollToBottom]);

  // Returning to the chat tab on mobile: land on the latest message
  useEffect(() => {
    if (panel === "chat") requestAnimationFrame(() => scrollToBottom("auto"));
  }, [panel, scrollToBottom]);

  /* ---------- Composer: restore draft, focus, type anywhere ---------- */

  const roomReady = !!room && !closed;
  useEffect(() => {
    const el = composerRef.current;
    if (!roomReady || !el) return;
    const draft = localStorage.getItem(`fastshare:draft:${roomCode}`);
    if (draft && !el.innerText.trim()) {
      el.innerHTML = sanitizeMessageHtml(draft);
      requestAnimationFrame(() => setComposerEmpty(!el.innerText.trim()));
    }
    // Desktop: ready to type. Phones: don't pop the keyboard over the chat.
    if (matchMedia("(hover: hover)").matches) caretToEnd(el);
  }, [roomReady, roomCode]);

  // Start typing anywhere on the page and it goes to the composer
  useEffect(() => {
    if (!roomReady || panel !== "chat") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.key === " " || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(document.activeElement) || document.querySelector("[role=dialog],[role=alertdialog],[role=menu]")) return;
      if (composerRef.current) caretToEnd(composerRef.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [roomReady, panel]);

  /* ---------- Background-tab notifications (opt-in) ---------- */

  useEffect(() => {
    const on = typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem("fastshare:notify") === "1";
    requestAnimationFrame(() => setNotify(on));
  }, []);

  /** Only when the tab is hidden; nothing about the message content leaves the page. */
  function notifyBackground(title: string, body: string) {
    if (!notify || document.visibilityState === "visible" || typeof Notification === "undefined") return;
    try {
      const n = new Notification(title, { body, tag: `fastshare-${roomCode}`, icon: "/favicon.ico" });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // some mobile browsers only allow notifications from a service worker
    }
  }

  const toggleNotify = async () => {
    if (typeof Notification === "undefined" || !window.isSecureContext) {
      return void toast.error("Notifications need a secure page (https or localhost).");
    }
    if (notify) {
      localStorage.removeItem("fastshare:notify");
      setNotify(false);
      return void toast("Notifications off");
    }
    const perm = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (perm !== "granted") return void toast.error("Notifications are blocked for this site in your browser settings.");
    localStorage.setItem("fastshare:notify", "1");
    setNotify(true);
    toast.success("You'll get a notification for new messages while this tab is in the background");
  };

  /* ---------- Burn after reading: tell the server what I've seen (throttled) ---------- */

  const seenPostedRef = useRef(0);
  const seenSinceRef = useRef<{ at: number; since: number }>({ at: 0, since: 0 });
  const hasBurnFromOthers = messages.some((m) => m.burn && !m.mine);
  useEffect(() => {
    if (!hasBurnFromOthers || !activeCode) return;
    const t = setInterval(() => {
      const seen = readSeen();
      if (seen <= seenPostedRef.current) return;
      // Give the last reader ~20 s with a burn message before it disappears for everyone
      if (seenSinceRef.current.at !== seen) seenSinceRef.current = { at: seen, since: Date.now() };
      if (Date.now() - seenSinceRef.current.since < 20_000) return;
      seenPostedRef.current = seen;
      postSeen(activeCode, seen).catch(() => (seenPostedRef.current = 0));
    }, 2000);
    return () => clearInterval(t);
  }, [hasBurnFromOthers, activeCode, readSeen]);

  /* ---------- Direct send (device to device on the same network) ---------- */

  const sendPeerRef = useRef(realtime.sendPeer);
  const enqueueRef = useRef<(files: File[], once: boolean) => void>(() => {});
  const nameRef = useRef(displayName);
  const sentFilesRef = useRef(new Map<string, File>());
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  /** Progress arrives per chunk; the dialog re-renders at most ~4x a second */
  const liveRef = useRef(new Map<string, { at: number; bytes: number }>());

  const patchTransfer = useCallback((id: string, p: Partial<Transfer>) => setTransfers((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))), []);
  const dropTransfer = useCallback((id: string) => {
    sentFilesRef.current.delete(id);
    liveRef.current.delete(id);
    setTransfers((ts) => ts.filter((t) => t.id !== id));
  }, []);

  // One DirectSend per room page; its callbacks reach the latest render through refs
  useEffect(() => {
    const d: DirectSend = new DirectSend(
      (to, data) => sendPeerRef.current(to, data),
      () => nameRef.current,
      {
        onIncoming: (o) =>
          setTransfers((ts) => [...ts, { id: o.id, dir: "in", peerName: o.fromName, name: o.name, size: o.size, status: "incoming", bytes: 0, speed: 0 }]),
        onOpen: (id) => {
          liveRef.current.set(id, { at: performance.now(), bytes: 0 });
          patchTransfer(id, { status: "moving" });
        },
        onProgress: (id, bytes) => {
          const live = liveRef.current.get(id);
          const now = performance.now();
          if (!live || now - live.at < 250) return;
          const inst = ((bytes - live.bytes) / (now - live.at)) * 1000;
          liveRef.current.set(id, { at: now, bytes });
          setTransfers((ts) => ts.map((t) => (t.id === id ? { ...t, bytes, speed: t.speed ? t.speed * 0.7 + inst * 0.3 : inst } : t)));
        },
        onReceived: (id, file) => {
          if (file) {
            const url = URL.createObjectURL(file);
            Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
          }
          setTransfers((ts) => ts.map((t) => (t.id === id ? { ...t, status: "done", bytes: t.size } : t)));
        },
        onSent: (id) => {
          sentFilesRef.current.delete(id);
          setTransfers((ts) => ts.map((t) => (t.id === id ? { ...t, status: "done", bytes: t.size } : t)));
        },
        onFail: (id, reason) => {
          const file = sentFilesRef.current.get(id);
          patchTransfer(id, { status: "failed", reason, canUpload: !!file && file.size <= MAX_UPLOAD });
        },
      },
      async () => {
        const key = await roomKey(roomCode);
        return key ? { encode: (n) => encryptText(key, n), decode: (n) => decryptText(key, n) } : null;
      }
    );
    directRef.current = d;
    return () => {
      d.destroy();
      directRef.current = null;
      setTransfers([]);
    };
  }, [roomCode, patchTransfer]);

  const handleSendDirect = (m: RoomDetailMember, file: File) => {
    const d = directRef.current;
    if (!d) return;
    const id = d.offer(m.id, file);
    sentFilesRef.current.set(id, file);
    setTransfers((ts) => [...ts, { id, dir: "out", peerName: m.name, name: file.name, size: file.size, status: "waiting", bytes: 0, speed: 0 }]);
  };

  /** Big files go straight to a file on disk where the browser allows it (desktop Chrome/Edge) */
  const acceptTransfer = async (t: Transfer) => {
    let sink: Sink | undefined;
    if (savePicker && t.size > STREAM_TO_DISK_OVER) {
      try {
        sink = await (await savePicker({ suggestedName: t.name })).createWritable();
      } catch (err) {
        if ((err as Error).name === "AbortError") return; // they closed the save dialog: still undecided
      }
    }
    directRef.current?.accept(t.id, sink);
    patchTransfer(t.id, { status: "connecting", toDisk: !!sink });
  };

  /* ---------- Actions ---------- */

  const handleCopyCode = async () => {
    if (!(await copyText(roomCode))) return void toast.error(`Couldn't copy. The code is ${roomCode}`);
    setCopied(true);
    toast.success("Room code copied");
    setTimeout(() => setCopied(false), 1500);
  };

  /** Invite link: share sheet on phones, clipboard elsewhere */
  const handleInviteLink = async () => {
    const k = room?.encrypted ? roomKeyText(roomCode) : null;
    const url = window.location.origin + roomPath({ name: room?.name ?? urlName, code: roomCode }) + (k ? `#k=${k}` : "");
    const r = await shareOrCopy({ title: room?.name ?? "FastShare room", text: `Join my FastShare room (code ${roomCode})`, url });
    if (r === "copied") toast.success("Invite link copied", { description: room?.locked ? "The room is locked: unlock it so new people can join." : undefined });
    else if (r === "failed") toast.error("Couldn't copy the link", { description: url });
  };

  const draftKey = `fastshare:draft:${roomCode}`;
  const saveDraft = () => {
    const el = composerRef.current;
    if (!el) return;
    if (el.innerText.trim() || el.querySelector("blockquote")) localStorage.setItem(draftKey, el.innerHTML);
    else localStorage.removeItem(draftKey);
  };

  const handleComposerInput = () => {
    const empty = !(composerRef.current?.innerText?.trim().length ?? 0);
    setComposerEmpty(empty);
    saveDraft();
    if (empty) realtime.notifyStoppedTyping();
    else realtime.notifyTyping();
  };

  const handleComposerPaste = (e: React.ClipboardEvent) => {
    // Pasted screenshots / copied files go to the room's files
    const pasted = [...e.clipboardData.files];
    if (pasted.length) {
      e.preventDefault();
      enqueueUploads(pasted.map(namePasted), false);
      return;
    }
    const html = e.clipboardData.getData("text/html");
    if (html) {
      e.preventDefault();
      document.execCommand("insertHTML", false, sanitizeMessageHtml(html));
      handleComposerInput();
    }
  };

  /**
   * One-tap paste for phones (desktop has Ctrl+V). Copied image -> uploaded like any file;
   * text -> into the composer. clipboard.read() asks permission or shows the system "Paste" chip.
   */
  const pasteFromClipboard = async () => {
    const el = composerRef.current;
    const insert = (text: string) => {
      if (!el || !text) return;
      caretToEnd(el);
      document.execCommand("insertText", false, text); // fires input, so drafts/typing update as usual
    };
    try {
      if (navigator.clipboard.read) {
        const files: File[] = [];
        let text = "";
        for (const item of await navigator.clipboard.read()) {
          const img = item.types.find((t) => t.startsWith("image/"));
          if (img) files.push(new File([await item.getType(img)], `pasted-${Date.now()}.${img.split("/")[1]}`, { type: img }));
          else if (item.types.includes("text/plain")) text += await (await item.getType("text/plain")).text();
        }
        if (files.length && uploadsBlocked) toast.error("Only the room's owners can upload here");
        else if (files.length) enqueueUploads(files, false);
        if (text) insert(text);
        if (!files.length && !text) toast("Your clipboard is empty");
      } else {
        const text = await navigator.clipboard.readText();
        if (text) insert(text);
        else toast("Your clipboard is empty");
      }
    } catch {
      toast("Couldn't read the clipboard", { description: "Long-press the message box and choose Paste." });
    }
  };

  const handleSendMessage = () => {
    const raw = composerRef.current?.innerHTML.trim() ?? "";
    if (!raw || raw === "<br>" || composerEmpty) return;
    if (!online) return void toast.error("You're offline", { description: "Your message is kept here. Send it once you're back online." });
    const content = sanitizeMessageHtml(raw);
    // Check only what I wrote, not a quoted message
    const mine = composerRef.current?.cloneNode(true) as HTMLElement | undefined;
    mine?.querySelectorAll("blockquote").forEach((q) => q.remove());
    const label = detectSecret(mine?.textContent ?? "");
    if (label) setSecretPrompt({ content, label });
    else sendContent(content);
  };

  /** ttl: seconds until the message deletes itself */
  const sendContent = (content: string, ttl?: number) => {
    setSecretPrompt(null);
    // Optimistic: clear the composer and show the message right away
    if (composerRef.current) composerRef.current.innerHTML = "";
    localStorage.removeItem(draftKey);
    setComposerEmpty(true);
    realtime.notifyStoppedTyping();
    setUnreadAfter(null); // replying means they've read it
    requestAnimationFrame(() => scrollToBottom("smooth"));
    const reply = replyTo;
    const burn = burnNext;
    setReplyTo(null);
    setBurnNext(false);
    // Sent with the button: hand the keyboard back to the composer (desktop; phones keep their state)
    if (composerRef.current && document.activeElement !== composerRef.current && matchMedia("(hover: hover)").matches) {
      composerRef.current.focus();
    }
    sendMessageMutation.mutate({ content, ttl, replyTo: reply?.id, burn }, {
      onError: (err) => {
        toast.error(`Message not sent: ${err.message}`);
        // Give the text back so nothing is lost
        if (composerRef.current && !composerRef.current.innerText.trim()) {
          composerRef.current.innerHTML = content;
          setComposerEmpty(false);
          saveDraft();
        }
      },
    });
  };

  const run = (fn: () => Promise<unknown>, success: string) => async () => {
    try {
      await fn();
      toast.success(success);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  /**
   * One sequential queue for every way in (button, Files panel, drop, paste): progress per file,
   * and a failed upload offers Retry instead of silently disappearing.
   */
  const enqueueUploads = (list: File[], once: boolean) => {
    for (const file of list) {
      // Encryption adds a few bytes; keep the stored file under the bucket's 50 MB cap
      if (file.size > MAX_UPLOAD - (room?.encrypted ? E2EE_OVERHEAD : 0)) {
        toast.error(`"${file.name}" is over 50 MB, the largest file a room can hold.`);
        continue;
      }
      const id = ++uploadIdRef.current;
      setUploads((u) => [...u, { id, name: file.name, progress: 0 }]);
      let frame = 0;
      let latest = 0;
      uploadQueueRef.current = uploadQueueRef.current.then(async () => {
        try {
          await uploadFileMutation.mutateAsync({
            file,
            once,
            // XHR fires progress far more often than the screen redraws; re-rendering the room each
            // time stutters cheap phones. Paint at most once per frame.
            onProgress: (progress) => {
              latest = progress;
              frame ||= requestAnimationFrame(() => {
                frame = 0;
                setUploads((u) => u.map((j) => (j.id === id ? { ...j, progress: latest } : j)));
              });
            },
          });
          // No success toast: the file now shows up in the chat and in Files
        } catch (err) {
          toast.error(`${file.name} didn't upload`, {
            description: (err as Error).message || "Try again.",
            duration: 20_000,
            action: { label: "Retry", onClick: () => enqueueUploads([file], once) },
          });
        } finally {
          cancelAnimationFrame(frame);
          setUploads((u) => u.filter((j) => j.id !== id));
        }
      });
    }
  };

  // Keep the long-lived callbacks (direct send) pointing at this render's functions
  useEffect(() => {
    sendPeerRef.current = realtime.sendPeer;
    nameRef.current = displayName;
    enqueueRef.current = enqueueUploads;
  });

  const handleSaveAll = async () => {
    if (saving) return;
    setSaving(true);
    const id = toast.loading("Preparing your download…");
    try {
      const r = await saveRoomZip(roomCode);
      toast.success(`Saved ${r.messages} messages and ${r.files} files`, {
        id,
        description: r.failed.length ? `Couldn't fetch: ${r.failed.join(", ")}` : "One-time files aren't included.",
      });
    } catch (err) {
      toast.error((err as Error).message || "Couldn't save the room", { id });
    } finally {
      setSaving(false);
    }
  };

  const handleSummarize = async () => {
    if (unreadAfter == null) return;
    setSummary({ loading: true });
    try {
      const res = await summarizeRoom(roomCode, unreadAfter);
      if (res.ok === false) throw new Error(res.error.message);
      setSummary({ loading: false, text: res.data.summary });
    } catch {
      // AI is optional: no toast, just a quiet note on the button (rate limit, outage, no key)
      setSummary({ loading: false, failed: true });
    }
  };

  const handleToggleLock = run(
    () => lockRoomMutation.mutateAsync(!room?.locked),
    room?.locked ? "Room unlocked: people can join with the code" : "Room locked: nobody new can join"
  );

  // Warn at 5 and 1 minute left, once each (re-armed if the owner extends past them)
  const warnedRef = useRef(new Set<number>());
  useEffect(() => {
    if (timeLeft == null || !room) return;
    // Quiet rooms: one "unless someone posts" nudge at 1 minute of silence
    const quietClose = room.idle_secs != null && room.expires_at < room.hard_expires_at;
    if (quietClose) {
      if (timeLeft > 60) warnedRef.current.delete(-60);
      else if (timeLeft > 0 && !warnedRef.current.has(-60)) {
        warnedRef.current.add(-60);
        toast.warning("This room closes in 1 minute unless someone posts", { description: "It closes when it's been quiet for a while.", duration: 15_000 });
        notifyBackground(`${room.name} closes in 1 minute`, "It closes when nobody posts. Save what you need.");
      }
    }
    // The real limit (for quiet rooms, the hard limit) at 5 and 1 minute
    const left = room.idle_secs != null ? Math.max(0, room.hard_expires_at - nowSec) : timeLeft;
    for (const mark of [300, 60]) {
      if (left > mark) warnedRef.current.delete(mark);
      else if (left > 0 && !warnedRef.current.has(mark)) {
        warnedRef.current.add(mark);
        const when = mark === 300 ? "5 minutes" : "1 minute";
        toast.warning(`This room closes in ${when}`, {
          description: room.can_manage ? "Add time to keep it open." : "Everything in it will be deleted. Save what you need.",
          duration: 15_000,
          action: room.can_manage
            ? { label: "Add 15 min", onClick: () => extendRoomMutation.mutate({ code: roomCode, minutes: 15 }) }
            : { label: "Save all", onClick: () => handleSaveAll() },
        });
        notifyBackground(`${room.name} closes in ${when}`, "Save what you need before it's deleted.");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire on the tick only
  }, [timeLeft]);

  /** Reply: shows "Replying to …" above the composer; the message links back to the original */
  const handleReply = (id: number, sender: string, content: string) => {
    if (closed) return;
    const text = (isHtml(content) ? htmlToPlainText(content) : content).replace(/\s+/g, " ").trim();
    setReplyTo({ id, sender, text: text.length > 140 ? text.slice(0, 140) + "…" : text });
    setPanel("chat");
    if (composerRef.current) caretToEnd(composerRef.current);
  };

  const jumpTo = (id: number) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return void toast("That message is older than what's loaded here");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("bg-primary/10");
    setTimeout(() => el.classList.remove("bg-primary/10"), 1400);
  };

  const handleSetPin = async (pin: string | null) => {
    try {
      await settingsMutation.mutateAsync({ pin });
      toast.success(pin ? "PIN set: new people need it to join" : "PIN removed");
      setPinDialog(null);
      setPinValue("");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleOwnerUploads = run(
    () => settingsMutation.mutateAsync({ owner_uploads_only: !room?.owner_uploads_only }),
    room?.owner_uploads_only ? "Everyone can upload again" : "Only owners can upload now"
  );

  const handleNewRoom = async () => {
    try {
      const r = await createRoomMutation.mutateAsync(generateRoomName());
      router.push(roomPath(r));
    } catch (err) {
      toast.error((err as Error).message || "Couldn't create a room");
    }
  };

  const handleDeleteRoom = async () => {
    try {
      await deleteRoomMutation.mutateAsync(roomCode);
      setDeleteDialogOpen(false);
      toast.success("Room deleted");
      router.push("/");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleJoin = async () => {
    try {
      await joinRoomMutation.mutateAsync({ code: roomCode, pin: joinNeedsPin ? joinPin : undefined });
      await refetchRoom();
    } catch (err) {
      const kind = joinErrorKind(err);
      if (kind === "pin-required") return setJoinNeedsPin(true);
      if (kind === "pin-wrong") setJoinNeedsPin(true);
      toast.error(
        kind === "expired" ? "That room has closed."
          : kind === "pin-locked" ? "Too many wrong PINs: the room locked itself."
          : kind === "locked" ? "This room is locked by its owner."
          : kind === "pin-wrong" ? "That PIN isn't right."
          : kind === "removed" ? "You were removed from this room."
          : (err as Error).message
      );
    }
  };

  /* ---------- Messages with day separators + sender grouping ---------- */

  type ChatItem =
    | { kind: "separator"; key: string; label: string }
    | { kind: "unread"; key: string; count: number }
    | { kind: "message"; key: string; msg: (typeof messages)[number]; grouped: boolean }
    | { kind: "file"; key: string; file: FileItem; grouped: boolean };

  const roomFiles = filesData?.files;
  const chatItems = useMemo<ChatItem[]>(() => {
    const items: ChatItem[] = [];
    // Files come newest-first; walk them oldest-first alongside the (already ascending) messages
    const files = roomFiles ? [...roomFiles].reverse() : [];
    let fi = 0;
    let prev: { created_at: number; sender: number | undefined } | null = null;
    const place = (at: number, sender: number | undefined) => {
      const date = new Date(at * 1000);
      const newDay = !prev || new Date(prev.created_at * 1000).toDateString() !== date.toDateString();
      if (newDay) items.push({ kind: "separator", key: `sep-${items.length}`, label: dayLabel(date) });
      const last = items.at(-1)?.kind;
      const grouped = !newDay && (last === "message" || last === "file") && !!prev && prev.sender === sender && at - prev.created_at < 300;
      prev = { created_at: at, sender };
      return grouped;
    };
    const flushFiles = (upTo: number) => {
      for (; fi < files.length && files[fi].created_at <= upTo; fi++) {
        const f = files[fi];
        items.push({ kind: "file", key: `file-${f.id}`, file: f, grouped: place(f.created_at, f.uploader_id) });
      }
    };
    const isUnread = (m: (typeof messages)[number]) =>
      unreadAfter != null && !m.mine && !m.pending && m.created_at > unreadAfter;
    const unreadCount = messages.filter(isUnread).length;
    let unreadPlaced = false;
    for (const msg of messages) {
      if (msg.expires_at && msg.expires_at <= nowSec) continue;
      // Files shared before this message go first (same second counts as before; a message
      // still sending is the newest thing there is)
      flushFiles(msg.pending ? Infinity : msg.created_at);
      if (!unreadPlaced && isUnread(msg)) {
        unreadPlaced = true;
        items.push({ kind: "unread", key: "unread", count: unreadCount });
      }
      items.push({ kind: "message", key: String(msg.id), msg, grouped: place(msg.created_at, msg.sender_client_id) });
    }
    flushFiles(Infinity);
    return items;
  }, [messages, roomFiles, unreadAfter, nowSec]);

  /* ---------- Waiting for "am I a member?" ---------- */

  // Neutral until the server answers: never draw the (empty) room first and then swap it for the
  // Join screen. Same frame as that screen, so for a visitor it turns into "Join …?" in place.
  if (roomLoading && !room) {
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-14 items-center justify-between border-b px-2 sm:px-4">
          <Button variant="ghost" size="sm" onClick={() => router.push("/")}>
            <ArrowLeft />
            All rooms
          </Button>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-sm text-center" role="status">
            <p className="truncate text-xl font-semibold tracking-tight">{urlName || "Opening room"}</p>
            <p className="mt-4 font-mono text-lg tracking-[0.2em]">{roomCode}</p>
            <Loader2 className="mx-auto mt-6 size-5 animate-spin text-muted-foreground" aria-hidden />
            <span className="sr-only">Opening the room…</span>
          </div>
        </main>
      </div>
    );
  }

  /* ---------- Not a member / missing room ---------- */

  if (roomError && !room) {
    const notMember = /not a room member/i.test(roomError.message);
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-14 items-center justify-between border-b px-2 sm:px-4">
          <Button variant="ghost" size="sm" onClick={() => router.push("/")}>
            <ArrowLeft />
            All rooms
          </Button>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-sm text-center">
            {notMember ? (
              <>
                <h1 className="text-xl font-semibold tracking-tight">Join {urlName || "this room"}?</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  You&apos;ll appear as <span className="font-medium text-foreground">{displayName}</span>. Everyone in the room
                  can see your messages and files.
                </p>
                <p className="mt-4 font-mono text-lg tracking-[0.2em]">{roomCode}</p>
                {joinNeedsPin && (
                  <div className="mt-5 text-left">
                    <label htmlFor="join-pin" className="text-sm font-medium">
                      This room needs a PIN
                    </label>
                    <Input
                      id="join-pin"
                      inputMode="numeric"
                      autoComplete="off"
                      autoFocus
                      placeholder="4-8 digits"
                      value={joinPin}
                      onChange={(e) => setJoinPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                      onKeyDown={(e) => e.key === "Enter" && joinPin.length >= 4 && handleJoin()}
                      className="mt-1.5 h-11 font-mono text-lg tracking-[0.3em]"
                    />
                  </div>
                )}
                <Button className="mt-6 h-11 w-full" onClick={handleJoin} disabled={joinRoomMutation.isPending || (joinNeedsPin && joinPin.length < 4)}>
                  {joinRoomMutation.isPending ? "Joining…" : "Join room"}
                </Button>
              </>
            ) : (
              <>
                <h1 className="text-xl font-semibold tracking-tight">This room isn&apos;t available</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  It may have closed or been deleted by its owner. Ask for a new code to join another room.
                </p>
                <Button variant="outline" className="mt-6 h-11 w-full" onClick={() => router.push("/")}>
                  Back to your rooms
                </Button>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  if (room && needsKey && !closed) {
    const secure = e2eeSupported();
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-14 items-center justify-between border-b px-2 sm:px-4">
          <Button variant="ghost" size="sm" onClick={() => router.push("/")}>
            <ArrowLeft />
            All rooms
          </Button>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-sm text-center">
            <ShieldCheck className="mx-auto size-8 text-muted-foreground" />
            <h1 className="mt-3 text-xl font-semibold tracking-tight">{room.name} is end-to-end encrypted</h1>
            {secure ? (
              <>
                <p className="mt-2 text-sm text-muted-foreground">
                  Its key is in the full invite link (the part after #), and this browser doesn&apos;t have it yet. Paste the link here.
                </p>
                <form
                  className="mt-5 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const k = keyFromLink(keyInput);
                    if (!k) return void toast.error("That link has no key. Ask for the full invite link.");
                    saveRoomKey(roomCode, k);
                    setKeyInput("");
                    setKeyVersion((v) => v + 1);
                  }}
                >
                  <Input value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="https://…/room/…#k=…" aria-label="Full invite link" />
                  <Button type="submit" className="h-11 w-full" disabled={!keyInput.trim()}>
                    Unlock room
                  </Button>
                </form>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Encrypted rooms need a secure page. Open this room over https (or on localhost); plain http addresses like this one can&apos;t decrypt it.
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  const roomName = room?.name ?? urlName;
  const isOwner = !!room?.owner;
  const canManage = !!room?.can_manage;
  const uploadsBlocked = !!room?.owner_uploads_only && !canManage;
  const invitePath = roomPath({ name: roomName, code: roomCode }) + (room?.encrypted && roomKeyRaw ? `#k=${roomKeyRaw}` : "");
  const byId = new Map(messages.map((m) => [m.id, m]));
  const seenAt = readSeen();
  const newBelow = showScrollButton ? messages.filter((m) => !m.mine && !m.pending && m.created_at > seenAt).length : 0;
  const uploadPct = uploads.length ? Math.round((uploads[0].progress * 100)) : 0;

  const timer = (
    <span className={cn("font-mono text-sm tabular-nums", lowTime && "text-warning", closed && "text-destructive")}>
      {closed ? "Closed" : timeLeft != null ? formatCountdown(timeLeft) : "--:--"}
      {!closed && <span className="ml-1 hidden font-sans text-muted-foreground sm:inline">left</span>}
    </span>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/* Header */}
      <header className="shrink-0 border-b bg-background">
        <div className="flex h-14 items-center gap-1 px-2 sm:gap-2 sm:px-4">
          <Button variant="ghost" size="icon" className="size-9 shrink-0" onClick={() => router.push("/")} aria-label="All rooms">
            <ArrowLeft />
          </Button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-semibold leading-tight" title={roomName}>
              {roomName}
            </h1>
            <button
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 rounded font-mono text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Room code ${roomCode}. Copy`}
            >
              {roomCode}
              {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
            </button>
            {room?.locked && (
              <span className="ml-2 inline-flex items-center gap-0.5 text-xs text-muted-foreground" title="Locked: nobody new can join">
                <Lock className="size-3" />
                Locked
              </span>
            )}
            {room?.encrypted && (
              <span className="ml-2 inline-flex items-center gap-0.5 text-xs text-success" title="End-to-end encrypted: the server can't read messages, notes or files">
                <ShieldCheck className="size-3" />
                <span className="hidden sm:inline">Encrypted</span>
              </span>
            )}
            {room?.has_pin && (
              <span className="ml-2 hidden items-center gap-0.5 text-xs text-muted-foreground sm:inline-flex" title="New people need a PIN to join">
                <KeyRound className="size-3" />
                PIN
              </span>
            )}
            {room?.idle_secs != null && (
              <span className="ml-2 hidden items-center gap-0.5 text-xs text-muted-foreground sm:inline-flex" title={`Closes after ${room.idle_secs / 60} quiet minutes`}>
                <Hourglass className="size-3" />
                Closes when quiet
              </span>
            )}
          </div>

          {room && !closed && (
            <>
              {canManage && lowTime && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0 border-warning/50 text-warning hover:text-warning"
                  disabled={extendRoomMutation.isPending}
                  onClick={run(() => extendRoomMutation.mutateAsync({ code: roomCode, minutes: 15 }), "Added 15 minutes")}
                >
                  <Plus />
                  15 min
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className={cn("size-9 shrink-0", notify && "text-primary")}
                onClick={toggleNotify}
                aria-pressed={notify}
                aria-label={notify ? "Turn off notifications" : "Notify me about new messages"}
                title={notify ? "Notifications on (while this tab is in the background)" : "Notify me about new messages"}
              >
                {notify ? <Bell /> : <BellOff />}
              </Button>
              <Button variant="ghost" className="h-9 shrink-0 gap-1.5 px-2 md:px-2.5" onClick={() => setQrOpen(true)} aria-label="Invite people: link and QR code" title="Invite: link and QR code">
                <UserPlus />
                <span className="hidden md:inline">Invite</span>
              </Button>
              <Button variant="ghost" className="h-9 shrink-0 gap-1.5 px-2 md:px-2.5" onClick={handleSaveAll} disabled={saving} aria-label="Save chat and files as a zip" title="Download the chat and all files as one zip">
                {saving ? <Loader2 className="animate-spin" /> : <FolderDown />}
                <span className="hidden md:inline">Save</span>
              </Button>
            </>
          )}

          {canManage && !closed ? (
            // modal={false}: this menu opens the delete dialog; a modal menu + dialog leaves
            // pointer-events:none stuck on <body> after navigating away (Radix bug)
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-9 gap-1 px-2.5" aria-label="Room time and options">
                  {timer}
                  <ChevronDown className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Keep the room open</DropdownMenuLabel>
                {EXTEND_OPTIONS.map(({ label, minutes }) => (
                  <DropdownMenuItem
                    key={minutes}
                    disabled={extendRoomMutation.isPending}
                    onClick={run(() => extendRoomMutation.mutateAsync({ code: roomCode, minutes }), `Added ${minutes === 60 ? "1 hour" : `${minutes} minutes`}`)}
                  >
                    <Plus className="mr-2 size-4" />
                    {label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleToggleLock} disabled={lockRoomMutation.isPending}>
                  {room?.locked ? <LockOpen className="mr-2 size-4" /> : <Lock className="mr-2 size-4" />}
                  {room?.locked ? "Unlock room" : "Lock room (no new people)"}
                </DropdownMenuItem>
                {isOwner && (
                  <>
                    <DropdownMenuItem onClick={() => (room?.has_pin ? handleSetPin(null) : setPinDialog("set"))} disabled={settingsMutation.isPending}>
                      <KeyRound className="mr-2 size-4" />
                      {room?.has_pin ? "Remove PIN" : "Require a PIN…"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleOwnerUploads} disabled={settingsMutation.isPending}>
                      <Upload className="mr-2 size-4" />
                      {room?.owner_uploads_only ? "Let everyone upload" : "Only owners can upload"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteDialogOpen(true)}>
                      <Trash2 className="mr-2 size-4" />
                      Delete room…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="px-2.5" aria-label="Time left">
              {timer}
            </span>
          )}

          <div className="hidden sm:block">
            <DisplayNameBadge />
          </div>
          <ThemeToggle />
        </div>

        {/* Time remaining: drains from full to empty over the room's lifetime */}
        <div className="h-0.5 bg-border" role="progressbar" aria-label="Time left in this room" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(remainingRatio * 100)}>
          <div
            className={cn("h-full transition-[width] duration-1000 ease-linear", closed ? "bg-destructive" : lowTime ? "bg-warning" : "bg-foreground")}
            style={{ width: `${remainingRatio * 100}%` }}
          />
        </div>

        {/* Mobile panels */}
        <nav className="grid grid-cols-4 lg:hidden" aria-label="Room sections">
          {(
            [
              ["chat", "Chat", null],
              ["files", "Files", files.length],
              ["notes", "Notes", null],
              ["people", "People", room?.member_count ?? 0],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              onClick={() => setPanel(key)}
              aria-current={panel === key ? "page" : undefined}
              className={cn(
                "relative h-11 text-sm font-medium text-muted-foreground transition-colors",
                panel === key && "text-foreground after:absolute after:inset-x-4 after:bottom-0 after:h-0.5 after:bg-foreground"
              )}
            >
              {label}
              {count ? <span className="ml-1 tabular-nums text-muted-foreground">{count}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        <section
          aria-label="Chat"
          className={cn(
            "relative min-w-0 flex-1 flex-col",
            panel === "chat" ? "flex" : "hidden lg:flex",
            droppingFile && "after:pointer-events-none after:absolute after:inset-3 after:z-10 after:rounded-2xl after:border-2 after:border-dashed after:border-primary after:bg-primary/5"
          )}
          onDragOver={(e) => {
            if (closed || !room || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDroppingFile(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDroppingFile(false);
          }}
          onDrop={(e) => {
            if (!droppingFile) return;
            e.preventDefault();
            setDroppingFile(false);
            enqueueUploads([...e.dataTransfer.files], false);
          }}
        >
          {closed && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-3 text-sm" role="status">
              <p className="min-w-0 flex-1">
                <span className="font-medium">This room has closed.</span>{" "}
                <span className="text-muted-foreground">Its messages and files have been removed.</span>
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => router.push("/")}>
                  Your rooms
                </Button>
                <Button size="sm" onClick={handleNewRoom} disabled={createRoomMutation.isPending}>
                  {createRoomMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
                  Start a new room
                </Button>
              </div>
            </div>
          )}

          {!online && (
            <div className="flex items-center gap-2 border-b bg-warning/10 px-4 py-2 text-sm text-warning" role="status">
              <WifiOff className="size-4 shrink-0" />
              You&apos;re offline. Messages won&apos;t send until you reconnect; your draft is kept.
            </div>
          )}

          <div ref={scrollContainerRef} onScroll={handleMessagesScroll} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-3 py-5 sm:px-6">
              {messagesLoading && messages.length === 0 ? (
                <div className="space-y-5">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className={cn("flex gap-2.5", i === 1 && "flex-row-reverse")}>
                      {i !== 1 && <Skeleton className="size-8 rounded-full" />}
                      <Skeleton className="h-10 w-56 rounded-2xl" />
                    </div>
                  ))}
                </div>
              ) : chatItems.length === 0 && uploads.length === 0 && !closed && room ? (
                <div className="m-auto flex max-w-sm flex-col items-center py-10 text-center">
                  <p className="font-medium">No messages yet</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Invite people with this code. Everything here is deleted when the room closes.
                  </p>
                  <button
                    onClick={handleCopyCode}
                    className="mt-5 rounded-xl border bg-card px-5 py-3 font-mono text-2xl tracking-[0.25em] transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Copy room code ${roomCode}`}
                  >
                    {roomCode}
                  </button>
                  <span className="mt-2 text-xs text-muted-foreground">{copied ? "Copied" : "Click to copy"}</span>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    <Button size="sm" variant="outline" onClick={handleInviteLink}>
                      <Link2 />
                      Copy invite link
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setQrOpen(true)}>
                      <QrCode />
                      QR code
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => attachRef.current?.click()}>
                      <Upload />
                      Share a file
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-auto">
                  {chatItems.map((item) =>
                    item.kind === "unread" ? (
                      <div key={item.key} ref={unreadRef} className="my-4 flex flex-col items-center gap-2" role="status">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                            {item.count} unread {item.count === 1 ? "message" : "messages"}
                          </span>
                          {item.count >= 3 && !summary?.text && !room?.encrypted && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 gap-1 rounded-full px-2.5 text-xs"
                              onClick={handleSummarize}
                              disabled={summary?.loading}
                              title={summary?.failed ? "Summaries aren't available right now. Tap to try again." : "Sends these messages to an AI model to summarize them"}
                            >
                              {summary?.loading ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                              {summary?.loading ? "Summarizing…" : summary?.failed ? (
                                <span className="text-muted-foreground">Not available now · retry</span>
                              ) : "Summarize"}
                            </Button>
                          )}
                        </div>
                        {summary?.text && (
                          <div className="w-full max-w-md rounded-xl border bg-card px-4 py-3 text-sm">
                            <p className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                              <Sparkles className="size-3" />
                              What you missed
                            </p>
                            <p className="whitespace-pre-wrap leading-relaxed">{summary.text}</p>
                          </div>
                        )}
                      </div>
                    ) : item.kind === "file" ? (
                      <ChatFile
                        key={item.key}
                        file={item.file}
                        sender={item.file.mine ? displayName : item.file.uploader_name || "Member"}
                        isOwn={!!item.file.mine}
                        grouped={item.grouped}
                        onOpen={setPreviewFile}
                        onDownload={downloadFile}
                        thumb={thumbFor(item.file, !!room?.encrypted)}
                      />
                    ) : item.kind === "separator" ? (
                      <div key={item.key} className="my-5 flex items-center gap-3 text-xs text-muted-foreground first:mt-0">
                        <span className="h-px flex-1 bg-border" />
                        {item.label}
                        <span className="h-px flex-1 bg-border" />
                      </div>
                    ) : (
                      <ChatMessage
                        key={item.key}
                        grouped={item.grouped}
                        message={{
                          id: String(item.msg.id),
                          sender: item.msg.sender_name || (item.msg.mine ? displayName : "Member"),
                          content: item.msg.content,
                          timestamp: new Date(item.msg.created_at * 1000),
                          isOwn: item.msg.mine ?? false,
                        }}
                        messageId={item.msg.pending ? undefined : item.msg.id}
                        pending={item.msg.pending}
                        // No link previews in encrypted rooms: a preview would send the URL to the server
                        roomCode={room?.encrypted ? undefined : roomCode}
                        expiresIn={item.msg.expires_at ? item.msg.expires_at - nowSec : null}
                        burn={item.msg.burn}
                        reactions={item.msg.reactions}
                        onReact={closed ? undefined : (emoji) => toggleReaction.mutate({ id: item.msg.id, emoji }, { onError: (err) => toast.error(err.message) })}
                        onReply={closed ? undefined : () => handleReply(item.msg.id, item.msg.sender_name || "Member", item.msg.content)}
                        replyTo={
                          item.msg.reply_to == null
                            ? undefined
                            : (() => {
                                const p = byId.get(item.msg.reply_to);
                                if (!p) return null;
                                const t = isHtml(p.content) ? htmlToPlainText(p.content) : p.content;
                                return { id: p.id, sender: p.sender_name || "Member", text: t.length > 90 ? t.slice(0, 90) + "…" : t };
                              })()
                        }
                        onJumpTo={jumpTo}
                        onEdit={(id, content) =>
                          run(() => updateMessageMutation.mutateAsync({ id, content }), "Message updated")()
                        }
                        onDelete={(id) => run(() => deleteMessageMutation.mutateAsync(id), "Message deleted")()}
                        isUpdating={updateMessageMutation.isPending && updateMessageMutation.variables?.id === item.msg.id}
                        isDeleting={deleteMessageMutation.isPending && deleteMessageMutation.variables === item.msg.id}
                      />
                    )
                  )}
                  {/* My uploads still in flight, at the bottom like a message that's sending */}
                  {uploads.map((u, i) => (
                    <ChatFile
                      key={`up-${u.id}`}
                      file={{ filename: u.name, progress: u.progress }}
                      sender={displayName}
                      isOwn
                      grouped={i > 0}
                    />
                  ))}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {showScrollButton && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => scrollToBottom("smooth")}
              className="absolute bottom-24 left-1/2 h-8 -translate-x-1/2 rounded-full bg-card shadow-md"
            >
              <ArrowDown />
              {newBelow ? `${newBelow} new` : "Latest"}
            </Button>
          )}

          {/* Composer */}
          <div className="shrink-0 px-3 pb-3 sm:px-6 sm:pb-5">
            {/* Fixed-height slot so the layout never jumps when someone starts typing */}
            <div className="mx-auto flex h-6 max-w-3xl items-center px-1" aria-live="polite">
              {uploads.length > 0 ? (
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3 shrink-0 animate-spin" />
                  <span className="shrink-0">Uploading</span>
                  <FileName name={uploads[0].name} />
                  <span className="shrink-0 whitespace-pre">
                    {uploadPct ? ` · ${uploadPct}%` : ""}
                    {uploads.length > 1 ? ` (+${uploads.length - 1} more)` : ""}
                  </span>
                </span>
              ) : replyTo ? (
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Reply className="size-3 shrink-0" />
                  <span className="min-w-0 truncate">
                    Replying to <span className="font-medium text-foreground">{replyTo.sender}</span>: {replyTo.text}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)} className="shrink-0 rounded p-0.5 hover:text-foreground" aria-label="Cancel reply" title="Cancel reply (Esc)">
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : typingLabel && (
                <TextShimmer
                  text={typingLabel}
                  duration={1.8}
                  className="text-xs"
                  baseColor="hsl(var(--muted-foreground))"
                  shimmerColor="hsl(var(--foreground))"
                />
              )}
            </div>
            <div
              className={cn(
                "mx-auto flex max-w-3xl items-end gap-1 rounded-2xl border bg-card p-1.5 pl-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] focus-within:border-foreground/25",
                closed && "pointer-events-none opacity-50"
              )}
            >
              <input
                ref={attachRef}
                type="file"
                multiple
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  enqueueUploads([...(e.target.files ?? [])], false);
                  e.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2.5 size-9 shrink-0 rounded-xl text-muted-foreground"
                onClick={() => attachRef.current?.click()}
                disabled={closed || !room || uploadsBlocked}
                aria-label="Attach files"
                title="Attach files (or paste / drop them here)"
              >
                <Paperclip />
              </Button>
              {/* Touch screens only: on desktop Ctrl+V already does this */}
              <Button
                variant="ghost"
                size="icon"
                className="-ml-1.5 hidden size-9 shrink-0 rounded-xl text-muted-foreground [@media(pointer:coarse)]:inline-flex"
                onClick={pasteFromClipboard}
                disabled={closed || !room}
                aria-label="Paste from clipboard"
                title="Paste from clipboard"
              >
                <ClipboardPaste />
              </Button>
              <div className="relative min-w-0 flex-1 py-1.5">
                <div
                  ref={composerRef}
                  contentEditable={!closed}
                  suppressContentEditableWarning
                  role="textbox"
                  aria-multiline="true"
                  aria-label="Message"
                  onInput={handleComposerInput}
                  onPaste={handleComposerPaste}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && replyTo) setReplyTo(null);
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  className="message-body max-h-[40vh] min-h-[24px] overflow-y-auto outline-none"
                />
                {composerEmpty && (
                  <span className="pointer-events-none absolute inset-x-0 top-1.5 select-none truncate text-[15px] text-muted-foreground [@media(pointer:coarse)]:text-base" aria-hidden>
                    {closed ? "This room has closed" : `Message ${roomName}`}
                  </span>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className={cn("size-9 shrink-0 rounded-xl", burnNext ? "bg-warning/15 text-warning hover:text-warning" : "text-muted-foreground")}
                onClick={() => setBurnNext((v) => !v)}
                disabled={closed || !room}
                aria-pressed={burnNext}
                aria-label="Burn after reading"
                title={burnNext ? "On: the next message is deleted once everyone has seen it" : "Burn after reading: delete the next message once everyone has seen it"}
              >
                <Flame />
              </Button>
              <Button
                onClick={handleSendMessage}
                disabled={composerEmpty || sendMessageMutation.isPending || closed}
                size="icon"
                className="size-9 shrink-0 rounded-xl"
                aria-label="Send message"
              >
                <ArrowUp />
              </Button>
            </div>
            <div className="mx-auto mt-1.5 flex max-w-3xl items-center justify-between px-1 text-xs text-muted-foreground">
              <span className="hidden sm:inline">Enter to send, Shift + Enter for a new line. Paste or drop files to share them.</span>
              {room && !closed && (
                <span className="ml-auto inline-flex items-center gap-1.5" title={live ? "Updates arrive instantly" : "Reconnecting; checking for updates every few seconds"}>
                  <span className={cn("size-1.5 rounded-full", live ? "bg-success" : "animate-pulse bg-warning")} />
                  {live ? "Live" : "Connecting…"}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Files / notes + people: side column on desktop, tabs on mobile */}
        <aside
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-l-0 bg-card/50 lg:flex lg:w-[340px] lg:border-l xl:w-[380px]",
            panel === "chat" ? "hidden" : "flex"
          )}
        >
          <div className={cn("min-h-0 flex-1 flex-col", panel === "people" ? "hidden lg:flex" : "flex")}>
            {/* Desktop: Files / Notes switch (phones use the tabs at the top) */}
            <div className="hidden gap-1 px-3 pt-3 lg:flex" role="tablist" aria-label="Side panel">
              {(["files", "notes"] as const).map((k) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={sidePanel === k}
                  onClick={() => setSidePanel(k)}
                  className={cn(
                    "h-8 rounded-md px-3 text-sm font-medium transition-colors",
                    sidePanel === k ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {k === "files" ? `Files${files.length ? ` ${files.length}` : ""}` : "Notes"}
                </button>
              ))}
            </div>
            <div className={cn("min-h-0 flex-1 flex-col", panel === "files" ? "flex" : "hidden", sidePanel === "files" ? "lg:flex" : "lg:hidden")}>
              {uploadsBlocked && (
                <p className="mx-4 mt-3 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Only the room&apos;s owners can upload here.</p>
              )}
              <FilesPanel
                files={files}
                loading={filesLoading && !!activeCode}
                disabled={closed || !room || uploadsBlocked}
                canDelete={canManage}
                uploads={uploads}
                onUpload={enqueueUploads}
                onDownload={(id, filename) => downloadFile(id, filename)}
                onOpen={setPreviewFile}
                onDelete={(id) => run(() => deleteFileMutation.mutateAsync(id), "File deleted")()}
              />
            </div>
            <div className={cn("min-h-0 flex-1 flex-col", panel === "notes" ? "flex" : "hidden", sidePanel === "notes" ? "lg:flex" : "lg:hidden")}>
              <NotesPanel key={activeCode} roomCode={activeCode} disabled={closed || !activeCode} remoteVersion={notesVersion} />
            </div>
          </div>

          <PeoplePanel
            className={cn("lg:max-h-[45%] lg:overflow-y-auto lg:border-t", panel !== "people" && "hidden lg:block")}
            members={room?.members ?? []}
            memberCount={room?.member_count ?? 0}
            onlineIds={realtime.onlineIds}
            roomCode={roomCode}
            isOwner={isOwner}
            canManage={canManage}
            copied={copied}
            canSendDirect={directSendSupported() && live && !closed}
            onCopyCode={handleCopyCode}
            onCopyLink={handleInviteLink}
            onShowQr={() => setQrOpen(true)}
            onSetRole={(m, role) =>
              memberActions.setRole.mutate(
                { id: m.id, role },
                {
                  onSuccess: () => toast.success(role === "admin" ? `${m.name} is now a co-owner` : `${m.name} is no longer a co-owner`),
                  onError: (err) => toast.error(err.message),
                }
              )
            }
            onRemove={(m) =>
              memberActions.remove.mutate(m.id, {
                onSuccess: () =>
                  toast.success(`Removed ${m.name}`, {
                    description: room?.encrypted ? "They can't rejoin. They still have the room key from their invite link." : "They can't rejoin with the code.",
                  }),
                onError: (err) => toast.error(err.message),
              })
            }
            onSendDirect={handleSendDirect}
          />
        </aside>
      </div>

      <DirectTransferDialog
        transfers={transfers}
        memoryOnly={!savePicker}
        onAccept={acceptTransfer}
        onDecline={(t) => {
          directRef.current?.decline(t.id);
          dropTransfer(t.id);
        }}
        onCancel={(t) => {
          directRef.current?.cancel(t.id);
          dropTransfer(t.id);
        }}
        onDismiss={(t) => dropTransfer(t.id)}
        onUpload={(t) => {
          const file = sentFilesRef.current.get(t.id);
          if (file) enqueueRef.current([file], false);
          dropTransfer(t.id);
        }}
      />

      <QrInviteDialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        path={invitePath}
        code={roomCode}
        locked={room?.locked}
      />

      <FilePreviewDialog
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={(id, name) => downloadFile(id, name)}
        loadBlob={room?.encrypted ? loadEncryptedBlob : undefined}
      />

      <AlertDialog open={pinDialog === "set"} onOpenChange={(o) => !o && setPinDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Require a PIN to join</AlertDialogTitle>
            <AlertDialogDescription>
              New people will need the code and this PIN. People already in the room aren&apos;t affected. 10 wrong tries lock the room.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            placeholder="4-8 digits"
            value={pinValue}
            onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 8))}
            onKeyDown={(e) => e.key === "Enter" && pinValue.length >= 4 && handleSetPin(pinValue)}
            className="h-11 font-mono text-lg tracking-[0.3em]"
            aria-label="New PIN"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button disabled={pinValue.length < 4 || settingsMutation.isPending} onClick={() => handleSetPin(pinValue)}>
              Set PIN
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!secretPrompt} onOpenChange={(o) => !o && setSecretPrompt(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This looks like a {secretPrompt?.label}</AlertDialogTitle>
            <AlertDialogDescription>
              Everyone in this room can see it, and anyone who joins later too. Send it so it deletes itself after 5 minutes?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel>Edit message</AlertDialogCancel>
            <Button variant="outline" onClick={() => secretPrompt && sendContent(secretPrompt.content)}>
              Send normally
            </Button>
            <Button onClick={() => secretPrompt && sendContent(secretPrompt.content, 300)}>Delete after 5 min</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {roomName}?</AlertDialogTitle>
            <AlertDialogDescription>
              All messages and files are removed and everyone loses access. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={deleteRoomMutation.isPending} onClick={handleDeleteRoom}>
              {deleteRoomMutation.isPending ? "Deleting…" : "Delete room"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
