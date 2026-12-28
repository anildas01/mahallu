import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUTH_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
  "better-auth.session_data",
  "__Secure-better-auth.session_data",
  "better-auth.dont_remember",
  "__Secure-better-auth.dont_remember",
] as const;

/**
 * Reliable same-origin Sign-Out endpoint.
 * Revokes the active Better Auth session in PostgreSQL and clears every
 * session & cookie-cache cookie in a single round-trip so desktop, mobile web,
 * and installed PWAs always sign out cleanly.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return NextResponse.json(
      { ok: false, error: "Cross-site logout rejected." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const reqHeaders = await headers();
  try {
    await auth.api.signOut({ headers: reqHeaders });
  } catch {
    // Even if the session was already revoked/expired, proceed to clear cookies.
  }

  const isSecure =
    process.env.NODE_ENV === "production" ||
    request.url.startsWith("https://");

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  for (const name of AUTH_COOKIE_NAMES) {
    const secureCookie = name.startsWith("__Secure-") ? true : isSecure;
    response.cookies.set(name, "", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      maxAge: 0,
      expires: new Date(0),
    });
  }

  return response;
}
