import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends visitors without a session cookie to the login page before the
 * dashboard renders. This is only a fast first check: the dashboard layout and
 * every server action still validate the session against the database.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has("cp_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/dashboard/:path*",
};
