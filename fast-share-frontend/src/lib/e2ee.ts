/**
 * End-to-end encryption for "encrypted" rooms.
 *
 * - One random AES-256-GCM key per room, created in the browser.
 * - It travels only in the invite link's fragment (#k=…), which browsers never send to a server,
 *   and is kept in this browser's localStorage so "Your rooms" can reopen the room.
 * - Messages, notes, file bytes and file names are encrypted before they leave the browser;
 *   the server and Supabase only ever see "e1.<base64url(iv | ciphertext)>".
 * Anyone with the full invite link can read the room. Removing someone can't take the key back.
 */

const PREFIX = "e1.";
const storeKey = (code: string) => `fastshare:key:${code}`;

/** crypto.subtle only exists on https and localhost (not http://192.168.x.x). */
export const e2eeSupported = () => typeof crypto !== "undefined" && !!crypto.subtle && (typeof window === "undefined" || window.isSecureContext);

export const b64url = {
  encode(bytes: Uint8Array): string {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string): Uint8Array {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

export function newRoomKey(): string {
  return b64url.encode(crypto.getRandomValues(new Uint8Array(32)));
}

/** "#k=…" from a URL or pasted link, if present and well-formed. */
export function keyFromLink(text: string): string | null {
  const m = text.match(/#(?:.*&)?k=([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/);
  return m ? m[1] : null;
}

export function saveRoomKey(code: string, key: string) {
  localStorage.setItem(storeKey(code), key);
  cache.delete(code);
}

export function roomKeyText(code: string): string | null {
  return typeof localStorage === "undefined" ? null : localStorage.getItem(storeKey(code));
}

const cache = new Map<string, Promise<CryptoKey | null>>();

/** The room's CryptoKey, or null when this browser has no key for it (plain room, or link without #k). */
export function roomKey(code: string): Promise<CryptoKey | null> {
  if (!cache.has(code)) {
    const raw = roomKeyText(code);
    cache.set(
      code,
      raw && e2eeSupported()
        ? crypto.subtle.importKey("raw", b64url.decode(raw) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]).catch(() => null)
        : Promise.resolve(null)
    );
  }
  return cache.get(code)!;
}

export async function encryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

export async function decryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.subarray(0, 12) as BufferSource }, key, data.subarray(12) as BufferSource)
  );
}

export const isCipherText = (s: string) => s.startsWith(PREFIX);

export async function encryptText(key: CryptoKey, text: string): Promise<string> {
  return PREFIX + b64url.encode(await encryptBytes(key, new TextEncoder().encode(text)));
}

/** Plain text passes through (messages sent before a key existed); undecryptable text becomes a notice. */
export async function decryptText(key: CryptoKey | null, text: string): Promise<string> {
  if (!isCipherText(text)) return text;
  if (!key) return "🔒 Encrypted message (open the room with its full invite link to read it)";
  try {
    return new TextDecoder().decode(await decryptBytes(key, b64url.decode(text.slice(PREFIX.length))));
  } catch {
    return "🔒 Couldn't decrypt this message";
  }
}

/**
 * File names are encrypted too. The server keeps at most 200 characters, so long names are
 * shortened (keeping the extension) before encryption to stay well under that.
 */
export function shortenName(name: string, maxBytes = 100): string {
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  if (bytes(name) <= maxBytes) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
  let base = [...name.slice(0, name.length - ext.length)];
  while (base.length && bytes(base.join("") + "…" + ext) > maxBytes) base = base.slice(0, -1);
  return base.join("") + "…" + ext;
}

/** AES-GCM adds a 12-byte IV and a 16-byte tag to every encrypted file. */
export const E2EE_OVERHEAD = 28;
