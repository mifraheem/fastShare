"use client";

import { useState } from "react";
import { Shuffle, Zap, Clock, Users, ShieldCheck, ChevronDown, Check, AlarmClockPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { generateRoomName } from "@/lib/format";
import { e2eeSupported } from "@/lib/e2ee";
import type { CreateRoomOptions } from "@/api/rooms.api";
import { cn } from "@/lib/utils";

const ROOM_NAME_MAX_LENGTH = 40;

interface CreateRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateRoom: (opts: CreateRoomOptions) => void;
  loading?: boolean;
}

export function CreateRoomModal({ isOpen, onClose, onCreateRoom, loading }: CreateRoomModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        // Phones: a bottom sheet (thumb-reachable, no keyboard popping up on open). Larger: centered card.
        // Header and footer stay put; only the middle scrolls.
        className={cn(
          "flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0",
          "max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:border-x-0 max-sm:border-b-0",
          "max-sm:data-[state=closed]:slide-out-to-bottom-8 max-sm:data-[state=open]:slide-in-from-bottom-8"
        )}
        onOpenAutoFocus={(e) => {
          if (window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
        }}
      >
        <DialogHeader className="px-5 pb-4 pr-12 pt-5 text-left sm:px-6 sm:pt-6">
          <DialogTitle>Create a room</DialogTitle>
          <DialogDescription>Chat and share files with anyone who has the code.</DialogDescription>
        </DialogHeader>
        {/* Content unmounts when closed, so each open starts fresh */}
        <CreateRoomForm onCancel={onClose} onCreateRoom={onCreateRoom} loading={loading} />
      </DialogContent>
    </Dialog>
  );
}

type Settings = { minutes: number; idle: number | null; encrypted: boolean; pinOn: boolean; ownerUploadsOnly: boolean };

const TEMPLATES: { id: string; label: string; hint: string; Icon: typeof Zap; settings: Settings }[] = [
  { id: "standard", label: "Standard", hint: "50 minutes", Icon: Clock, settings: { minutes: 50, idle: null, encrypted: false, pinOn: false, ownerUploadsOnly: false } },
  { id: "handoff", label: "Quick handoff", hint: "15 min, ends when quiet", Icon: Zap, settings: { minutes: 15, idle: 5, encrypted: false, pinOn: false, ownerUploadsOnly: false } },
  { id: "meeting", label: "Meeting", hint: "2 hours", Icon: Users, settings: { minutes: 120, idle: null, encrypted: false, pinOn: false, ownerUploadsOnly: false } },
  { id: "private", label: "Private", hint: "Encrypted, with a PIN", Icon: ShieldCheck, settings: { minutes: 50, idle: 10, encrypted: true, pinOn: true, ownerUploadsOnly: false } },
];

/**
 * Native select (phones get their own picker, nothing to load) with the browser's arrow and
 * focus outline swapped for ours. Same width for both, so the right edges line up.
 * 16px text on touch screens stops iOS Safari zooming in when it's tapped.
 */
function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative w-[8.75rem] shrink-0">
      <select
        {...props}
        className="h-10 w-full cursor-pointer appearance-none rounded-md border border-input bg-background pl-3 pr-9 text-base transition-colors [@media(pointer:fine)]:text-sm hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-9"
      />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </span>
  );
}
const checkCls = "mt-0.5 size-4 shrink-0 accent-[hsl(var(--primary))]";
/** One option row: text on the left, control on the right (or checkbox + text) */
const rowCls = "flex gap-3 py-3 first:pt-0 last:pb-0";

function CreateRoomForm({ onCancel, onCreateRoom, loading }: { onCancel: () => void; onCreateRoom: (o: CreateRoomOptions) => void; loading?: boolean }) {
  const canEncrypt = e2eeSupported();
  const [roomName, setRoomName] = useState(generateRoomName);
  const [template, setTemplate] = useState("standard");
  const [s, setS] = useState<Settings>(TEMPLATES[0].settings);
  const [pin, setPin] = useState("");
  const [more, setMore] = useState(false);

  const pick = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    setTemplate(id);
    setS({ ...t.settings, encrypted: t.settings.encrypted && canEncrypt });
    if (t.settings.pinOn) setMore(true);
  };
  const set = (patch: Partial<Settings>) => {
    setS((cur) => ({ ...cur, ...patch }));
    setTemplate("");
  };

  const pinValid = !s.pinOn || /^\d{4,8}$/.test(pin);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim() || !pinValid) return;
    onCreateRoom({
      name: roomName.trim(),
      minutes: s.minutes,
      idleMinutes: s.idle ?? undefined,
      encrypted: s.encrypted,
      pin: s.pinOn ? pin : undefined,
      ownerUploadsOnly: s.ownerUploadsOnly,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6">
        <div className="space-y-2">
          <label htmlFor="room-name" className="block text-sm font-medium">
            Room name
          </label>
          <div className="flex gap-2">
            <Input
              id="room-name"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value.slice(0, ROOM_NAME_MAX_LENGTH))}
              maxLength={ROOM_NAME_MAX_LENGTH}
              autoComplete="off"
              className="h-10"
            />
            <Button type="button" variant="outline" size="icon" className="size-10 shrink-0" onClick={() => setRoomName(generateRoomName())} aria-label="Suggest another name" title="Suggest another name">
              <Shuffle />
            </Button>
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Kind of room</legend>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.map(({ id, label, hint, Icon }) => {
              const on = template === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(id)}
                  className={cn(
                    "relative flex min-w-0 flex-col items-start gap-2 rounded-xl border p-3 text-left transition-[border-color,background-color] active:scale-[0.98]",
                    on ? "border-primary bg-primary/[0.06]" : "hover:border-foreground/25 hover:bg-accent/50"
                  )}
                >
                  <span className={cn("flex size-8 items-center justify-center rounded-lg border bg-background", on ? "border-primary/30 text-primary" : "text-muted-foreground")}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{hint}</span>
                  </span>
                  {on && (
                    <span className="absolute right-2.5 top-2.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden>
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {/* The times above are where a room starts, not a limit: say so right under them */}
          <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <AlarmClockPlus className="mt-px size-3.5 shrink-0" />
            <span>
              Need longer? Tap the timer inside the room to add up to an hour at a time, as often as you like.
            </span>
          </p>
        </fieldset>

        <div>
          <button type="button" onClick={() => setMore((v) => !v)} className="-ml-1 flex items-center gap-1 rounded px-1 py-1 text-sm text-muted-foreground hover:text-foreground" aria-expanded={more}>
            <ChevronDown className={cn("size-4 transition-transform", more && "rotate-180")} />
            {more ? "Fewer options" : "More options"}
          </button>
          {more && (
            <div className="mt-2 divide-y rounded-xl border px-4 py-3 text-sm">
              <label className={cn(rowCls, "items-center")}>
                <span className="flex-1">
                  Open for
                  <span className="block text-xs text-muted-foreground">You can add time later</span>
                </span>
                <Select value={s.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
                  {[15, 30, 50, 120, 240].map((m) => (
                    <option key={m} value={m}>
                      {m < 60 ? `${m} minutes` : `${m / 60} hours`}
                    </option>
                  ))}
                </Select>
              </label>
              <label className={cn(rowCls, "items-center")}>
                <span className="min-w-0 flex-1">
                  Close when quiet
                  <span className="block text-xs text-muted-foreground">If nobody posts for a while</span>
                </span>
                <Select value={s.idle ?? ""} onChange={(e) => set({ idle: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Off</option>
                  {[5, 10, 30].map((m) => (
                    <option key={m} value={m}>
                      After {m} min
                    </option>
                  ))}
                </Select>
              </label>
              <div className={cn(rowCls, "flex-col gap-2")}>
                <label className="flex items-start gap-3">
                  <input type="checkbox" className={checkCls} checked={s.pinOn} onChange={(e) => set({ pinOn: e.target.checked })} />
                  <span className="min-w-0">
                    Require a PIN to join
                    <span className="block text-xs text-muted-foreground">On top of the code. 10 wrong tries lock the room.</span>
                  </span>
                </label>
                {s.pinOn && (
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="4 to 8 digits"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                    // ml-7 = checkbox + gap, so the field lines up with the text above
                    className="ml-7 h-9 w-[calc(100%-1.75rem)] max-w-44 font-mono text-base tracking-[0.3em] placeholder:font-sans placeholder:tracking-normal [@media(pointer:fine)]:text-sm"
                    aria-label="Room PIN"
                    aria-invalid={!pinValid || undefined}
                  />
                )}
              </div>
              <label className={cn(rowCls, "items-start", !canEncrypt && "opacity-60")}>
                <input type="checkbox" className={checkCls} checked={s.encrypted} disabled={!canEncrypt} onChange={(e) => set({ encrypted: e.target.checked })} />
                <span className="min-w-0">
                  End-to-end encrypted
                  <span className="block text-xs text-muted-foreground">
                    {canEncrypt
                      ? "Only people with the invite link can read messages and files. Link previews and AI summaries are off."
                      : "Needs a secure page (https or localhost)."}
                  </span>
                </span>
              </label>
              <label className={cn(rowCls, "items-start")}>
                <input type="checkbox" className={checkCls} checked={s.ownerUploadsOnly} onChange={(e) => set({ ownerUploadsOnly: e.target.checked })} />
                <span className="min-w-0">
                  Only owners can upload files
                  <span className="block text-xs text-muted-foreground">Everyone can still chat and download.</span>
                </span>
              </label>
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-2 border-t bg-card px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-6">
        <Button type="button" variant="ghost" className="h-11 sm:h-10" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-11 flex-1 sm:h-10 sm:flex-none sm:px-5" disabled={!roomName.trim() || !pinValid || loading}>
          {loading ? "Creating…" : "Create room"}
        </Button>
      </div>
    </form>
  );
}
