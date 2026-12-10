import { strToU8, zipSync } from "fflate";
import { exportRoom } from "@/api/rooms.api";
import { htmlToPlainText, isHtml } from "@/lib/sanitize";
import { roomKey, decryptText, decryptBytes } from "@/lib/e2ee";

/**
 * "Save everything": chat.txt + every file in one zip, built in the browser.
 * ponytail: holds all files in memory at once; fine for a room's worth (50 MB per file cap),
 * switch to a streaming zip if rooms start carrying gigabytes.
 */
export async function saveRoomZip(code: string) {
  const res = await exportRoom(code);
  if (res.ok === false) throw new Error(res.error.message);
  const { name, messages, files } = res.data;
  // Encrypted rooms: everything arrives as ciphertext and is decrypted here
  const key = await roomKey(code);
  for (const m of messages) m.content = await decryptText(key, m.content);
  for (const f of files) f.filename = await decryptText(key, f.filename);

  const chat = [
    `${name} (${code}), saved ${new Date().toLocaleString()}`,
    "",
    ...messages.map((m) => {
      const text = isHtml(m.content) ? htmlToPlainText(m.content) : m.content;
      return `[${new Date(m.created_at * 1000).toLocaleString()}] ${m.sender_name}: ${text}`;
    }),
  ].join("\n");

  const entries: Record<string, Uint8Array> = { "chat.txt": strToU8(chat) };
  const failed: string[] = [];
  for (const f of files) {
    try {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error(String(r.status));
      const bytes = new Uint8Array(await r.arrayBuffer());
      entries[uniqueName(`files/${f.filename.replace(/[\\/]/g, "_")}`, entries)] = key ? await decryptBytes(key, bytes) : bytes;
    } catch {
      failed.push(f.filename);
    }
  }

  const zip = zipSync(entries, { level: 0 }); // most files are already compressed
  const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `${name.replace(/[^\w -]+/g, "").trim() || "room"}-${code}.zip`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { messages: messages.length, files: files.length - failed.length, failed };
}

/** "files/a.png" -> "files/a (2).png" when taken */
function uniqueName(path: string, taken: Record<string, unknown>) {
  if (!(path in taken)) return path;
  const dot = path.lastIndexOf(".");
  const [base, ext] = dot > path.lastIndexOf("/") ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  for (let i = 2; ; i++) if (!(`${base} (${i})${ext}` in taken)) return `${base} (${i})${ext}`;
}
