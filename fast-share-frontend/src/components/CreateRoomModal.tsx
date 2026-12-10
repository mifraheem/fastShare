"use client";

import { useState } from "react";
import { Shuffle, Zap, Clock, Users, ShieldCheck, ChevronDown } from "lucide-react";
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
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create a room</DialogTitle>
          <DialogDescription>Pick a starting point. You can add time from inside the room.</DialogDescription>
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
  { id: "handoff", label: "Quick handoff", hint: "15 min, closes after 5 quiet min", Icon: Zap, settings: { minutes: 15, idle: 5, encrypted: false, pinOn: false, ownerUploadsOnly: false } },
  { id: "meeting", label: "Meeting", hint: "2 hours", Icon: Users, settings: { minutes: 120, idle: null, encrypted: false, pinOn: false, ownerUploadsOnly: false } },
  { id: "private", label: "Private", hint: "Encrypted + PIN, closes after 10 quiet min", Icon: ShieldCheck, settings: { minutes: 50, idle: 10, encrypted: true, pinOn: true, ownerUploadsOnly: false } },
];

const selectCls = "h-9 rounded-md border bg-background px-2 text-sm";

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
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="room-name" className="text-sm font-medium">
          Room name
        </label>
        <div className="flex gap-2">
          <Input
            id="room-name"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value.slice(0, ROOM_NAME_MAX_LENGTH))}
            maxLength={ROOM_NAME_MAX_LENGTH}
            autoComplete="off"
            autoFocus
          />
          <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => setRoomName(generateRoomName())} aria-label="Suggest another name" title="Suggest another name">
            <Shuffle />
          </Button>
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Kind of room</legend>
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map(({ id, label, hint, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={template === id}
              onClick={() => pick(id)}
              className={cn(
                "flex flex-col items-start gap-0.5 rounded-lg border p-2.5 text-left transition-colors",
                template === id ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "hover:border-foreground/30"
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Icon className="size-4 text-muted-foreground" />
                {label}
              </span>
              <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <button type="button" onClick={() => setMore((v) => !v)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" aria-expanded={more}>
          <ChevronDown className={cn("size-4 transition-transform", more && "rotate-180")} />
          {more ? "Fewer options" : "More options"}
        </button>
        {more && (
          <div className="mt-3 space-y-3 rounded-lg border p-3 text-sm">
            <label className="flex items-center justify-between gap-3">
              Open for
              <select className={selectCls} value={s.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
                {[15, 30, 50, 120, 240].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} minutes` : `${m / 60} hours`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>
                Close when quiet
                <span className="block text-xs text-muted-foreground">Closes early if nobody posts for a while</span>
              </span>
              <select className={selectCls} value={s.idle ?? ""} onChange={(e) => set({ idle: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Off</option>
                {[5, 10, 30].map((m) => (
                  <option key={m} value={m}>
                    After {m} min
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={s.pinOn} onChange={(e) => set({ pinOn: e.target.checked })} />
              <span className="flex-1">
                Require a PIN to join
                <span className="block text-xs text-muted-foreground">On top of the code. 10 wrong tries lock the room.</span>
                {s.pinOn && (
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="4-8 digits"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                    className="mt-2 h-9 w-36 font-mono tracking-widest"
                    aria-label="Room PIN"
                    aria-invalid={!pinValid || undefined}
                  />
                )}
              </span>
            </label>
            <label className={cn("flex items-start gap-2.5", !canEncrypt && "opacity-60")}>
              <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={s.encrypted} disabled={!canEncrypt} onChange={(e) => set({ encrypted: e.target.checked })} />
              <span>
                End-to-end encrypted
                <span className="block text-xs text-muted-foreground">
                  {canEncrypt
                    ? "Messages, notes and files are locked with a key that lives only in the invite link. The server can't read them. Link previews and AI summaries are off."
                    : "Needs a secure page (https or localhost). Not available on this address."}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={s.ownerUploadsOnly} onChange={(e) => set({ ownerUploadsOnly: e.target.checked })} />
              <span>
                Only owners can upload files
                <span className="block text-xs text-muted-foreground">Everyone can still chat and download.</span>
              </span>
            </label>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!roomName.trim() || !pinValid || loading}>
          {loading ? "Creating…" : "Create room"}
        </Button>
      </div>
    </form>
  );
}
