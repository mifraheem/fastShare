// src/api/rooms.api.ts
import { api } from "./http";
import { ensureClientUUID } from "@/lib/clientUUID";
import { roomKey, encryptText, decryptText } from "@/lib/e2ee";

/* =========================
   Common API Response Types
========================= */

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiError {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/* =========================
   Room Models
========================= */

export interface RoomBase {
  code: string;
  name: string;
  expires_at: number;
  expires_in: number;
}

/* ---- Create Room ---- */

export interface CreateRoomResponse extends RoomBase {
  owner: true;
  created_at: number;
  updated_at: number;
  owner_client_id: number;
  encrypted?: boolean;
}

export interface CreateRoomOptions {
  name?: string;
  /** 5-240, default 50 */
  minutes?: number;
  /** 4-8 digits */
  pin?: string;
  encrypted?: boolean;
  /** Close after this many quiet minutes (2-60) */
  idleMinutes?: number;
  ownerUploadsOnly?: boolean;
}

/* ---- Join Room ---- */

export interface JoinRoomResponse {
  status: "joined";
  code: string;
  name: string;
  expires_at: number;
  expires_in: number;
  encrypted?: boolean;
}

/* ---- Joined Rooms ---- */

export interface JoinedRoom {
  code: string;
  name: string;
  role: "owner" | "member";
  joined_at: number;
  owner: boolean;
  expires_at: number;
  expires_in: number;
  created_at: number;
  updated_at: number;
  expired: boolean;
}

export interface JoinedRoomsResponse {
  rooms: JoinedRoom[];
}

/* ---- Room Detail (GET /rooms/:code) ---- */

export interface RoomDetailMember {
  id: number;
  name: string;
  role: string;
  joined_at: number;
  me: boolean;
}

export interface RoomDetailResponse {
  code: string;
  name: string;
  owner: boolean;
  expires_at: number;
  expires_in: number;
  expired: boolean;
  /** Locked rooms accept no new members */
  locked: boolean;
  /** My role: owner | admin (co-owner) | member */
  role: string;
  /** Owner or co-owner: may extend, lock, remove people */
  can_manage: boolean;
  /** End-to-end encrypted: the key is in the invite link after # */
  encrypted: boolean;
  has_pin: boolean;
  /** Close-when-quiet window in seconds, or null */
  idle_secs: number | null;
  /** Latest possible close time (quiet rooms close earlier when nothing happens) */
  hard_expires_at: number;
  owner_uploads_only: boolean;
  created_at: number;
  updated_at: number;
  members: RoomDetailMember[];
  member_count: number;
  /** Secret Realtime channel key (members only) */
  realtime_key: string;
}

/* ---- Delete Room ---- */

export interface DeleteRoomResponse {
  status: "deleted";
  code: string;
}

/* ---- Extend Room ---- */

export interface ExtendRoomResponse {
  status: "extended";
  code: string;
  name: string;
  old_expires: number;
  expires_at: number;
  expires_in: number;
  added_minutes: number;
}

/* =========================
   API Functions
========================= */

/**
 * POST /rooms
 * Optional body: { name: string } for custom room name
 */
export function createRoom(opts: CreateRoomOptions | string = {}) {
  const o = typeof opts === "string" ? { name: opts } : opts;
  return api<ApiResponse<CreateRoomResponse>>("/rooms", {
    method: "POST",
    body: {
      name: o.name?.trim() || undefined,
      minutes: o.minutes,
      pin: o.pin || undefined,
      encrypted: o.encrypted || undefined,
      idle_minutes: o.idleMinutes,
      owner_uploads_only: o.ownerUploadsOnly || undefined,
    },
  });
}

/**
 * POST /rooms/:code/join
 */
export function joinRoom(code: string, pin?: string) {
  return api<ApiResponse<JoinRoomResponse>>(`/rooms/${code}/join`, {
    method: "POST",
    body: pin ? { pin } : undefined,
  });
}

/** Errors from join, as something the UI can branch on (api() throws the server's message). */
export const joinErrorKind = (err: unknown) => {
  const m = (err as Error)?.message ?? "";
  if (/needs a PIN/i.test(m)) return "pin-required" as const;
  if (/room is now locked/i.test(m)) return "pin-locked" as const;
  if (/wrong PIN/i.test(m)) return "pin-wrong" as const;
  if (/removed/i.test(m)) return "removed" as const;
  if (/locked/i.test(m)) return "locked" as const;
  if (/expired/i.test(m)) return "expired" as const;
  if (/not found/i.test(m)) return "not-found" as const;
  return "other" as const;
};

/** POST /rooms/:code/settings (owner): set/remove PIN, owner-only uploads */
export function updateRoomSettings(code: string, settings: { pin?: string | null; owner_uploads_only?: boolean }) {
  return api<ApiResponse<{ status: string }>>(`/rooms/${code}/settings`, { method: "POST", body: settings });
}

/** POST /rooms/:code/members/:id (owner): make co-owner or plain member */
export function setMemberRole(code: string, memberId: number, role: "admin" | "member") {
  return api<ApiResponse<{ id: number; role: string }>>(`/rooms/${code}/members/${memberId}`, { method: "POST", body: { role } });
}

/** DELETE /rooms/:code/members/:id (owner / co-owner): remove; they can't rejoin */
export function removeMember(code: string, memberId: number) {
  return api<ApiResponse<{ status: string }>>(`/rooms/${code}/members/${memberId}`, { method: "DELETE" });
}

/** POST /rooms/:code/seen: newest message time I've seen (burn-after-reading) */
export function postSeen(code: string, at: number) {
  return api<ApiResponse<{ burned: number }>>(`/rooms/${code}/seen`, { method: "POST", body: { at } });
}

/**
 * GET /rooms/joined
 */
export function getJoinedRooms(includeExpired = false) {
  const query = includeExpired ? "?include_expired=true" : "";
  return api<ApiResponse<JoinedRoomsResponse>>(`/rooms/joined${query}`);
}

/**
 * GET /rooms/:code - room detail (includes expires_at, expires_in for timer)
 */
export function getRoomDetail(roomCode: string) {
  return api<ApiResponse<RoomDetailResponse>>(`/rooms/${roomCode}`);
}

/**
 * DELETE /rooms/:code
 */
export function deleteRoom(code: string) {
  return api<ApiResponse<DeleteRoomResponse>>(`/rooms/${code}`, {
    method: "DELETE",
  });
}

/**
 * POST /rooms/:code/extend
 */
export function extendRoom(code: string, minutes: number) {
  return api<ApiResponse<ExtendRoomResponse>>(`/rooms/${code}/extend`, {
    method: "POST",
    body: { minutes },
  });
}

/**
 * POST /rooms/:code/lock (owner)
 */
export function lockRoom(code: string, locked: boolean) {
  return api<ApiResponse<{ code: string; locked: boolean }>>(`/rooms/${code}/lock`, {
    method: "POST",
    body: { locked },
  });
}

export interface RoomExport {
  name: string;
  code: string;
  messages: { content: string; created_at: number; sender_name: string }[];
  /** Signed storage URLs, valid 5 minutes. One-time files are excluded. */
  files: { filename: string; url: string }[];
}

/** GET /rooms/:code/export — every message plus file links, for "Save everything" */
export function exportRoom(code: string) {
  return api<ApiResponse<RoomExport>>(`/rooms/${code}/export`);
}

/** POST /rooms/:code/summary — AI recap of others' messages since `since` */
export function summarizeRoom(code: string, since: number) {
  return api<ApiResponse<{ summary: string; count: number }>>(`/rooms/${code}/summary`, {
    method: "POST",
    body: { since },
  });
}

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  siteName: string;
}

/** GET /rooms/:code/link-preview?url= */
export function getLinkPreview(code: string, url: string) {
  return api<ApiResponse<LinkPreview>>(`/rooms/${code}/link-preview?url=${encodeURIComponent(url)}`);
}

/* ---- Shared notes (encrypted in encrypted rooms) ---- */

export interface RoomNotes {
  notes: string;
  version: number;
}

export async function getNotes(code: string): Promise<RoomNotes> {
  const res = await api<ApiResponse<RoomNotes>>(`/rooms/${code}/notes`);
  if (res.ok === false) throw new Error(res.error.message);
  const key = await roomKey(code);
  return { ...res.data, notes: res.data.notes ? await decryptText(key, res.data.notes) : "" };
}

/** Saves if nobody else saved since `version`; otherwise returns their copy as { conflict }. */
export async function putNotes(code: string, notes: string, version: number): Promise<{ version: number } | { conflict: RoomNotes }> {
  const key = await roomKey(code);
  const res = await fetch(`/api/rooms/${code}/notes`, {
    method: "PUT",
    headers: { "X-Client-UUID": ensureClientUUID(), "Content-Type": "application/json" },
    body: JSON.stringify({ notes: key && notes ? await encryptText(key, notes) : notes, version }),
  });
  const json = await res.json().catch(() => null);
  if (res.status === 409 && json?.data) {
    return { conflict: { version: json.data.version, notes: json.data.notes ? await decryptText(key, json.data.notes) : "" } };
  }
  if (!res.ok || !json?.ok) throw new Error(json?.error?.message || "Couldn't save the notes");
  return { version: json.data.version };
}
