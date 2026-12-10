"use client";

import { useRef, useState } from "react";
import { Check, Copy, Link2, MoreHorizontal, QrCode, Send, ShieldCheck, ShieldOff, UserMinus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/Avatar";
import { DisplayNameBadge } from "@/components/DisplayNameBadge";
import type { RoomDetailMember } from "@/api/rooms.api";
import { cn } from "@/lib/utils";

interface PeoplePanelProps {
  members: RoomDetailMember[];
  memberCount: number;
  onlineIds: Set<number>;
  roomCode: string;
  /** I'm the owner: can make/unmake co-owners and remove anyone */
  isOwner: boolean;
  /** Owner or co-owner: can remove plain members */
  canManage: boolean;
  copied: boolean;
  /** Direct (device-to-device) send is possible in this browser */
  canSendDirect: boolean;
  onCopyCode: () => void;
  onCopyLink: () => void;
  onShowQr: () => void;
  onSetRole: (member: RoomDetailMember, role: "admin" | "member") => void;
  onRemove: (member: RoomDetailMember) => void;
  onSendDirect: (member: RoomDetailMember, file: File) => void;
  className?: string;
}

export function PeoplePanel({
  members,
  memberCount,
  onlineIds,
  roomCode,
  isOwner,
  canManage,
  copied,
  canSendDirect,
  onCopyCode,
  onCopyLink,
  onShowQr,
  onSetRole,
  onRemove,
  onSendDirect,
  className,
}: PeoplePanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<RoomDetailMember | null>(null);

  return (
    <section aria-label="People" className={cn("shrink-0 px-4 py-4", className)}>
      <h2 className="text-sm font-semibold max-lg:sr-only">
        People <span className="font-normal tabular-nums text-muted-foreground">{memberCount || ""}</span>
      </h2>
      <input
        ref={fileRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && target) onSendDirect(target, f);
          e.target.value = "";
        }}
      />
      <ul className="space-y-0.5 lg:mt-2">
        {members.map((m) => {
          const online = onlineIds.has(m.id);
          const canRemove = !m.me && m.role !== "owner" && (isOwner || (canManage && m.role === "member"));
          const showMenu = !m.me && (canRemove || (isOwner && m.role !== "owner") || (online && canSendDirect));
          return (
            <li key={m.id} className="group flex items-center gap-2.5 py-1.5 text-sm">
              <span className="relative shrink-0">
                <Avatar name={m.name} className="size-7 text-[10px]" />
                {online && <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-success" title="Online" />}
              </span>
              <span className="min-w-0 truncate">
                {m.name}
                {m.me && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {m.role === "owner" ? "Owner" : m.role === "admin" ? "Co-owner" : ""}
              </span>
              {showMenu && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground" aria-label={`Options for ${m.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {online && canSendDirect && (
                      <DropdownMenuItem
                        onClick={() => {
                          setTarget(m);
                          fileRef.current?.click();
                        }}
                      >
                        <Send className="mr-2 size-4" />
                        Send a file directly…
                      </DropdownMenuItem>
                    )}
                    {isOwner && m.role !== "owner" && (
                      <DropdownMenuItem onClick={() => onSetRole(m, m.role === "admin" ? "member" : "admin")}>
                        {m.role === "admin" ? <ShieldOff className="mr-2 size-4" /> : <ShieldCheck className="mr-2 size-4" />}
                        {m.role === "admin" ? "Remove co-owner" : "Make co-owner"}
                      </DropdownMenuItem>
                    )}
                    {canRemove && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onRemove(m)}>
                          <UserMinus className="mr-2 size-4" />
                          Remove from room
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 rounded-lg border bg-background p-3">
        <p className="text-xs text-muted-foreground">Invite people with this code</p>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="font-mono text-lg tracking-[0.2em]">{roomCode}</span>
          <div className="flex items-center">
            <Button variant="ghost" size="icon" className="size-8" onClick={onShowQr} aria-label="Show QR code" title="QR code">
              <QrCode />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={onCopyLink} aria-label="Copy invite link" title="Copy invite link">
              <Link2 />
            </Button>
            <Button variant="ghost" size="sm" className="h-8" onClick={onCopyCode}>
              {copied ? <Check className="text-success" /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-4 sm:hidden">
        <p className="px-0.5 text-xs text-muted-foreground">Your name in this room</p>
        <DisplayNameBadge block className="-mx-2 mt-1" />
      </div>
    </section>
  );
}
