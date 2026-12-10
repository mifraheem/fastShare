// src/api/files.api.ts
import { api } from "./http";
import { ApiError, ApiResponse } from "./rooms.api";
import { roomKey, encryptBytes, decryptBytes, encryptText, decryptText, shortenName } from "@/lib/e2ee";

/* =========================
   Models
========================= */

export interface FileItem {
  id: number;
  filename: string;
  size: number;
  downloaded: number;
  created_at: number; // unix seconds
  /** One-time file: the first download by someone else deletes it */
  once?: boolean;
  /** I uploaded it */
  mine?: boolean;
  uploader_id?: number;
  uploader_name?: string;
  url?: string; // /api/files/:id/download (opens inline)
}

/* ---- Upload ---- */

interface UploadUrlResponse {
  upload_url: string;
  key: string;
}

export interface UploadFileResponse {
  id: number;
  filename: string;
  size: number;
  uploaded_at: number;
}

/* ---- List ---- */

export interface GetRoomFilesResponse {
  files: FileItem[];
}

/* ---- Delete ---- */

export interface DeleteFileResponse {
  status: "deleted";
  id: number;
}

/* =========================
   API Functions
========================= */

/**
 * GET /rooms/:code/files
 */
export async function getRoomFiles(roomCode: string) {
  const res = await api<ApiResponse<GetRoomFilesResponse>>(`/rooms/${roomCode}/files`);
  const key = res.ok ? await roomKey(roomCode) : null;
  if (res.ok && key) {
    for (const f of res.data.files) {
      f.filename = await decryptText(key, f.filename);
      if (f.filename.startsWith("🔒")) f.filename = "Encrypted file";
    }
  }
  return res;
}

/**
 * Upload in three steps so large files skip the server (Vercel caps request bodies at 4.5 MB):
 * 1. POST /rooms/:code/files/upload-url -> signed Supabase Storage URL
 * 2. PUT the file straight to storage
 * 3. POST /rooms/:code/files { key, filename } -> records it in the room
 */
export async function uploadFile(
  roomCode: string,
  file: File,
  once = false,
  onProgress?: (fraction: number) => void
): Promise<ApiResponse<UploadFileResponse>> {
  // Encrypted rooms: the bytes and the name are encrypted here; storage only sees ciphertext
  const key = await roomKey(roomCode);
  const body: Blob = key ? new Blob([(await encryptBytes(key, new Uint8Array(await file.arrayBuffer()))) as BlobPart]) : file;
  const filename = key ? await encryptText(key, shortenName(file.name)) : file.name;

  const signed = await api<ApiResponse<UploadUrlResponse>>(
    `/rooms/${roomCode}/files/upload-url`,
    { method: "POST", body: { size: body.size } }
  );
  if (!signed.ok) return signed as ApiError;

  // A dropped connection (common on phones) retries by itself: wait to be back online, back off,
  // try again. ponytail: restarts the file from 0; true resume needs Supabase TUS uploads, which
  // need a user JWT + storage RLS rather than our one-off signed URLs. Fine under the 50 MB cap.
  for (let attempt = 1; ; attempt++) {
    try {
      await putWithProgress(signed.data.upload_url, body, key ? "application/octet-stream" : file.type || "application/octet-stream", onProgress);
      break;
    } catch (err) {
      // The earlier try finished but its reply was lost: the file is already there
      if (attempt > 1 && ((err as { status?: number }).status === 409 || /duplicate|already exists/i.test((err as Error).message))) break;
      if (!(err as { network?: boolean }).network || attempt >= 4) throw err;
      onProgress?.(0);
      if (!navigator.onLine) await new Promise((r) => window.addEventListener("online", r, { once: true }));
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1))); // 1 s, 2 s, 4 s
    }
  }

  return api<ApiResponse<UploadFileResponse>>(`/rooms/${roomCode}/files`, {
    method: "POST",
    body: { key: signed.data.key, filename, once },
  });
}

/** PUT to a signed storage URL. XHR rather than fetch: fetch can't report upload progress. */
function putWithProgress(url: string, body: Blob, type: string, onProgress?: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = "Upload to storage failed";
      try {
        message = JSON.parse(xhr.responseText)?.message || message;
      } catch {
        // not JSON
      }
      reject(Object.assign(new Error(message), { status: xhr.status })); // the server said no: retrying won't help
    };
    // Connection dropped or timed out: worth retrying
    const network = () => reject(Object.assign(new Error("Network error while uploading. Check your connection."), { network: true }));
    xhr.onerror = network;
    xhr.ontimeout = network;
    xhr.send(body);
  });
}

/**
 * Encrypted rooms: fetch the ciphertext through the same membership/one-time checks
 * (download route with json=1), decrypt it here, and hand back a Blob.
 */
export async function fetchDecryptedFile(roomCode: string, fileId: number, mimeHint?: string): Promise<Blob> {
  const key = await roomKey(roomCode);
  if (!key) throw new Error("This browser doesn't have the room's key. Open the room with its full invite link.");
  const res = await api<ApiResponse<{ url: string }>>(`/files/${fileId}/download?json=1`);
  if (res.ok === false) throw new Error(res.error.message);
  const r = await fetch(res.data.url);
  if (!r.ok) throw new Error("Couldn't fetch the file");
  const plain = await decryptBytes(key, new Uint8Array(await r.arrayBuffer())).catch(() => {
    throw new Error("Couldn't decrypt the file");
  });
  return new Blob([plain as BlobPart], mimeHint ? { type: mimeHint } : undefined);
}

/** Same-origin link that checks membership (via cookie) and redirects to a short-lived storage URL */
export function fileDownloadUrl(fileId: number) {
  return `/api/files/${fileId}/download?download=1`;
}

/**
 * DELETE /files/:id
 */
export function deleteFile(fileId: number) {
  return api<ApiResponse<DeleteFileResponse>>(
    `/files/${fileId}`,
    {
      method: "DELETE",
    }
  );
}
