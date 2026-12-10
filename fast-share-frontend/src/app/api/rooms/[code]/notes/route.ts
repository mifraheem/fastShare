import { handle, ok, readJson, requireClient, requireMembership, HttpError } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

// Encrypted notes are ~4/3 larger than the 20k characters the editor allows
const MAX_NOTES = 30_000;

/** GET /api/rooms/:code/notes — the room's shared notes. */
export const GET = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);
  const [r] = await sql`select notes, notes_version from rooms where id = ${room.id}`;
  return ok(200, { notes: r.notes, version: r.notes_version });
});

/**
 * PUT /api/rooms/:code/notes — body { notes, version }. version must be the one you started from;
 * if someone saved in between, 409 with the current notes (no silent overwrite).
 */
export const PUT = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const room = await requireMembership(code.trim(), client.id);
  if (typeof body.notes !== "string" || body.notes.length > MAX_NOTES) {
    throw new HttpError(400, "BAD_REQUEST", `notes must be text up to ${MAX_NOTES} characters`);
  }
  const version = Number(body.version);

  const [saved] = await sql`
    update rooms set notes = ${body.notes}, notes_version = notes_version + 1
    where id = ${room.id} and notes_version = ${version}
    returning notes_version`;
  if (!saved) {
    const [cur] = await sql`select notes, notes_version from rooms where id = ${room.id}`;
    return Response.json(
      { ok: false, error: { code: "CONFLICT", message: "someone else changed the notes" }, data: { notes: cur.notes, version: cur.notes_version } },
      { status: 409 }
    );
  }
  await notifyRoom(room.realtime_key, { event: "notes", payload: { version: saved.notes_version } });
  return ok(200, { version: saved.notes_version });
});
