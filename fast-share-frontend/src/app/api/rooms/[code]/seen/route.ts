import { handle, ok, readJson, requireClient, requireMembership, now } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

/**
 * POST /api/rooms/:code/seen — body { at }: newest message time I've seen.
 * Then deletes burn-after-reading messages every other member has now seen.
 */
export const POST = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const room = await requireMembership(code.trim(), client.id);
  const at = Math.min(Number(body.at) || 0, now());

  await sql`
    update room_members set seen_at = greatest(seen_at, ${at})
    where room_id = ${room.id} and client_id = ${client.id}`;

  const burned = await sql`
    delete from messages m
    where m.room_id = ${room.id} and m.burn
      and exists (select 1 from room_members o where o.room_id = m.room_id and o.client_id <> m.sender_client_id)
      and not exists (
        select 1 from room_members o
        where o.room_id = m.room_id and o.client_id <> m.sender_client_id and o.seen_at < m.created_at)
    returning m.id`;
  for (const b of burned) {
    await notifyRoom(room.realtime_key, { event: "messages", payload: { op: "delete", id: b.id } });
  }
  return ok(200, { burned: burned.length });
});
