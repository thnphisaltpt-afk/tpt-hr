import { NextResponse, type NextRequest } from "next/server";

// Cheap first gate only: no cookie → login page. Real session and permission checks happen
// server-side in requireActor()/withApi(), since middleware cannot reach the database.
export function middleware(req: NextRequest) {
  if (!req.cookies.has(process.env.SESSION_COOKIE_NAME || "hr_session")) {
    const url = new URL("/login", req.url);
    if (req.nextUrl.pathname !== "/") url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|login|kiosk|_next|favicon.ico|icon.svg).*)"],
};
