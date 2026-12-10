import { NextResponse } from "next/server";

/**
 * Safety net for a share that arrives before the service worker is running (it normally answers
 * this POST in the browser, see public/sw.js). The files can't be kept here: back to the home page.
 */
export function POST(req: Request) {
  return NextResponse.redirect(new URL("/", req.url), 303);
}
