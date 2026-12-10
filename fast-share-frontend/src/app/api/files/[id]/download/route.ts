import { NextResponse } from "next/server";
import { handle, ok, requireClient, positiveInt, now, HttpError } from "@/server/api";
import { sql } from "@/server/db";
import { signedDownloadUrl } from "@/server/storage";
import { notifyRoom } from "@/server/realtime";

/**
 * GET /api/files/:id/download[?download=1] — members only.
 * Identity comes from the header or the X-Client-UUID cookie, so plain links work.
 * Redirects to a 5-minute signed storage URL; download=1 saves it under its name, otherwise the browser may show it inline.
 * One-time files: the first download by anyone but the uploader consumes it (410 afterwards).
 * thumb=1: an inline image for the chat. Never counted as a download and refused for one-time
 * files, so a thumbnail can't use up "opens once".
 */
export const GET = handle<{ id: string }>(async (req, { id }) => {
  const client = await requireClient(req, true);
  const fileId = positiveInt(id);

  const [file] = await sql`
    select f.filename, f.storage_key, f.once, f.uploader_client_id, f.consumed_at, r.expires_at, r.realtime_key
    from files f
    join rooms r on r.id = f.room_id
    join room_members rm on rm.room_id = r.id and rm.client_id = ${client.id}
    where f.id = ${fileId}`;
  if (!file) throw new HttpError(404, "NOT_FOUND", "file not found or no access");
  if (file.expires_at <= now()) throw new HttpError(410, "ROOM_EXPIRED", "room expired");
  if (file.consumed_at) throw new HttpError(410, "FILE_CONSUMED", "this one-time file was already downloaded");

  if (req.nextUrl.searchParams.get("thumb") === "1") {
    if (file.once) throw new HttpError(403, "FORBIDDEN", "no thumbnails for one-time files");
    const res = NextResponse.redirect(await signedDownloadUrl(file.storage_key), 302);
    // The signed URL lives 5 min: let the browser reuse this redirect a little, not re-ask on every scroll
    res.headers.set("Cache-Control", "private, max-age=240");
    return res;
  }

  if (file.once && file.uploader_client_id !== client.id) {
    // Atomic: of two simultaneous downloads only one gets the file
    const [won] = await sql`
      update files set consumed_at = ${now()}, downloaded = downloaded + 1
      where id = ${fileId} and consumed_at is null returning id`;
    if (!won) throw new HttpError(410, "FILE_CONSUMED", "this one-time file was already downloaded");
    await notifyRoom(file.realtime_key, { event: "files", payload: {} });
  } else {
    await sql`update files set downloaded = downloaded + 1 where id = ${fileId}`;
  }

  const attachment = req.nextUrl.searchParams.get("download") === "1";
  // json=1: hand back the URL instead of redirecting (encrypted rooms fetch + decrypt in the browser).
  // Same checks and one-time consumption as above, so it is not a way around "opens once".
  if (req.nextUrl.searchParams.get("json") === "1") return ok(200, { url: await signedDownloadUrl(file.storage_key) });
  const url = await signedDownloadUrl(file.storage_key, attachment ? file.filename : undefined);
  return NextResponse.redirect(url, 302);
});
