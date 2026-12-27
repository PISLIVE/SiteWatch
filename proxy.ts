import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Optimistic redirect only.
 *
 * The real access check happens in the `(app)` route group layout and in the
 * data access layer, where the session is validated server-side. This proxy
 * merely avoids rendering a private page for a visitor who clearly has no
 * session cookie.
 */
const PROTECTED_PREFIXES = ["/dashboard", "/websites", "/incidents", "/settings"];

function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) =>
    /better-auth|session/i.test(cookie.name),
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!isProtected) return NextResponse.next();

  if (hasSessionCookie(request)) return NextResponse.next();

  const signInUrl = request.nextUrl.clone();
  signInUrl.pathname = "/sign-in";
  signInUrl.search = "";
  signInUrl.searchParams.set("redirectTo", pathname);

  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/websites/:path*",
    "/incidents/:path*",
    "/settings/:path*",
  ],
};
