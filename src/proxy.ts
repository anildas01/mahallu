import { getSessionCookie } from "better-auth/cookies";
import {
  NextResponse,
  type NextRequest,
  type ProxyConfig,
} from "next/server";
import { sanitizeRedirectPath } from "@/lib/redirect";

export { sanitizeRedirectPath };

export const PROTECTED_ROUTE_PREFIXES = [
  "/dashboard",
  "/users",
  "/members",
  "/collections",
  "/expenses",
  "/reports",
  "/audit",
  "/settings",
] as const;

const PUBLIC_ALLOW_PREFIXES = [
  "/login",
  "/api/auth",
  "/_next",
  "/favicon.ico",
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_ROUTE_PREFIXES.some((prefix) =>
    matchesPrefix(pathname, prefix),
  );
}

export function isPublicAllowPath(pathname: string): boolean {
  return PUBLIC_ALLOW_PREFIXES.some((prefix) =>
    matchesPrefix(pathname, prefix),
  );
}

/**
 * Next.js 16 Edge Proxy — Layer 1 fast session-cookie gate.
 * Performs ZERO database queries; every Server Component page, Route Handler,
 * and Server Action enforces full DB + RBAC verification via `requireSession()`.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  if (isPublicAllowPath(pathname)) {
    return NextResponse.next();
  }

  if (isProtectedPath(pathname)) {
    const sessionCookie = getSessionCookie(request);

    if (!sessionCookie) {
      const safeNext = sanitizeRedirectPath(`${pathname}${search}`, "/dashboard");
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", safeNext);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config: ProxyConfig = {
  matcher: [
    "/dashboard/:path*",
    "/users/:path*",
    "/members/:path*",
    "/collections/:path*",
    "/expenses/:path*",
    "/reports/:path*",
    "/audit/:path*",
    "/settings/:path*",
  ],
};
