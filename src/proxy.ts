import { NextResponse, type NextRequest } from "next/server";

/**
 * Everything is for members: without a session cookie, pages send you to the log-in page (which
 * sends you back afterwards). Whether the session is still good is checked by the pages themselves.
 */
const OPEN = [/^\/login$/, /^\/setup$/, /^\/signup$/, /^\/invite\//, /^\/reset\//, /^\/forgot$/, /^\/mail\//, /^\/api\/mail\//, /^\/api\/health$/, /^\/api\/app\/login$/, /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/icons\//, /^\/media\/bg\//, /^\/media\/logo\//, /^\/offline$/, /^\/cal\//, /^\/api\/dev\//];

const KEYED = [/^\/api\/costs\/\d+\/pdf$/];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // the server's own apps (/friends-0.1.0.apk, /friends-desktop-0.1.0-linux-x86_64.AppImage, …, in the
  // data folder's apps/), for anyone: they're installed before logging in
  if (/^\/[A-Za-z0-9][\w.-]*\.apk$/.test(pathname) || /^\/[a-z0-9][a-z0-9.-]*-desktop-\d+(\.\d+)*-(linux-x86_64\.AppImage|windows-x64-setup\.exe|macos-arm64\.zip)$/.test(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = `/api/app/download${pathname}`;
    return NextResponse.rewrite(url);
  }
  if (OPEN.some((r) => r.test(pathname))) return NextResponse.next();
  if (req.cookies.has("hd_session")) return NextResponse.next();
  // links with a key of their own (lib/auth.ts linkKey), for the apps, which open them in the system's browser: the route checks it
  if (KEYED.some((r) => r.test(pathname)) && req.nextUrl.searchParams.has("key")) return NextResponse.next();
  if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) return new NextResponse("Log in first", { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|robots.txt).*)"],
};
