"use client";

import { createElement, useState } from "react";
import { format } from "date-fns";
import { Download, Eye, Flame } from "lucide-react";

import { Avatar } from "@/components/Avatar";
import { FileName, iconFor } from "@/components/FilesPanel";
import { previewKind } from "@/components/FilePreviewDialog";
import type { FileItem } from "@/api/files.api";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

interface ChatFileProps {
  /** A file in the room, or an upload still in flight (name + progress only) */
  file: FileItem | { filename: string; progress: number };
  sender: string;
  isOwn: boolean;
  grouped: boolean;
  onOpen?: (file: FileItem) => void;
  onDownload?: (id: number, filename: string) => void;
  /** Inline image URL (small, non-one-time images in unencrypted rooms) */
  thumb?: string;
}

/**
 * A file shown in the conversation, where it was shared, laid out like ChatMessage
 * (same avatar, alignment and grouping). Small images show inline (see thumbFor in RoomView);
 * everything else is an icon card. Tapping opens the preview.
 */
export function ChatFile({ file, sender, isOwn, grouped, onOpen, onDownload, thumb }: ChatFileProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const showThumb = !!thumb && !thumbFailed && !("progress" in file);
  const uploading = "progress" in file;
  // Previewing someone else's one-time file would use up its single download
  const canPreview = !uploading && !!previewKind(file.filename) && (!file.once || file.mine);
  const time = uploading ? "Uploading…" : format(new Date(file.created_at * 1000), "h:mm a");

  return (
    <div
      id={uploading ? undefined : `file-${file.id}`}
      className={cn("flex gap-2.5", grouped ? "mt-1" : "mt-4 first:mt-0", isOwn && "flex-row-reverse")}
    >
      {!isOwn && (grouped ? <span className="w-8 shrink-0" aria-hidden /> : <Avatar name={sender} />)}

      <div className={cn("flex min-w-0 max-w-[82%] flex-col sm:max-w-[70%]", isOwn && "items-end")}>
        {!grouped && (
          <div className={cn("mb-1 flex items-baseline gap-2 px-0.5", isOwn && "flex-row-reverse")}>
            {!isOwn && <span className="truncate text-[13px] font-semibold">{sender}</span>}
            <time className="text-xs text-muted-foreground">{time}</time>
          </div>
        )}

        <div
          className={cn(
            "w-[min(300px,100%)] overflow-hidden rounded-2xl border",
            isOwn ? "rounded-tr-md border-primary/20 bg-primary/[0.06]" : "rounded-tl-md bg-card"
          )}
        >
          {showThumb && !uploadingFile(file) && (
            <button type="button" onClick={() => onOpen?.(file)} className="block w-full bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-label={`Preview ${file.filename}`}>
              {/* Fixed frame: the chat doesn't jump when the image arrives. Lazy: only loads near the screen. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL behind our API; next/image would proxy it */}
              <img
                src={thumb}
                alt=""
                loading="lazy"
                decoding="async"
                onError={() => setThumbFailed(true)}
                className="aspect-[4/3] w-full object-cover"
              />
            </button>
          )}
          <div className="flex items-center gap-3 p-2.5 pr-1.5">
          <button
            type="button"
            disabled={uploading || (!canPreview && !!file.once && !file.mine)}
            // Someone else's one-time file only downloads through the explicit button, never by a stray tap
            onClick={() => !uploading && (canPreview ? onOpen?.(file) : onDownload?.(file.id, file.filename))}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            title={uploading ? undefined : canPreview ? "Preview" : "Download"}
          >
            {!showThumb && (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-background text-muted-foreground">
                {createElement(iconFor(file.filename), { className: "size-[18px]" })}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <FileName name={file.filename} className="text-sm font-medium" />
              {uploading ? (
                <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(file.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <span
                    className="block h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${Math.max(0.03, file.progress)})` }}
                  />
                </span>
              ) : (
                <span className="block text-xs text-muted-foreground">
                  {file.once && (
                    <span className="mr-1.5 inline-flex items-center gap-0.5 text-warning" title="The first download by someone else deletes it">
                      <Flame className="size-3" />
                      {file.mine ? "One download" : "Opens once"}
                    </span>
                  )}
                  {formatBytes(file.size)}
                </span>
              )}
            </span>
          </button>

          {!uploading && (
            <span className="flex shrink-0 items-center">
              {canPreview && (
                <button
                  type="button"
                  onClick={() => onOpen?.(file)}
                  className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label={`Preview ${file.filename}`}
                  title="Preview"
                >
                  <Eye className="size-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onDownload?.(file.id, file.filename)}
                className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label={`Download ${file.filename}`}
                title={file.once && !file.mine ? "Download (then it's deleted for everyone)" : "Download"}
              >
                <Download className="size-4" />
              </button>
            </span>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

const uploadingFile = (f: ChatFileProps["file"]): f is { filename: string; progress: number } => "progress" in f;
