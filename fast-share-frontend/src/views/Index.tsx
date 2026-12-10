"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Clock, Lock, UserX, Upload } from "lucide-react";
import { HowItWorks, LogoMark, TimeRing, EmptyRoomsArt } from "@/components/HowItWorks";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DisplayNameBadge } from "@/components/DisplayNameBadge";
import { CreateRoomModal } from "@/components/CreateRoomModal";
import { CodeInput } from "@/components/CodeInput";
import { TextBlurReveal } from "@/components/wensity/text-blur-reveal";
import { TextShimmer } from "@/components/wensity/text-shimmer";
import { useCreateRoom, useJoinRoom, useJoinedRooms } from "@/hooks/useRooms";
import { roomPath, timeLeftLabel, extractRoomCode } from "@/lib/format";
import { joinErrorKind, type CreateRoomOptions } from "@/api/rooms.api";
import { newRoomKey, saveRoomKey, keyFromLink, roomKeyText } from "@/lib/e2ee";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Turn API error messages into something a person can act on. */
function joinErrorMessage(err: unknown): string {
  switch (joinErrorKind(err)) {
    case "not-found": return "No room uses that code. Check it with whoever shared it.";
    case "expired": return "That room has closed.";
    case "pin-locked": return "Too many wrong PINs: the room locked itself. Ask the owner to unlock it.";
    case "locked": return "This room is locked by its owner.";
    case "pin-wrong": return "That PIN isn't right.";
    case "removed": return "You were removed from this room.";
    default: return "Couldn't join the room. Try again.";
  }
}

/** Where to go after joining: encrypted rooms carry their key in the link fragment */
const roomHref = (room: { name: string; code: string }) => {
  const k = roomKeyText(room.code);
  return roomPath(room) + (k ? `#k=${k}` : "");
};

export default function Index() {
  const router = useRouter();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [code, setCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [pinNeeded, setPinNeeded] = useState(false);
  const [pin, setPin] = useState("");

  // Re-render the "x min left" labels every 30 s
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(t);
  }, []);

  // Safety net: a dialog closed by navigating away can leave <body> unclickable
  useEffect(() => {
    if (!document.querySelector("[role=dialog],[role=alertdialog]")) document.body.style.pointerEvents = "";
  }, []);

  const { data: joinedRoomsData, isLoading: roomsLoading, isError: roomsError } = useJoinedRooms(false);
  const createRoomMutation = useCreateRoom();
  const joinRoomMutation = useJoinRoom();
  const rooms = joinedRoomsData?.rooms ?? [];

  const handleCreateRoom = async (opts: CreateRoomOptions) => {
    try {
      // Encrypted rooms: the key is made here and never sent to the server
      const key = opts.encrypted ? newRoomKey() : null;
      const room = await createRoomMutation.mutateAsync(opts);
      if (key) saveRoomKey(room.code, key);
      setIsCreateOpen(false);
      router.push(roomHref(room));
    } catch (err) {
      toast.error((err as Error).message || "Couldn't create the room. Try again.");
    }
  };

  const join = async (value: string, withPin?: string) => {
    if (value.length !== 6 || joinRoomMutation.isPending) return;
    setJoinError(null);
    try {
      const room = await joinRoomMutation.mutateAsync({ code: value, pin: withPin });
      router.push(roomHref(room));
    } catch (err) {
      const kind = joinErrorKind(err);
      if (kind === "pin-required" || kind === "pin-wrong") setPinNeeded(true);
      setJoinError(kind === "pin-required" ? null : joinErrorMessage(err));
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    join(code, pinNeeded ? pin : undefined);
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <span className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
          <LogoMark className="size-5" />
          FastShare
        </span>
        <div className="flex items-center gap-1">
          <DisplayNameBadge />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
        {/* Hero: what this is + the two ways in */}
        <section className="grid gap-10 border-b pb-14 pt-10 sm:pt-16 md:grid-cols-[1.15fr_1fr] md:items-center md:gap-16">
          <div>
            {/* The page's one orchestrated moment: the promise settles into place */}
            <TextBlurReveal
              as="h1"
              text="Private rooms that close themselves."
              startOnView={false}
              delay={70}
              stepDuration={0.3}
              className="text-[2.5rem] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[3.5rem]"
            />
            <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-muted-foreground">
              Chat and share files with anyone who has the code. A room closes after 50 minutes
              unless its owner adds time, and everything inside is deleted.
            </p>
            <ul className="mt-6 grid max-w-[46ch] grid-cols-2 gap-x-6 gap-y-2.5 text-sm text-muted-foreground">
              {[
                [UserX, "No sign-up"],
                [Clock, "Deletes itself"],
                [Upload, "Files up to 50 MB"],
                [Lock, "Lock when ready"],
              ].map(([Icon, label]) => {
                const I = Icon as typeof Clock;
                return (
                  <li key={label as string} className="flex items-center gap-2">
                    <I className="size-4 shrink-0 text-foreground/70" />
                    {label as string}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-xl border bg-card p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6">
            <form onSubmit={handleJoin} className="space-y-3">
              <label htmlFor="room-code" className="flex items-baseline justify-between text-sm font-medium">
                Join with a code
                <span className="text-xs font-normal text-muted-foreground">or paste an invite link</span>
              </label>
              <CodeInput
                id="room-code"
                value={code}
                onChange={(v) => {
                  // Joins as soon as the 6th character is typed or a link is pasted
                  if (v.length === 6 && code.length < 6) join(v);
                  setCode(v);
                  setJoinError(null);
                  setPinNeeded(false);
                  setPin("");
                }}
                onPasteText={(text) => {
                  // An encrypted room's invite link carries its key after #: keep it for this code
                  const k = keyFromLink(text);
                  const c = extractRoomCode(text);
                  if (k && c.length === 6) saveRoomKey(c, k);
                }}
                autoFocus
                invalid={!!joinError}
              />
              {pinNeeded && (
                <div className="space-y-1.5">
                  <label htmlFor="room-pin" className="text-sm font-medium">
                    This room needs a PIN
                  </label>
                  <Input
                    id="room-pin"
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    placeholder="4-8 digits"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                    className="h-11 font-mono text-lg tracking-[0.3em]"
                  />
                </div>
              )}
              {joinError && (
                <p role="alert" className="text-sm text-destructive">
                  {joinError}
                </p>
              )}
              <Button
                type="submit"
                className="h-11 w-full"
                disabled={code.length !== 6 || (pinNeeded && pin.length < 4) || joinRoomMutation.isPending}
              >
                {joinRoomMutation.isPending ? (
                  <TextShimmer
                    text="Joining…"
                    duration={1.4}
                    baseColor="hsl(var(--primary-foreground) / 0.55)"
                    shimmerColor="hsl(var(--primary-foreground))"
                  />
                ) : (
                  "Join room"
                )}
              </Button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or
              <span className="h-px flex-1 bg-border" />
            </div>

            <Button variant="outline" className="h-11 w-full" onClick={() => setIsCreateOpen(true)}>
              Create a room
            </Button>
          </div>
        </section>

        {/* Joined rooms */}
        <section className="pt-10">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Your rooms</h2>
            {rooms.length > 0 && (
              <span className="text-sm tabular-nums text-muted-foreground">{rooms.length} open</span>
            )}
          </div>

          {roomsLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
          ) : roomsError ? (
            <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
              Couldn&apos;t load your rooms. Refresh the page to try again.
            </p>
          ) : rooms.length === 0 ? (
            <div className="flex items-center gap-4 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              <EmptyRoomsArt />
              <p>
                Rooms you create or join show up here until they close.{" "}
                <button onClick={() => setIsCreateOpen(true)} className="font-medium text-foreground underline underline-offset-2">
                  Create one
                </button>
              </p>
            </div>
          ) : (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {rooms.map((room) => {
                const left = room.expires_at - now;
                return (
                  <li key={room.code}>
                    <button
                      onClick={() => router.push(roomHref(room))}
                      className="group grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-4 py-3.5 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_7rem_6rem_9rem_auto] sm:px-5"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <TimeRing fraction={left / Math.max(1, room.expires_at - room.created_at)} low={left < 300} />
                        <span className="truncate font-medium">{room.name}</span>
                      </span>
                      <span className="hidden font-mono text-sm text-muted-foreground sm:block">
                        {room.code}
                      </span>
                      <span className="hidden text-sm text-muted-foreground sm:block">
                        {room.owner ? "Owner" : "Member"}
                      </span>
                      <span
                        className={cn(
                          "row-span-2 text-right text-sm tabular-nums sm:row-span-1 sm:text-left",
                          left < 300 ? "text-warning" : "text-muted-foreground"
                        )}
                      >
                        {timeLeftLabel(room.expires_at, now)}
                      </span>
                      <span className="text-xs text-muted-foreground sm:hidden">
                        <span className="font-mono">{room.code}</span>
                        {room.owner ? ", owner" : ""}
                      </span>
                      <ChevronRight className="hidden size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="mt-14">
          <HowItWorks />
        </div>
      </main>

      <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs text-muted-foreground sm:px-6">
        No accounts, no tracking. When a room closes, its messages and files are deleted from our servers.
      </footer>

      <CreateRoomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreateRoom={handleCreateRoom}
        loading={createRoomMutation.isPending}
      />
    </div>
  );
}
