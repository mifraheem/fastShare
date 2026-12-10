import {
  handle, ok, readJson, requireClient, requireMembership, canManage, bumpActivity, now, HttpError, isUniqueViolation, safeFilename,
} from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";
import { getUploaded } from "@/server/storage";

type Params = { code: string };

/** GET /api/rooms/:code/files — newest first. url opens the file via the download route. */
export const GET = handle<Params>(async (req, { code }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);

  const rows = await sql`
    select f.id, f.filename, f.size, f.downloaded, f.created_at, f.once, f.uploader_client_id, c.name as uploader_name
    from files f left join clients c on c.id = f.uploader_client_id
    where f.room_id = ${room.id} and f.consumed_at is null
    order by f.id desc`;

  const files = rows.map((f) => ({
    id: f.id,
    filename: f.filename,
    size: f.size,
    downloaded: f.downloaded,
    created_at: f.created_at,
    once: f.once,
    mine: f.uploader_client_id === client.id,
    // Lets the chat place files in the conversation and group them with the sender's messages
    uploader_id: f.uploader_client_id,
    uploader_name: f.uploader_name || "Member",
    url: `/api/files/${f.id}/download`,
  }));
  return ok(200, { files });
});

/**
 * POST /api/rooms/:code/files — step 2 of an upload (see upload-url).
 * Body: { key, filename, once? }. Confirms the file exists in storage and records it.
 */
export const POST = handle<Params>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const room = await requireMembership(code.trim(), client.id);
  if (room.owner_uploads_only && !canManage(room, client.id)) {
    throw new HttpError(403, "OWNERS_ONLY", "only the room's owners can upload here");
  }

  // Key must be one we issued for this room: rooms/<code>/<uuid>
  const key = String(body.key ?? "");
  const parts = key.split("/");
  if (
    parts.length !== 3 || parts[0] !== "rooms" || parts[1] !== room.code ||
    !/^[0-9a-f-]{36}$/.test(parts[2])
  ) {
    throw new HttpError(400, "BAD_REQUEST", "invalid upload key");
  }

  const object = await getUploaded(key);
  if (!object) throw new HttpError(400, "BAD_REQUEST", "file was not uploaded");

  const filename = safeFilename(body.filename);
  const n = now();
  try {
    const [file] = await sql`
      insert into files (room_id, uploader_client_id, filename, storage_key, size, created_at, once)
      values (${room.id}, ${client.id}, ${filename}, ${key}, ${object.size}, ${n}, ${body.once === true})
      returning id`;
    await bumpActivity(room.id);
    await notifyRoom(room.realtime_key, { event: "files", payload: {} });
    return ok(201, { id: file.id, filename, size: object.size, uploaded_at: n });
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, "CONFLICT", "file already recorded");
    throw err;
  }
});
