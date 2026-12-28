import { z } from "zod";

export class FatalSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FatalSecurityError";
  }
}

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLocalDatabaseUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return LOCAL_DB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Boot-time security invariant: permanently bans disabling Node TLS certificate verification.
 * Called automatically from `src/instrumentation.ts` and `getServerEnv()`.
 */
export function assertSecureRuntimeEnv(
  env: Record<string, string | undefined> = process.env,
): void {
  const tlsReject = env.NODE_TLS_REJECT_UNAUTHORIZED?.trim();
  if (tlsReject === "0") {
    throw new FatalSecurityError(
      "FATAL SECURITY VIOLATION: NODE_TLS_REJECT_UNAUTHORIZED=0 is permanently prohibited. " +
        "Remove this variable and supply DATABASE_CA_CERT for verified TLS connections.",
    );
  }
}

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, "DATABASE_URL is required")
    .refine(
      (val) => {
        try {
          const url = new URL(val);
          return url.protocol === "postgres:" || url.protocol === "postgresql:";
        } catch {
          return false;
        }
      },
      { message: "DATABASE_URL must be a valid postgres:// or postgresql:// URL" },
    ),
  DATABASE_ADMIN_URL: z.string().trim().optional(),
  DATABASE_CA_CERT: z.string().optional().default(""),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters long"),
  BETTER_AUTH_URL: z
    .string()
    .trim()
    .refine(
      (val) => {
        try {
          const url = new URL(val);
          return url.protocol === "http:" || url.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "BETTER_AUTH_URL must be a valid http:// or https:// URL" },
    ),
  APP_TIMEZONE: z
    .string()
    .trim()
    .default("Asia/Kolkata")
    .refine((val) => val === "Asia/Kolkata", {
      message: 'APP_TIMEZONE must be locked to "Asia/Kolkata"',
    }),
});

export type ServerEnv = Readonly<z.infer<typeof serverEnvSchema>>;

export function getServerEnv(
  env: Record<string, string | undefined> = process.env,
): ServerEnv {
  assertSecureRuntimeEnv(env);

  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: env.NODE_ENV || undefined,
    DATABASE_URL: env.DATABASE_URL,
    DATABASE_ADMIN_URL:
      env.DATABASE_ADMIN_URL || env.DIRECT_URL || undefined,
    DATABASE_CA_CERT: env.DATABASE_CA_CERT ?? "",
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET || env.AUTH_SECRET,
    BETTER_AUTH_URL:
      env.BETTER_AUTH_URL ||
      (env.VERCEL_BRANCH_URL
        ? `https://${env.VERCEL_BRANCH_URL}`
        : env.VERCEL_URL
          ? `https://${env.VERCEL_URL}`
          : undefined),
    APP_TIMEZONE: env.APP_TIMEZONE || undefined,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${details}`);
  }

  const data = parsed.data;
  const isLocal = isLocalDatabaseUrl(data.DATABASE_URL);

  if (
    data.NODE_ENV === "production" &&
    !isLocal &&
    data.DATABASE_CA_CERT.trim().length === 0
  ) {
    throw new FatalSecurityError(
      "DATABASE_CA_CERT is required in production when connecting to a remote PostgreSQL host.",
    );
  }

  return Object.freeze(data);
}
