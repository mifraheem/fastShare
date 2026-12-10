import { handle, ok, readJson, requireClient, requireMembership, canManage, positiveInt, HttpError } from "@/server/api";
import { sql } from "@/server/db";
import { notifyRoom } from "@/server/realtime";

type Params = { code: string; memberId: string };

/** POST /api/rooms/:code/members/:memberId — owner only. Body { role: "admin" | "member" } (co-owner or not). */
export const POST = handle<Params>(async (req, { code, memberId }) => {
  const client = await requireClient(req);
  const body = await readJson(req);
  const room = await requireMembership(code.trim(), client.id);
  if (room.owner_client_id !== client.id) throw new HttpError(403, "FORBIDDEN", "only the owner can change roles");
  if (body.role !== "admin" && body.role !== "member") throw new HttpError(400, "BAD_REQUEST", "role must be admin or member");
  const target = positiveInt(memberId);
  if (target === room.owner_client_id) throw new HttpError(400, "BAD_REQUEST", "the owner's role can't change");

  const updated = await sql`
    update room_members set role = ${body.role} where room_id = ${room.id} and client_id = ${target} returning client_id`;
  if (!updated.length) throw new HttpError(404, "NOT_FOUND", "member not found");
  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "members" } });
  return ok(200, { id: target, role: body.role });
});

/**
 * DELETE /api/rooms/:code/members/:memberId — owner or co-owner removes someone; they can't rejoin.
 * Co-owners can only remove plain members. (In an encrypted room they keep the key they already had.)
 */
export const DELETE = handle<Params>(async (req, { code, memberId }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);
  if (!canManage(room, client.id)) throw new HttpError(403, "FORBIDDEN", "only the owner or a co-owner can remove people");
  const target = positiveInt(memberId);
  if (target === client.id) throw new HttpError(400, "BAD_REQUEST", "you can't remove yourself");
  if (target === room.owner_client_id) throw new HttpError(403, "FORBIDDEN", "the owner can't be removed");

  const [m] = await sql`select role from room_members where room_id = ${room.id} and client_id = ${target}`;
  if (!m) throw new HttpError(404, "NOT_FOUND", "member not found");
  if (m.role === "admin" && room.owner_client_id !== client.id) {
    throw new HttpError(403, "FORBIDDEN", "only the owner can remove a co-owner");
  }

  await sql.begin(async (tx) => {
    await tx`delete from room_members where room_id = ${room.id} and client_id = ${target}`;
    await tx`insert into room_bans (room_id, client_id) values (${room.id}, ${target}) on conflict do nothing`;
  });
  await notifyRoom(room.realtime_key, { event: "room", payload: { op: "members", removed: target } });
  return ok(200, { status: "removed", id: target });
});
