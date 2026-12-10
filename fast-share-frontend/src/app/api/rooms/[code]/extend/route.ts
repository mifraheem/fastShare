import {
  handle, ok, readJson, requireClient, requireMembership, canManage, now, HttpError, MIN_EXTEND_MINUTES, MAX_EXTEND_MINUTES,
} from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

/** POST /api/rooms/:code/extend — owner or co-owner. Body { minutes } or ?minutes= */
export const POST = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const minutes =
    parseInt(req.nextUrl.searchParams.get("minutes") ?? String(body.minutes ?? ""), 10) || 0;
  if (minutes < MIN_EXTEND_MINUTES || minutes > MAX_EXTEND_MINUTES) {
    throw new HttpError(
      400, "BAD_REQUEST", `minutes must be between ${MIN_EXTEND_MINUTES} and ${MAX_EXTEND_MINUTES}`
    );
  }

  const room = await requireMembership(code.trim(), client.id, false);
  if (!canManage(room, client.id)) throw new HttpError(403, "FORBIDDEN", "only the owner or a co-owner can extend the room");
  const n = now();
  if (room.expires_at <= n) {
    throw new HttpError(410, "ROOM_EXPIRED", "room already expired; cannot extend");
  }

  // Quiet-close rooms: raise the hard limit; the close time follows (now + idle, capped by it)
  const [updated] = await sql`
    update rooms set
      hard_expires_at = coalesce(hard_expires_at, expires_at) + ${minutes * 60},
      expires_at = case when idle_secs is null then expires_at + ${minutes * 60}
                        else least(coalesce(hard_expires_at, expires_at) + ${minutes * 60}, greatest(expires_at, ${n} + idle_secs)) end,
      updated_at = ${n}
    where id = ${room.id}
    returning expires_at`;
  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "extend" } });

  return ok(200, {
    status: "extended",
    code: room.code,
    name: room.name,
    old_expires: room.expires_at,
    expires_at: updated.expires_at,
    expires_in: updated.expires_at - n,
    added_minutes: minutes,
  });
});
