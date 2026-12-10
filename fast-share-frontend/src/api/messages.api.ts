// src/api/messages.api.ts
import { api } from "./http";
import { ApiResponse } from "./rooms.api";
import { roomKey, encryptText, decryptText } from "@/lib/e2ee";

/* =========================
   Models
========================= */

export interface Message {
  id: number;
  sender_client_id: number;
  sender_name?: string; // display name from backend (for all members)
  content: string;
  created_at: number; // unix seconds
  /** Self-destructing message: gone after this time (unix seconds) */
  expires_at?: number | null;
  /** Id of the message this one replies to */
  reply_to?: number | null;
  /** Burn after reading: deleted once every other member has seen it */
  burn?: boolean;
  reactions?: { emoji: string; count: number; mine: boolean }[];
  mine?: boolean;
}

/* ---- Send Message ---- */

export interface SendMessageResponse {
  id: number;
  content: string;
  created_at: number;
  expires_at: number | null;
  reply_to?: number | null;
  burn?: boolean;
}

/* ---- Get Messages ---- */

export interface GetMessagesResponse {
  messages: Message[];
}

/* ---- Update Message ---- */

export interface UpdateMessageResponse {
  id: number;
  status: "updated";
}

/* ---- Delete Message ---- */

export interface DeleteMessageResponse {
  status: "deleted";
  by?: "admin";
}

/* =========================
   API Functions
========================= */

/**
 * POST /rooms/:code/messages[?ttl=seconds]
 * Body: plain text. ttl makes it self-destruct.
 */
export async function sendMessage(
  roomCode: string,
  content: string,
  opts: { ttl?: number; replyTo?: number; burn?: boolean } = {}
) {
  const q = new URLSearchParams();
  if (opts.ttl) q.set("ttl", String(opts.ttl));
  if (opts.replyTo) q.set("reply_to", String(opts.replyTo));
  if (opts.burn) q.set("burn", "1");
  const key = await roomKey(roomCode);
  const res = await api<ApiResponse<SendMessageResponse>>(`/rooms/${roomCode}/messages${q.size ? `?${q}` : ""}`, {
    method: "POST",
    body: key ? await encryptText(key, content) : content,
    headers: { "Content-Type": "text/plain" },
  });
  if (res.ok) res.data.content = content;
  return res;
}

/**
 * GET /rooms/:code/messages
 */
export async function getRoomMessages(
  roomCode: string,
  options?: { after?: number; limit?: number }
) {
  const params = new URLSearchParams();

  if (options?.after) params.set("after", String(options.after));
  if (options?.limit) params.set("limit", String(options.limit));

  const query = params.toString();
  const url = query
    ? `/rooms/${roomCode}/messages?${query}`
    : `/rooms/${roomCode}/messages`;

  const res = await api<ApiResponse<GetMessagesResponse>>(url);
  if (res.ok) {
    const key = await roomKey(roomCode);
    for (const m of res.data.messages) m.content = await decryptText(key, m.content);
  }
  return res;
}

/**
 * PUT /messages/:id
 * Body: plain text
 */
export async function updateMessage(roomCode: string, messageId: number, content: string) {
  const key = await roomKey(roomCode);
  return api<ApiResponse<UpdateMessageResponse>>(
    `/messages/${messageId}`,
    {
      method: "PUT",
      body: key ? await encryptText(key, content) : content,
      headers: {
        "Content-Type": "text/plain",
      },
    }
  );
}

/**
 * DELETE /messages/:id
 */
export function deleteMessage(messageId: number) {
  return api<ApiResponse<DeleteMessageResponse>>(
    `/messages/${messageId}`,
    {
      method: "DELETE",
    }
  );
}

/** POST /messages/:id/reactions — toggle one of REACTIONS */
export function toggleReaction(messageId: number, emoji: string) {
  return api<ApiResponse<{ emoji: string; on: boolean }>>(`/messages/${messageId}/reactions`, { method: "POST", body: { emoji } });
}
