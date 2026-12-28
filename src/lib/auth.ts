import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { username } from "better-auth/plugins/username";
import { db } from "@/db";
import { authSchema } from "@/db/schema";
import { mahalluAc, mahalluAuthRoles } from "@/lib/auth-access";
import { assertSecureRuntimeEnv } from "@/lib/env";

// Fail fast if NODE_TLS_REJECT_UNAUTHORIZED=0 is set in runtime environment.
assertSecureRuntimeEnv();

export const AUTH_RATE_LIMIT_CONFIG = {
  enabled: true,
  window: 15 * 60, // 900 seconds (15 minutes)
  max: 5,
  storage: "database" as const,
};

export const SESSION_CONFIG = {
  expiresIn: 8 * 60 * 60, // 8 hours
  updateAge: 30 * 60, // 30 minutes sliding refresh
  cookieCache: {
    enabled: true,
    maxAge: 5 * 60, // 5 minutes signed cookie cache (defeated immediately via DB revocation checks in requireSession)
  },
};

const isProduction = process.env.NODE_ENV === "production";

const staticTrustedOrigins = [
  process.env.BETTER_AUTH_URL,
  ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(",") ?? []),
  process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined,
  process.env.VERCEL_BRANCH_URL
    ? `https://${process.env.VERCEL_BRANCH_URL}`
    : undefined,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
]
  .map((origin) => origin?.trim())
  .filter((origin): origin is string => Boolean(origin));

function resolveTrustedOrigins(request?: Request): string[] {
  const origins = new Set<string>(staticTrustedOrigins);

  // On Vercel, `x-forwarded-host` is set by the Vercel edge router to the exact
  // verified domain attached to this project, so adding or renaming a custom
  // domain in Vercel Dashboard stays CSRF-safe without locking out sign-in.
  if (request && process.env.VERCEL === "1") {
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (
      forwardedHost &&
      /^[a-z0-9.-]+(?::\d{1,5})?$/.test(forwardedHost)
    ) {
      origins.add(`https://${forwardedHost}`);
    }
  }

  return Array.from(origins);
}

const resolvedBaseUrl =
  process.env.BETTER_AUTH_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_BRANCH_URL
      ? `https://${process.env.VERCEL_BRANCH_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : undefined);

const resolvedAuthSecret =
  process.env.BETTER_AUTH_SECRET?.trim() ||
  process.env.AUTH_SECRET?.trim() ||
  undefined;

export const auth = betterAuth({
  appName: "Mahallu Fund",
  baseURL: resolvedBaseUrl,
  trustedOrigins: resolveTrustedOrigins,
  secret: resolvedAuthSecret,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  session: SESSION_CONFIG,
  rateLimit: {
    ...AUTH_RATE_LIMIT_CONFIG,
    customRules: {
      "/sign-in/*": {
        window: AUTH_RATE_LIMIT_CONFIG.window,
        max: AUTH_RATE_LIMIT_CONFIG.max,
      },
      "/two-factor/*": {
        window: AUTH_RATE_LIMIT_CONFIG.window,
        max: AUTH_RATE_LIMIT_CONFIG.max,
      },
      "/get-session": false,
      "/ok": false,
    },
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        defaultValue: "COLLECTOR",
        input: false,
      },
      collectorCode: {
        type: "string",
        required: false,
        input: false,
      },
      isActive: {
        type: "boolean",
        defaultValue: true,
        input: false,
      },
    },
  },
  advanced: {
    useSecureCookies: isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
    },
  },
  plugins: [
    username(),
    admin({
      ac: mahalluAc,
      roles: mahalluAuthRoles,
      adminRoles: ["PRESIDENT_ADMIN"],
      defaultRole: "COLLECTOR",
    }),
    twoFactor(),
    // MUST remain last so Next.js Server Action Set-Cookie headers wrap all plugin responses.
    nextCookies(),
  ],
});

export type AuthInstance = typeof auth;
