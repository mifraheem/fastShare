"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Share2 } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface QrInviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Path of the room page, e.g. /room/Calm-Harbor/ABC123 */
  path: string;
  code: string;
  locked?: boolean;
}

/** Scan to open the room on another device (e.g. laptop -> phone). Generated locally, nothing leaves the browser. */
export function QrInviteDialog({ open, onOpenChange, path, code, locked }: QrInviteDialogProps) {
  const [svg, setSvg] = useState("");
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState("");

  useEffect(() => {
    if (!open) return;
    const full = window.location.origin + path;
    let cancelled = false;
    QRCode.toString(full, { type: "svg", margin: 4, errorCorrectionLevel: "M" }).then((s) => {
      if (!cancelled) {
        setUrl(full);
        setSvg(s);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, path]);

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copyLink = async () => {
    if (!(await copyText(url))) return void toast.error("Couldn't copy. Select the link above instead.");
    setCopied(true);
    toast.success("Invite link copied");
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xs sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Join from another device</DialogTitle>
          <DialogDescription>
            {locked ? "This room is locked: only people already in it can open it." : "Scan with a phone camera to open this room."}
          </DialogDescription>
        </DialogHeader>
        <div
          className="mx-auto aspect-square w-full max-w-[240px] rounded-xl bg-white p-0.5 [&_svg]:h-full [&_svg]:w-full"
          role="img"
          aria-label={`QR code for room ${code}`}
          // SVG string generated locally by the qrcode library from our own URL
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <p className="text-center font-mono text-lg tracking-[0.2em]">{code}</p>
        {/* Selectable, so it can be copied by hand where the clipboard is blocked */}
        <p className="select-all break-all rounded-md bg-muted px-2 py-1.5 text-center text-xs text-muted-foreground">{url}</p>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={copyLink} disabled={!url}>
            {copied ? <Check className="text-success" /> : <Copy />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          {canShare && (
            <Button
              variant="outline"
              className="flex-1"
              disabled={!url}
              onClick={() => navigator.share({ title: "FastShare room", text: `Join my FastShare room (code ${code})`, url }).catch(() => {})}
            >
              <Share2 />
              Share
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
