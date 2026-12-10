"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { format } from "date-fns";
import { MoreHorizontal, Pencil, Trash2, Copy, Check, Timer, Reply, SmilePlus, Flame } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/Avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { REACTIONS } from "@/lib/reactions";
import { sanitizeMessageHtml, isHtml, htmlToPlainText } from "@/lib/sanitize";
import { linkifyHtml, linkifyText, firstUrl } from "@/lib/linkify";
import { formatCountdown } from "@/lib/format";
import { LinkPreviewCard } from "@/components/LinkPreviewCard";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";

export interface Message {
  id: string;
  sender: string;
  content: string;
  timestamp: Date;
  isOwn: boolean;
}

interface ChatMessageProps {
  message: Message;
  /** Numeric API id – when set with onEdit/onDelete, shows edit/delete for own messages */
  messageId?: number;
  /** Grouped under the previous message from the same sender: hide avatar + name */
  grouped?: boolean;
  onEdit?: (id: number, content: string) => void;
  onDelete?: (id: number) => void;
  isUpdating?: boolean;
  isDeleting?: boolean;
  /** Shown optimistically, not yet confirmed by the server */
  pending?: boolean;
  /** Room code, enables the link preview card */
  roomCode?: string;
  /** Self-destructing message: seconds until it disappears */
  expiresIn?: number | null;
  /** Reply to this message */
  onReply?: () => void;
  /** The message this one replies to: shown above the bubble; null = no longer loaded */
  replyTo?: { id: number; sender: string; text: string } | null;
  onJumpTo?: (id: number) => void;
  reactions?: { emoji: string; count: number; mine: boolean }[];
  onReact?: (emoji: string) => void;
  /** Burn after reading */
  burn?: boolean;
}

// ponytail: length heuristic instead of measuring rendered height; good enough for pasted logs and long notes
const isLong = (text: string, html: string | null) =>
  text.length > 900 || (html ? (html.match(/<(br|div|p|li)\b/gi)?.length ?? 0) : text.split("\n").length) > 14;

export function ChatMessage({
  message,
  messageId,
  grouped = false,
  onEdit,
  onDelete,
  isUpdating,
  isDeleting,
  pending,
  roomCode,
  expiresIn,
  onReply,
  replyTo,
  onJumpTo,
  reactions = [],
  onReact,
  burn,
}: ChatMessageProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const isOwn = message.isOwn;
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(message.content);
  const [copied, setCopied] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editEditableRef = useRef<HTMLDivElement>(null);

  const canMutate = isOwn && messageId != null && (onEdit || onDelete);
  const contentIsHtml = isHtml(message.content);
  const time = format(message.timestamp, "h:mm a");
  const bodyRef = useRef<HTMLDivElement>(null);

  // Sanitized, with bare URLs turned into links (sanitized again after linkify as a safety net)
  const html = useMemo(
    () =>
      sanitizeMessageHtml(
        contentIsHtml ? linkifyHtml(sanitizeMessageHtml(message.content)) : linkifyText(message.content)
      ),
    [message.content, contentIsHtml]
  );
  const previewUrl = useMemo(() => firstUrl(message.content), [message.content]);
  const plain = useMemo(
    () => (contentIsHtml && typeof window !== "undefined" ? htmlToPlainText(message.content) : message.content),
    [message.content, contentIsHtml]
  );
  const long = isLong(plain, contentIsHtml ? message.content : null);
  const [expanded, setExpanded] = useState(false);
  const fullDate = format(message.timestamp, "EEEE, MMMM d, yyyy 'at' h:mm a");

  // One-tap copy on code blocks
  useEffect(() => {
    for (const pre of bodyRef.current?.querySelectorAll("pre") ?? []) {
      if (pre.querySelector("[data-copy-code]")) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.copyCode = "";
      btn.textContent = "Copy";
      btn.className = "code-copy";
      pre.appendChild(btn);
    }
  }, [html, isEditing]);

  const handleBodyClick = async (e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy-code]");
    if (!btn) return;
    const pre = btn.closest("pre");
    const text = [...(pre?.childNodes ?? [])].filter((n) => n !== btn).map((n) => n.textContent).join("");
    if (!(await copyText(text.trim()))) return;
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = "Copy"), 1500);
  };

  useEffect(() => {
    if (!isEditing) return;
    if (contentIsHtml && editEditableRef.current) {
      editEditableRef.current.innerHTML = sanitizeMessageHtml(message.content);
      editEditableRef.current.focus();
    } else {
      editInputRef.current?.focus();
    }
  }, [isEditing, message.content, contentIsHtml]);

  const getEditValue = (): string => {
    if (contentIsHtml) {
      const raw = (editEditableRef.current?.innerHTML ?? editContent).trim();
      return raw ? sanitizeMessageHtml(raw) : "";
    }
    return editContent.trim();
  };

  const handleSaveEdit = () => {
    const value = getEditValue();
    if (value && value !== message.content && onEdit && messageId != null) onEdit(messageId, value);
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setEditContent(message.content);
    setIsEditing(false);
  };

  const editKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSaveEdit();
    }
    if (e.key === "Escape") handleCancelEdit();
  };

  const handleCopy = async () => {
    if (!(await copyText(plain))) return void toast.error("Couldn't copy. Select the text instead.");
    setCopied(true);
    toast.success("Message copied");
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      id={messageId != null ? `msg-${messageId}` : undefined}
      className={cn("flex scroll-mt-24 gap-2.5 rounded-xl transition-colors", grouped ? "mt-1" : "mt-4 first:mt-0", isOwn && "flex-row-reverse")}
    >
      {!isOwn && (grouped ? <span className="w-8 shrink-0" aria-hidden /> : <Avatar name={message.sender} />)}

      <div className={cn("flex min-w-0 max-w-[82%] flex-col sm:max-w-[70%]", isOwn && "items-end")}>
        {!grouped && (
          <div className={cn("mb-1 flex items-baseline gap-2 px-0.5", isOwn && "flex-row-reverse")}>
            {!isOwn && <span className="truncate text-[13px] font-semibold">{message.sender}</span>}
            <time className="text-xs text-muted-foreground" dateTime={message.timestamp.toISOString()} title={fullDate}>
              {pending ? "Sending…" : time}
            </time>
          </div>
        )}

        {replyTo !== undefined && (
          <button
            type="button"
            disabled={!replyTo}
            onClick={() => replyTo && onJumpTo?.(replyTo.id)}
            className={cn(
              "mb-1 flex max-w-full items-center gap-1.5 rounded-lg border-l-2 border-primary/60 bg-muted/60 px-2.5 py-1 text-left text-xs text-muted-foreground hover:bg-muted disabled:cursor-default",
              isOwn && "self-end"
            )}
            title={replyTo ? "Go to the original message" : undefined}
          >
            <Reply className="size-3 shrink-0" />
            {replyTo ? (
              <span className="min-w-0 truncate">
                <span className="font-medium text-foreground">{replyTo.sender}</span> {replyTo.text}
              </span>
            ) : (
              <span>Reply to an earlier message</span>
            )}
          </button>
        )}

        {isEditing ? (
          <div className="w-full min-w-[min(260px,70vw)] rounded-2xl border bg-card p-2">
            {contentIsHtml ? (
              <div
                ref={editEditableRef}
                contentEditable
                suppressContentEditableWarning
                onInput={() => setEditContent(editEditableRef.current?.innerHTML ?? "")}
                onKeyDown={editKeys}
                className="message-body min-h-[72px] rounded-lg border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
              />
            ) : (
              <Input
                ref={editInputRef}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                onKeyDown={editKeys}
                aria-label="Edit message"
              />
            )}
            <div className="mt-2 flex justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={handleCancelEdit}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleSaveEdit} disabled={isUpdating}>
                {isUpdating ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        ) : (
          <div className={cn("group relative max-w-full transition-opacity", (isDeleting || pending) && "opacity-60")}>
            <div
              className={cn("px-3.5 py-2", isOwn ? "bubble-own" : "bubble-other", grouped && (isOwn ? "rounded-tr-md" : "rounded-tl-md"))}
              title={grouped ? fullDate : undefined}
            >
              <div
                ref={bodyRef}
                onClick={handleBodyClick}
                className={cn(
                  "message-body",
                  !contentIsHtml && "whitespace-pre-wrap",
                  long && !expanded && "max-h-72 overflow-hidden [mask-image:linear-gradient(to_bottom,black_75%,transparent)]"
                )}
                dangerouslySetInnerHTML={{ __html: html }}
              />
              {long && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-1 text-xs font-medium underline underline-offset-2 opacity-80 hover:opacity-100"
                >
                  {expanded ? "Show less" : "Show more"}
                </button>
              )}
            </div>

            {/* Actions: on hover with a mouse, always visible on touch screens */}
            <div
              className={cn(
                "absolute top-1/2 flex -translate-y-1/2 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
                isOwn ? "right-full pr-1" : "left-full pl-1"
              )}
            >
              {onReact && !pending && messageId != null && (
                <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="React" title="React">
                      <SmilePlus />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="flex w-auto gap-0.5 p-1" side="top" align={isOwn ? "end" : "start"}>
                    {REACTIONS.map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => {
                          onReact(e);
                          setPickerOpen(false);
                        }}
                        className="rounded-md p-1.5 text-lg leading-none transition-transform hover:scale-125 hover:bg-accent"
                        aria-label={`React ${e}`}
                      >
                        {e}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
              {onReply && !pending && (
                <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" onClick={onReply} aria-label="Reply" title="Reply">
                  <Reply />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                onClick={handleCopy}
                aria-label="Copy message"
                title="Copy message"
              >
                {copied ? <Check className="text-success" /> : <Copy />}
              </Button>
              {canMutate && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="More actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align={isOwn ? "end" : "start"}>
                    {onEdit && (
                      <DropdownMenuItem
                        onClick={() => {
                          setEditContent(message.content);
                          setIsEditing(true);
                        }}
                        disabled={isUpdating}
                      >
                        <Pencil className="mr-2 size-4" />
                        Edit message
                      </DropdownMenuItem>
                    )}
                    {onEdit && onDelete && <DropdownMenuSeparator />}
                    {onDelete && (
                      <DropdownMenuItem
                        onClick={() => onDelete(messageId!)}
                        disabled={isDeleting}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="mr-2 size-4" />
                        Delete message
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        )}

        {reactions.length > 0 && (
          <div className={cn("mt-1 flex flex-wrap gap-1", isOwn && "justify-end")}>
            {reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                disabled={!onReact}
                onClick={() => onReact?.(r.emoji)}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums transition-colors",
                  r.mine ? "border-primary/50 bg-primary/10 text-foreground" : "bg-card text-muted-foreground hover:text-foreground"
                )}
                aria-label={`${r.emoji} ${r.count}${r.mine ? ", including you. Click to remove yours" : ". Click to add yours"}`}
              >
                <span className="text-sm leading-none">{r.emoji}</span>
                {r.count}
              </button>
            ))}
          </div>
        )}
        {burn && (
          <span className="mt-1 inline-flex items-center gap-1 px-0.5 text-xs text-warning" title="Deleted once everyone in the room has seen it">
            <Flame className="size-3" />
            Burns after everyone reads it
          </span>
        )}
        {expiresIn != null && expiresIn > 0 && (
          <span className="mt-1 inline-flex items-center gap-1 px-0.5 text-xs text-warning" title="This message deletes itself">
            <Timer className="size-3" />
            Disappears in {formatCountdown(expiresIn)}
          </span>
        )}
        {roomCode && previewUrl && !pending && !isEditing && <LinkPreviewCard roomCode={roomCode} url={previewUrl} />}
      </div>
    </div>
  );
}
