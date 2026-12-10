import {
  handle, ok, readJson, requireClient, now, isUniqueViolation, HttpError,
  generateCode, generateRoomName, ROOM_TTL_SECONDS, MAX_ROOM_NAME_LENGTH, PIN_RE, hashPin,
} from "@/server/api";
import { sql } from "@/server/db";

/**
 * POST /api/rooms — create a room. Creator joins as owner. Optional body:
 * { name, minutes (5-240, default 50), pin (4-8 digits), encrypted, idle_minutes (2-60), owner_uploads_only }
 */
export const POST = handle(async (req) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const custom = typeof body.name === "string" ? body.name.trim().slice(0, MAX_ROOM_NAME_LENGTH) : "";
  const name = custom || generateRoomName();
  const n = now();

  const minutes = body.minutes == null ? ROOM_TTL_SECONDS / 60 : Number(body.minutes);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) throw new HttpError(400, "BAD_REQUEST", "minutes must be 5-240");
  const idle = body.idle_minutes == null ? null : Number(body.idle_minutes);
  if (idle != null && (!Number.isInteger(idle) || idle < 2 || idle > 60)) throw new HttpError(400, "BAD_REQUEST", "idle_minutes must be 2-60");
  const pin = body.pin == null || body.pin === "" ? null : String(body.pin);
  if (pin != null && !PIN_RE.test(pin)) throw new HttpError(400, "BAD_REQUEST", "pin must be 4-8 digits");

  const hardExpires = n + minutes * 60;
  const idleSecs = idle == null ? null : idle * 60;
  const expiresAt = idleSecs == null ? hardExpires : Math.min(hardExpires, n + idleSecs);
  const pinHash = pin == null ? null : hashPin(pin);
  const encrypted = body.encrypted === true;
  const ownerUploadsOnly = body.owner_uploads_only === true;

  // Retry on the (rare) room code collision
  for (let attempt = 0; ; attempt++) {
    const code = generateCode();
    try {
      await sql`
        with room as (
          insert into rooms (code, name, owner_client_id, expires_at, created_at, updated_at,
                             hard_expires_at, idle_secs, pin_hash, encrypted, owner_uploads_only)
          values (${code}, ${name}, ${client.id}, ${expiresAt}, ${n}, ${n},
                  ${hardExpires}, ${idleSecs}, ${pinHash}, ${encrypted}, ${ownerUploadsOnly})
          returning id
        )
        insert into room_members (room_id, client_id, role, joined_at)
        select id, ${client.id}, 'owner', ${n} from room`;

      return ok(201, {
        code,
        name,
        owner: true,
        expires_at: expiresAt,
        expires_in: expiresAt - n,
        created_at: n,
        updated_at: n,
        owner_client_id: client.id,
        encrypted,
      });
    } catch (err) {
      if (isUniqueViolation(err) && attempt < 4) continue;
      throw err;
    }
  }
});
