import { sql } from "@/server/db";
import { now } from "@/server/api";

/**
 * What a link preview (WhatsApp, Slack, iMessage) may show about a room: its name and counts.
 * Anyone holding the link can join anyway; still, no file names and no message content.
 */
export async function roomPreview(code: string) {
  if (!/^[A-Z0-9]{6}$/i.test(code)) return null;
  const [r] = await sql`
    select r.name, r.expires_at, r.locked,
      (select count(*)::int from files f where f.room_id = r.id and f.consumed_at is null) as files,
      (select count(*)::int from room_members m where m.room_id = r.id) as people
    from rooms r where r.code = ${code.toUpperCase()}`;
  if (!r) return null;
  const left = r.expires_at - now();
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const closes = left >= 3600 ? `${Math.floor(left / 3600)} h ${Math.round((left % 3600) / 60)} min` : `${Math.max(1, Math.round(left / 60))} min`;
  return {
    name: r.name as string,
    open: left > 0,
    summary:
      left <= 0
        ? "This room has closed and everything in it was deleted."
        : [r.files ? plural(r.files, "file") : null, plural(r.people, "person").replace("persons", "people"), `closes in ${closes}`, r.locked ? "locked" : null]
            .filter(Boolean)
            .join(" · "),
  };
}
