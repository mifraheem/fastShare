import {
  handle, ok, requireClient, requireMembership, now, HttpError, MAX_MESSAGE_LENGTH, bumpActivity,
} from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

type Params = { code: string };

/**
 * GET /api/rooms/:code/messages?after=&limit=  (oldest first in the response)
 * - without `after`: the latest `limit` messages (initial load)
 * - with `after`: messages newer than that id (catch-up after a realtime signal)
 */
export const GET = handle<Params>(async (req, { code }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);

  const params = req.nextUrl.searchParams;
  const after = Math.max(0, parseInt(params.get("after") ?? "", 10) || 0);
  let limit = parseInt(params.get("limit") ?? "", 10) || 50;
  if (limit <= 0 || limit > 100) limit = 50;

  const rows = after
    ? await sql`
        select m.id, m.sender_client_id, m.content, m.created_at, m.expires_at, m.reply_to, m.burn, c.name as sender_name
        from messages m
        left join clients c on c.id = m.sender_client_id
        where m.room_id = ${room.id} and m.id > ${after} and (m.expires_at is null or m.expires_at > ${now()})
        order by m.id asc
        limit ${limit}`
    : await sql`
        select * from (
          select m.id, m.sender_client_id, m.content, m.created_at, m.expires_at, m.reply_to, m.burn, c.name as sender_name
          from messages m
          left join clients c on c.id = m.sender_client_id
          where m.room_id = ${room.id} and (m.expires_at is null or m.expires_at > ${now()})
          order by m.id desc
          limit ${limit}
        ) latest order by id asc`;

  // Reactions per message: [{ emoji, count, mine }]
  const ids = rows.map((m) => m.id as number);
  const reactionRows = ids.length
    ? await sql`
        select message_id, emoji, count(*)::int as count, bool_or(client_id = ${client.id}) as mine
        from message_reactions where message_id = any(${ids})
        group by message_id, emoji order by min(created_at)`
    : [];
  const reactions = new Map<number, { emoji: string; count: number; mine: boolean }[]>();
  for (const r of reactionRows) {
    const list = reactions.get(r.message_id) ?? [];
    list.push({ emoji: r.emoji, count: r.count, mine: r.mine });
    reactions.set(r.message_id, list);
  }

  const messages = rows.map((m) => ({
    id: m.id,
    sender_client_id: m.sender_client_id,
    sender_name: m.sender_name || "Member",
    content: m.content,
    created_at: m.created_at,
    expires_at: m.expires_at ?? null,
    reply_to: m.reply_to ?? null,
    burn: m.burn,
    reactions: reactions.get(m.id) ?? [],
    mine: m.sender_client_id === client.id,
  }));
  return ok(200, { messages });
});

/**
 * POST /api/rooms/:code/messages[?ttl=seconds&reply_to=id&burn=1]
 * reply_to must be a message in the same room. burn: deleted once every other member has seen it. — body is the message as plain text (HTML from the composer).
 * ttl (60-3600) makes it self-destruct: hidden from GET once expired, deleted by the daily cron.
 */
export const POST = handle<Params>(async (req, { code }) => {
  const client = await requireClient(req);
  const content = (await req.text()).trim();
  if (!content) throw new HttpError(400, "BAD_REQUEST", "empty message body");
  if (content.length > MAX_MESSAGE_LENGTH) throw new HttpError(413, "TOO_LARGE", "message too long");

  const ttlParam = req.nextUrl.searchParams.get("ttl");
  const ttl = ttlParam == null ? null : parseInt(ttlParam, 10);
  if (ttl != null && !(ttl >= 60 && ttl <= 3600)) throw new HttpError(400, "BAD_REQUEST", "ttl must be 60-3600 seconds");

  const replyParam = req.nextUrl.searchParams.get("reply_to");
  const replyTo = replyParam == null ? null : parseInt(replyParam, 10);
  if (replyTo != null && !(replyTo > 0)) throw new HttpError(400, "BAD_REQUEST", "invalid reply_to");
  const burn = req.nextUrl.searchParams.get("burn") === "1";

  const room = await requireMembership(code.trim(), client.id);
  if (replyTo != null) {
    const [parent] = await sql`select 1 from messages where id = ${replyTo} and room_id = ${room.id}`;
    if (!parent) throw new HttpError(400, "BAD_REQUEST", "reply_to is not a message in this room");
  }
  const n = now();
  const expiresAt = ttl == null ? null : n + ttl;
  const [msg] = await sql`
    insert into messages (room_id, sender_client_id, content, created_at, expires_at, reply_to, burn)
    values (${room.id}, ${client.id}, ${content}, ${n}, ${expiresAt}, ${replyTo}, ${burn})
    returning id`;
  await bumpActivity(room.id);

  await notifyRoom(room.realtime_key, { event: "messages", payload: { op: "insert", id: msg.id, by: client.id } });
  return ok(201, { id: msg.id, content, created_at: n, expires_at: expiresAt, reply_to: replyTo, burn });
});
