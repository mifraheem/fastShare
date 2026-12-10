import { handle, ok, readJson, requireClient, now, HttpError, verifyPin, bumpActivity, MAX_PIN_FAILURES } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

/**
 * POST /api/rooms/:code/join  — body { pin } for PIN rooms.
 * Existing members get straight back in. Removed members can't rejoin.
 * Wrong PINs are counted per room; after MAX_PIN_FAILURES the room locks itself.
 */
export const POST = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const [room] = await sql`
    select id, code, name, expires_at, realtime_key, locked, pin_hash, encrypted from rooms where code = ${code.trim()}`;
  if (!room) throw new HttpError(404, "NOT_FOUND", "room not found");

  const n = now();
  if (room.expires_at <= n) throw new HttpError(410, "ROOM_EXPIRED", "room expired");

  const [member] = await sql`select 1 from room_members where room_id = ${room.id} and client_id = ${client.id}`;
  if (!member) {
    const [banned] = await sql`select 1 from room_bans where room_id = ${room.id} and client_id = ${client.id}`;
    if (banned) throw new HttpError(403, "REMOVED", "you were removed from this room");
    // A locked room still lets existing members back in
    if (room.locked) throw new HttpError(423, "ROOM_LOCKED", "room is locked");
    if (room.pin_hash) {
      const pin = typeof body.pin === "string" ? body.pin : "";
      if (!pin) throw new HttpError(401, "PIN_REQUIRED", "this room needs a PIN");
      if (!verifyPin(pin, room.pin_hash)) {
        const [r] = await sql`
          update rooms set pin_failures = pin_failures + 1,
                           locked = locked or pin_failures + 1 >= ${MAX_PIN_FAILURES}
          where id = ${room.id} returning locked`;
        if (r.locked) await notifyRoom(room.realtime_key, { event: "room", payload: { op: "lock" } });
        throw new HttpError(401, "PIN_WRONG", r.locked ? "wrong PIN; the room is now locked" : "wrong PIN");
      }
    }
  }

  await sql`
    insert into room_members (room_id, client_id, role, joined_at)
    values (${room.id}, ${client.id}, 'member', ${n})
    on conflict (room_id, client_id) do nothing`;
  await sql`update rooms set updated_at = ${n} where id = ${room.id}`;
  await bumpActivity(room.id);
  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "join" } });

  return ok(200, {
    status: "joined",
    code: room.code,
    name: room.name,
    expires_at: room.expires_at,
    expires_in: room.expires_at - n,
    encrypted: room.encrypted,
  });
});
