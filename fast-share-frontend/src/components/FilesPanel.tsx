"use client";

import { useRef, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import {
  FileText,
  FileImage,
  FileVideo,
  FileAudio,
  FileArchive,
  File as FileIcon,
  Download,
  Eye,
  Trash2,
  Upload,
  Loader2,
  Flame,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FileItem } from "@/api/files.api";
import { formatBytes, splitFilename } from "@/lib/format";
import { previewKind } from "@/components/FilePreviewDialog";
import { cn } from "@/lib/utils";

export function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "heic"].includes(ext)) return FileImage;
  if (["mp4", "webm", "mov", "mkv"].includes(ext)) return FileVideo;
  if (["mp3", "wav", "ogg", "m4a"].includes(ext)) return FileAudio;
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return FileArchive;
  if (["pdf", "doc", "docx", "txt", "md", "xls", "xlsx", "csv", "ppt", "pptx"].includes(ext)) return FileText;
  return FileIcon;
}

/** Truncates the middle of long names but always shows the extension. */
export function FileName({ name, className }: { name: string; className?: string }) {
  const { base, ext } = splitFilename(name);
  return (
    <span className={cn("flex min-w-0", className)} title={name}>
      <span className="truncate">{base}</span>
      <span className="shrink-0">{ext}</span>
    </span>
  );
}

export interface UploadJob {
  id: number;
  name: string;
  /** 0..1 */
  progress: number;
}

interface FilesPanelProps {
  files: FileItem[];
  loading: boolean;
  disabled?: boolean;
  /** Owners can delete any file */
  canDelete: boolean;
  /** Uploads waiting or in flight (one queue for the picker, drops and pasted files) */
  uploads: UploadJob[];
  /** once: the first download by someone else deletes the file */
  onUpload: (files: File[], once: boolean) => void;
  onDownload: (id: number, filename: string) => void;
  onOpen: (file: FileItem) => void;
  onDelete: (id: number) => void;
}

export function FilesPanel({ files, loading, disabled, canDelete, uploads, onUpload, onDownload, onOpen, onDelete }: FilesPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [once, setOnce] = useState(false);

  const upload = (list: FileList | null | undefined) => {
    if (list?.length) onUpload([...list], once);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <section
      aria-label="Files"
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragging(false);
        if (!disabled) upload(e.dataTransfer.files);
      }}
      className={cn("relative flex min-h-0 flex-col", dragging && "after:pointer-events-none after:absolute after:inset-2 after:rounded-xl after:border-2 after:border-dashed after:border-primary after:bg-primary/5")}
    >
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
        <h2 className="text-sm font-semibold max-lg:sr-only">
          Files <span className="font-normal tabular-nums text-muted-foreground">{files.length || ""}</span>
        </h2>
        <input ref={inputRef} type="file" multiple className="sr-only" tabIndex={-1} onChange={(e) => upload(e.target.files)} />
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={once}
            disabled={disabled}
            onClick={() => setOnce((v) => !v)}
            title="When on, the first download by someone else deletes the file for everyone"
            className={cn(
              "inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors disabled:opacity-50",
              once ? "border-warning/50 bg-warning/10 text-warning" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Flame className="size-3.5" />
            {once ? "One download: on" : "One download"}
          </button>
          <Button variant="outline" size="sm" className="h-8" disabled={disabled} onClick={() => inputRef.current?.click()}>
            <Upload />
            Upload
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {uploads.map((u) => (
          <div key={u.id} className="flex items-center gap-3 rounded-lg px-2 py-2.5" aria-live="polite">
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <FileName name={u.name} className="text-sm" />
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-border" role="progressbar" aria-label={`Uploading ${u.name}`} aria-valuenow={Math.round(u.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${Math.max(3, u.progress * 100)}%` }} />
                </div>
                <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{u.progress ? `${Math.round(u.progress * 100)}%` : "…"}</span>
              </div>
            </div>
          </div>
        ))}

        {loading ? (
          <div className="space-y-2 px-2">
            <Skeleton className="h-11 rounded-lg" />
            <Skeleton className="h-11 rounded-lg" />
          </div>
        ) : files.length === 0 && uploads.length === 0 ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="mx-2 flex w-[calc(100%-1rem)] flex-col items-center rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:pointer-events-none"
          >
            <span className="font-medium text-foreground">Drop files here or browse</span>
            <span className="mt-1 text-xs">Up to 50 MB. Files are deleted when the room closes.</span>
          </button>
        ) : (
          <ul className="space-y-0.5">
            {files.map((file) => {
              const Icon = iconFor(file.filename);
              // Previewing someone else's one-time file would use up its single download
              const canPreview = !!previewKind(file.filename) && (!file.once || file.mine);
              return (
                <li key={file.id} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground">
                    <Icon className="size-4" />
                  </span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                    // Someone else's one-time file only downloads through the explicit button, never by a stray click
                    disabled={!canPreview && !!file.once && !file.mine}
                    onClick={() => (canPreview ? onOpen(file) : onDownload(file.id, file.filename))}
                    title={canPreview ? "Preview" : "Download"}
                  >
                    <FileName name={file.filename} className="text-sm font-medium" />
                    <p className="text-xs text-muted-foreground">
                      {file.once && (
                        <span className="mr-1.5 inline-flex items-center gap-0.5 text-warning" title="The first download by someone else deletes it">
                          <Flame className="size-3" />
                          {file.mine ? "One download" : "Opens once"}
                        </span>
                      )}
                      {formatBytes(file.size)}
                      <span className="mx-1.5">/</span>
                      {formatDistanceToNowStrict(new Date(file.created_at * 1000), { addSuffix: true })}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                    {canPreview && (
                      <Button variant="ghost" size="icon" className="size-8" onClick={() => onOpen(file)} aria-label={`Preview ${file.filename}`} title="Preview">
                        <Eye />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => onDownload(file.id, file.filename)} aria-label={`Download ${file.filename}`} title={file.once && !file.mine ? "Download (then it's deleted for everyone)" : "Download"}>
                      <Download />
                    </Button>
                    {canDelete && (
                      <Button variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive" onClick={() => onDelete(file.id)} aria-label={`Delete ${file.filename}`} title="Delete">
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
