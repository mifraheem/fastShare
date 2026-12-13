"use client";

import { ArrowDownToLine, ArrowUpFromLine, Check, Wifi, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FileName } from "@/components/FilesPanel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Transfer {
  id: string;
  dir: "in" | "out";
  peerName: string;
  name: string;
  size: number;
  status: "incoming" | "waiting" | "connecting" | "moving" | "done" | "failed";
  bytes: number;
  /** bytes per second, smoothed */
  speed: number;
  reason?: string;
  /** receiver: streamed to a file the user picked */
  toDisk?: boolean;
  /** sender: can fall back to a normal room upload */
  canUpload?: boolean;
}

interface Props {
  transfers: Transfer[];
  /** Big files on browsers that keep them in memory get a warning */
  memoryOnly: boolean;
  onAccept: (t: Transfer) => void;
  onDecline: (t: Transfer) => void;
  onCancel: (t: Transfer) => void;
  onDismiss: (t: Transfer) => void;
  onUpload: (t: Transfer) => void;
}

const BIG_FOR_MEMORY = 1024 ** 3;

function eta(t: Transfer) {
  if (!t.speed || t.bytes >= t.size) return "";
  const s = Math.ceil((t.size - t.bytes) / t.speed);
  return s < 60 ? `${s}s left` : s < 3600 ? `${Math.ceil(s / 60)} min left` : `${(s / 3600).toFixed(1)} h left`;
}

function title(t: Transfer) {
  switch (t.status) {
    case "incoming":
      return `${t.peerName} wants to send you a file`;
    case "waiting":
      return `Waiting for ${t.peerName} to accept`;
    case "connecting":
      return "Connecting directly…";
    case "moving":
      return t.dir === "out" ? `Sending to ${t.peerName}` : `Receiving from ${t.peerName}`;
    case "done":
      return t.dir === "out" ? `Sent to ${t.peerName}` : t.toDisk ? "Saved" : "Received";
    case "failed":
      return "Transfer didn't finish";
  }
}

/** Center-screen card for device-to-device transfers: accept/decline, live progress, result. */
export function DirectTransferDialog({ transfers, memoryOnly, onAccept, onDecline, onCancel, onDismiss, onUpload }: Props) {
  const busy = transfers.some((t) => t.status !== "done" && t.status !== "failed");
  const open = transfers.length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !busy) transfers.forEach(onDismiss);
      }}
    >
      <DialogContent
        className={cn("max-w-sm", busy && "[&>button:last-child]:hidden")}
        onInteractOutside={(e) => busy && e.preventDefault()}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Direct transfer</DialogTitle>
          <DialogDescription>Files sent device to device over your network</DialogDescription>
        </DialogHeader>
        {/* min-w-0: grid items grow to fit long file names otherwise */}
        <div className="min-w-0 space-y-5">
          {transfers.map((t) => {
            const pct = t.size ? Math.min(100, (t.bytes / t.size) * 100) : 0;
            const Icon = t.status === "done" ? Check : t.dir === "out" ? ArrowUpFromLine : ArrowDownToLine;
            return (
              <div key={t.id} className="space-y-3">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                      t.status === "failed" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"
                    )}
                  >
                    {t.status === "failed" ? <X className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{title(t)}</p>
                    <p className="flex min-w-0 gap-1 text-sm text-muted-foreground">
                      <FileName name={t.name} />
                      <span className="shrink-0">· {formatBytes(t.size)}</span>
                    </p>
                  </div>
                </div>

                {t.status === "incoming" && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Wifi className="h-3.5 w-3.5" /> Straight from their device. It never touches the server.
                  </p>
                )}
                {t.status === "incoming" && memoryOnly && t.size > BIG_FOR_MEMORY && (
                  <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
                    Large file. This browser holds it in memory until it finishes, so it may fail on this device. Chrome or Edge on a computer can take any size.
                  </p>
                )}

                {(t.status === "moving" || t.status === "connecting") && (
                  <div className="space-y-1.5">
                    <div
                      className="h-2 overflow-hidden rounded-full bg-border"
                      role="progressbar"
                      aria-label={`Transferring ${t.name}`}
                      aria-valuenow={Math.round(pct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${Math.max(2, pct)}%` }} />
                    </div>
                    <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                      <span>
                        {formatBytes(t.bytes)} of {formatBytes(t.size)}
                      </span>
                      <span>{t.speed ? `${formatBytes(t.speed)}/s · ${eta(t)}` : `${Math.floor(pct)}%`}</span>
                    </div>
                  </div>
                )}

                {t.status === "done" && (
                  <p className="text-sm text-muted-foreground">
                    {t.dir === "out" ? "They have the whole file." : t.toDisk ? "Written to the file you picked." : "Saved to your downloads."}
                  </p>
                )}
                {t.status === "failed" && <p className="text-sm text-muted-foreground">{t.reason}</p>}

                <div className="flex justify-end gap-2">
                  {t.status === "incoming" && (
                    <>
                      <Button variant="outline" onClick={() => onDecline(t)}>
                        Decline
                      </Button>
                      <Button onClick={() => onAccept(t)}>Accept</Button>
                    </>
                  )}
                  {(t.status === "waiting" || t.status === "connecting" || t.status === "moving") && (
                    <Button variant="outline" onClick={() => onCancel(t)}>
                      Cancel
                    </Button>
                  )}
                  {t.status === "failed" && t.canUpload && (
                    <Button variant="outline" onClick={() => onUpload(t)}>
                      Upload to room instead
                    </Button>
                  )}
                  {(t.status === "done" || t.status === "failed") && <Button onClick={() => onDismiss(t)}>Done</Button>}
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
