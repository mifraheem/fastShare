import { handle, ok, requireClient, requireMembership, HttpError } from "@/server/api";
import { getLinkPreview, PreviewError } from "@/server/linkPreview";

/**
 * GET /api/rooms/:code/link-preview?url= — members only (an open fetcher would be abused).
 * Returns { url, title, description, siteName }; 422 when the page can't or mustn't be fetched.
 */
export const GET = handle<{ code: string }>(async (req, { code }) => {
  const client = await requireClient(req);
  const room = await requireMembership(code.trim(), client.id);
  if (room.encrypted) throw new HttpError(400, "ENCRYPTED_ROOM", "not available in end-to-end encrypted rooms");
  const url = req.nextUrl.searchParams.get("url") ?? "";
  try {
    const preview = await getLinkPreview(url);
    const res = ok(200, preview);
    res.headers.set("Cache-Control", "private, max-age=3600");
    return res;
  } catch (err) {
    if (!(err instanceof PreviewError)) console.warn("Link preview failed:", url, (err as Error).message);
    throw new HttpError(422, "NO_PREVIEW", "no preview available");
  }
});
