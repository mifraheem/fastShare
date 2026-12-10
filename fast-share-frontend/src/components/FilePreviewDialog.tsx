"use client";

import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileItem } from "@/api/files.api";
import { formatBytes } from "@/lib/format";

const KINDS: Record<string, "image" | "frame" | "video" | "audio"> = {
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", svg: "image",
  pdf: "frame", txt: "frame",
  mp4: "video", webm: "video", mov: "video",
  mp3: "audio", wav: "audio", ogg: "audio", m4a: "audio",
};

export const previewKind = (filename: string) => KINDS[filename.split(".").pop()?.toLowerCase() ?? ""];

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  svg: "image/svg+xml", pdf: "application/pdf", txt: "text/plain", mp4: "video/mp4", webm: "video/webm",
  mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
};
export const mimeFor = (filename: string) => MIME[filename.split(".").pop()?.toLowerCase() ?? ""];

interface FilePreviewDialogProps {
  file: FileItem | null;
  onClose: () => void;
  onDownload: (id: number, filename: string) => void;
  /** Encrypted rooms: fetch + decrypt the file in the browser instead of loading the storage URL */
  loadBlob?: (file: FileItem) => Promise<Blob>;
}

/** View images, PDFs, text, video and audio without leaving the room. */
export function FilePreviewDialog({ file, onClose, onDownload, loadBlob }: FilePreviewDialogProps) {
  const kind = file ? previewKind(file.filename) : undefined;
  const [blob, setBlob] = useState<{ id: number; url: string } | { id: number; error: string } | null>(null);

  useEffect(() => {
    if (!file || !loadBlob) return;
    let url = "";
    let cancelled = false;
    loadBlob(file).then(
      (b) => {
        url = URL.createObjectURL(b);
        if (cancelled) URL.revokeObjectURL(url);
        else setBlob({ id: file.id, url });
      },
      (err) => !cancelled && setBlob({ id: file.id, error: (err as Error).message })
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, loadBlob]);

  // Plain rooms: same-origin route checks membership via cookie, then redirects to a short-lived storage URL
  const current = blob && file && blob.id === file.id ? blob : null;
  const src = !file ? "" : loadBlob ? (current && "url" in current ? current.url : "") : `/api/files/${file.id}/download`;
  const waiting = !!loadBlob && !src;

  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92dvh] max-w-[min(960px,94vw)] flex-col gap-3 p-4 sm:p-5">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="truncate text-base">{file?.filename}</DialogTitle>
          <DialogDescription>{file ? formatBytes(file.size) : ""}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-muted/40">
          {waiting && (
            <p className="flex items-center gap-2 p-10 text-sm text-muted-foreground">
              {current && "error" in current ? current.error : <><Loader2 className="size-4 animate-spin" /> Decrypting…</>}
            </p>
          )}
          {!src ? null : kind === "image" && (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL, not optimizable
            <img src={src} alt={file?.filename} className="max-h-[70dvh] w-auto max-w-full object-contain" />
          )}
          {src && kind === "frame" && (
            // Files are served from the storage domain, not ours. PDFs can't render in a sandboxed frame; text can.
            <iframe
              src={src}
              title={file?.filename}
              className="h-[70dvh] w-full bg-white"
              sandbox={file?.filename.toLowerCase().endsWith(".pdf") ? undefined : ""}
            />
          )}
          {src && kind === "video" && <video src={src} controls className="max-h-[70dvh] max-w-full" />}
          {src && kind === "audio" && <audio src={src} controls className="w-full max-w-md p-6" />}
        </div>
        {file && (
          <Button variant="outline" className="self-end" onClick={() => onDownload(file.id, file.filename)}>
            <Download />
            Download
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
