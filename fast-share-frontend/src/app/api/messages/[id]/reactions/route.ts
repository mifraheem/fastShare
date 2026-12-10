import { handle, ok, readJson, requireClient, positiveInt, now, HttpError } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";
import { REACTIONS } from "@/lib/reactions";

/** POST /api/messages/:id/reactions — body { emoji }: toggles my reaction (members only). */
export const POST = handle<{ id: string }>(async (req, { id }) => {
  const client = await requireClient(req);
  const msgId = positiveInt(id);
  const body = await readJson(req);
  const emoji = String(body.emoji ?? "");
  if (!REACTIONS.includes(emoji)) throw new HttpError(400, "BAD_REQUEST", "unsupported reaction");

  const [msg] = await sql`
    select r.realtime_key, r.expires_at
    from messages m
    join rooms r on r.id = m.room_id
    join room_members rm on rm.room_id = m.room_id and rm.client_id = ${client.id}
    where m.id = ${msgId}`;
  if (!msg) throw new HttpError(404, "NOT_FOUND", "message not found or no access");
  if (msg.expires_at <= now()) throw new HttpError(410, "ROOM_EXPIRED", "room expired");

  const removed = await sql`
    delete from message_reactions where message_id = ${msgId} and client_id = ${client.id} and emoji = ${emoji} returning 1`;
  if (!removed.length) {
    await sql`
      insert into message_reactions (message_id, client_id, emoji, created_at)
      values (${msgId}, ${client.id}, ${emoji}, ${now()}) on conflict do nothing`;
  }
  await notifyRoom(msg.realtime_key, { event: "messages", payload: { op: "update", id: msgId } });
  return ok(200, { emoji, on: !removed.length });
});
