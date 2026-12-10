import { handle, ok, readJson, requireClient, requireMembership, canManage, HttpError } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

/** POST /api/rooms/:code/lock — owner or co-owner. Body { locked: boolean }. Locked rooms accept no new members. */
export const POST = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  if (typeof body.locked !== "boolean") throw new HttpError(400, "BAD_REQUEST", "locked must be true or false");

  const room = await requireMembership(code.trim(), client.id);
  if (!canManage(room, client.id)) throw new HttpError(403, "FORBIDDEN", "only the owner or a co-owner can lock the room");

  // Unlocking also resets the wrong-PIN counter that may have locked it
  await sql`update rooms set locked = ${body.locked}, pin_failures = case when ${body.locked} then pin_failures else 0 end where id = ${room.id}`;
  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "lock" } });
  return ok(200, { code: room.code, locked: body.locked });
});
