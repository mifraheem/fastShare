import { handle, ok, readJson, requireClient, requireMembership, HttpError, PIN_RE, hashPin } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

/**
 * POST /api/rooms/:code/settings — owner only.
 * Body (each optional): { pin: "1234" | null } sets or removes the PIN, { owner_uploads_only: boolean }.
 */
export const POST = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const room = await requireMembership(code.trim(), client.id);
  if (room.owner_client_id !== client.id) throw new HttpError(403, "FORBIDDEN", "only the owner can change room settings");

  if ("pin" in body) {
    if (body.pin !== null && !(typeof body.pin === "string" && PIN_RE.test(body.pin))) {
      throw new HttpError(400, "BAD_REQUEST", "pin must be 4-8 digits, or null to remove it");
    }
    const pinHash = body.pin === null ? null : hashPin(body.pin as string);
    await sql`update rooms set pin_hash = ${pinHash}, pin_failures = 0 where id = ${room.id}`;
  }
  if ("owner_uploads_only" in body) {
    if (typeof body.owner_uploads_only !== "boolean") throw new HttpError(400, "BAD_REQUEST", "owner_uploads_only must be true or false");
    await sql`update rooms set owner_uploads_only = ${body.owner_uploads_only} where id = ${room.id}`;
  }

  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "settings" } });
  return ok(200, { status: "updated" });
});
