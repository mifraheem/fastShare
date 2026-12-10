import { handle, ok, requireClient, requireMembership, now } from "@/server/api";
import { sql } from "@/server/db";
import { signedDownloadUrl } from "@/server/storage";

/**
 * GET /api/rooms/:code/export — members only. Everything needed to save a room before it closes:
 * all live messages (oldest first) and 5-minute signed URLs for its files.
 * One-time files are left out: fetching them here would bypass "opens once".
 */
export const GET = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);
  const n = now();

  // ponytail: one query, capped; rooms live under a few hours so this stays small
  const messages = await sql`
    select m.content, m.created_at, coalesce(nullif(c.name, ''), 'Member') as sender_name
    from messages m left join clients c on c.id = m.sender_client_id
    where m.room_id = ${room.id} and not m.burn and (m.expires_at is null or m.expires_at > ${n})
    order by m.id asc limit 5000`;

  const rows = await sql`
    select filename, storage_key from files
    where room_id = ${room.id} and consumed_at is null and not once
    order by id asc`;
  const files = await Promise.all(
    rows.map(async (f) => ({ filename: f.filename as string, url: await signedDownloadUrl(f.storage_key) }))
  );

  return ok(200, { name: room.name, code: room.code, messages, files });
});
