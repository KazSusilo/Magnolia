import { NextResponse, type NextRequest } from "next/server";

/**
 * A room link with a broken %-code (e.g. /room/AB%ZZ, or an old /photobooth/AB%ZZ; a link mangled by an app or a copy-paste): Next.js
 * would answer its bare "400 Bad Request" page before ours runs. Instead, show our friendly "that code doesn't
 * look right" page (with "Enter a code"), keeping the address the person opened (#16, from #6's promise P10).
 */
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
    return NextResponse.next();
  } catch {
    // Any code that isn't a valid room code shows that page; this one can never be one.
    return NextResponse.rewrite(new URL("/room/not-a-code", request.url));
  }
}

// Only links that contain a "%" (where a broken code can be): every other room page skips this step entirely.
export const config = { matcher: ["/room/:code(.*%.*)", "/photobooth/:code(.*%.*)"] };
