"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getNotes, putNotes } from "@/api/rooms.api";
import { copyText } from "@/lib/clipboard";

interface NotesPanelProps {
  roomCode: string;
  disabled?: boolean;
  /** Latest version announced over realtime; a newer one reloads the notes when I'm not mid-edit */
  remoteVersion: number;
}

type Status = "idle" | "saving" | "saved" | "error";

/**
 * One shared text box for the room (Wi-Fi password, an address, a snippet) that doesn't scroll away like chat.
 * Saves 800 ms after typing stops. If someone else saved in between, their copy wins and mine
 * goes to the clipboard so nothing is lost.
 */
export function NotesPanel({ roomCode, disabled, remoteVersion }: NotesPanelProps) {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [copied, setCopied] = useState(false);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const n = await getNotes(roomCode);
      versionRef.current = n.version;
      setText(n.notes);
      setLoaded(true);
    } catch {
      setLoaded(true);
    }
  }, [roomCode]);

  useEffect(() => {
    if (!roomCode || disabled) return;
    if (!loaded || (remoteVersion > versionRef.current && !dirtyRef.current)) void load();
  }, [roomCode, disabled, remoteVersion, loaded, load]);

  const save = async (value: string) => {
    setStatus("saving");
    try {
      const r = await putNotes(roomCode, value, versionRef.current);
      if ("conflict" in r) {
        versionRef.current = r.conflict.version;
        setText(r.conflict.notes);
        dirtyRef.current = false;
        const kept = await copyText(value);
        toast.warning("Someone else edited the notes at the same time", {
          description: kept ? "Showing their version. Yours is on your clipboard." : "Showing their version.",
        });
        setStatus("idle");
        return;
      }
      versionRef.current = r.version;
      dirtyRef.current = false;
      setStatus("saved");
    } catch (err) {
      setStatus("error");
      toast.error((err as Error).message);
    }
  };

  const onChange = (value: string) => {
    setText(value);
    dirtyRef.current = true;
    setStatus("idle");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => save(value), 800);
  };

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return (
    <section aria-label="Notes" className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold max-lg:sr-only">Notes</h2>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {status === "saving" ? (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="size-3 animate-spin" /> Saving…
            </span>
          ) : status === "saved" ? (
            "Saved"
          ) : status === "error" ? (
            "Not saved"
          ) : (
            "Everyone in the room can edit"
          )}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto size-8"
          disabled={!text}
          onClick={async () => {
            if (await copyText(text)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }
          }}
          aria-label="Copy notes"
          title="Copy notes"
        >
          {copied ? <Check className="text-success" /> : <Copy />}
        </Button>
      </div>
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || !loaded}
        maxLength={20000}
        placeholder={loaded ? "Wi-Fi password, an address, a to-do list… Anything the room should keep handy." : "Loading…"}
        aria-label="Shared notes"
        className="min-h-[200px] flex-1 resize-none rounded-lg border bg-background p-3 font-mono text-base leading-relaxed [@media(pointer:fine)]:text-[13px] outline-none focus:border-foreground/30 disabled:opacity-60"
      />
    </section>
  );
}
