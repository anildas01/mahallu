import tls from "node:tls";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { FatalSecurityError, assertSecureRuntimeEnv } from "@/lib/env";
import * as schemaModule from "@/db/schema";

// Enforce TLS verification invariant immediately on module load.
assertSecureRuntimeEnv();

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const INSECURE_SSL_MODES = new Set(["disable", "allow", "prefer", "no-verify"]);

export const DB_POOL_DEFAULTS = {
  max: 8,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
} as const;

export type MahalluDb = NodePgDatabase<typeof schemaModule>;

/**
 * Returns true ONLY when the PostgreSQL URL targets local loopback
 * (`localhost`, `127.0.0.1`, or `::1`).
 */
export function isLocalHostUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Builds a strict, bounded `pg.PoolConfig`.
 * - Enforces `max: 5`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 10_000`.
 * - Allows unencrypted connections ONLY for local loopback dev/test databases.
 * - For ALL non-localhost hosts: strictly enforces TLS (`rejectUnauthorized: true`)
 *   with optional/required PEM `ca`, rejects insecure `sslmode` query parameters,
 *   and strips `sslmode` from the URL so `pg-connection-string` cannot override TLS.
 */
export function buildPoolConfig(
  connectionString?: string,
  env: Record<string, string | undefined> = process.env,
): PoolConfig {
  assertSecureRuntimeEnv(env);

  const rawUrl = (connectionString ?? env.DATABASE_URL ?? "").trim();
  if (!rawUrl) {
    throw new Error(
      "Database connection URL is missing. Provide a connectionString or set DATABASE_URL.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid PostgreSQL connection URL format.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Unsupported database protocol "${parsed.protocol}". Expected postgres:// or postgresql://.`,
    );
  }

  const isLocal = isLocalHostUrl(rawUrl);
  if (isLocal) {
    return {
      connectionString: rawUrl,
      max: DB_POOL_DEFAULTS.max,
      idleTimeoutMillis: DB_POOL_DEFAULTS.idleTimeoutMillis,
      connectionTimeoutMillis: DB_POOL_DEFAULTS.connectionTimeoutMillis,
      ssl: false,
    };
  }

  // Non-localhost PostgreSQL host: strictly enforce verified TLS.
  const sslMode = parsed.searchParams.get("sslmode")?.trim().toLowerCase();
  if (sslMode && INSECURE_SSL_MODES.has(sslMode)) {
    throw new FatalSecurityError(
      `FATAL SECURITY VIOLATION: sslmode=${sslMode} is prohibited for remote PostgreSQL hosts. ` +
        "Strict TLS certificate verification (rejectUnauthorized: true) is mandatory.",
    );
  }

  // Remove sslmode from the URL before passing to pg so pg-connection-string cannot
  // silently overwrite our explicit strict TLS object below.
  if (parsed.searchParams.has("sslmode")) {
    parsed.searchParams.delete("sslmode");
  }

  const rawCa = (env.DATABASE_CA_CERT ?? "").trim();
  const normalizedCa = rawCa.length > 0 ? rawCa.replace(/\\n/g, "\n") : undefined;

  if (env.NODE_ENV === "production" && !normalizedCa) {
    throw new FatalSecurityError(
      "FATAL SECURITY VIOLATION: DATABASE_CA_CERT is required in production when connecting to a remote PostgreSQL host.",
    );
  }

  return {
    connectionString: parsed.toString(),
    max: DB_POOL_DEFAULTS.max,
    idleTimeoutMillis: DB_POOL_DEFAULTS.idleTimeoutMillis,
    connectionTimeoutMillis: DB_POOL_DEFAULTS.connectionTimeoutMillis,
    ssl: normalizedCa
      ? {
          rejectUnauthorized: true,
          ca: [...tls.rootCertificates, normalizedCa],
        }
      : { rejectUnauthorized: true },
  };
}

/**
 * Creates a strictly bounded, TLS-hardened PostgreSQL connection pool.
 */
export function createDbPool(connectionString?: string): Pool {
  const config = buildPoolConfig(connectionString);
  return new Pool(config);
}

const globalForDb = globalThis as typeof globalThis & {
  __mahalluPgPool?: Pool;
  __mahalluDb?: MahalluDb;
};

/**
 * Returns the process-wide singleton `pg.Pool`, cached on `globalThis` to
 * prevent Next.js HMR pool exhaustion leaks.
 */
export function getPool(): Pool {
  if (!globalForDb.__mahalluPgPool) {
    globalForDb.__mahalluPgPool = createDbPool();
  }
  return globalForDb.__mahalluPgPool;
}

function getOrCreateDb(): MahalluDb {
  if (!globalForDb.__mahalluDb) {
    globalForDb.__mahalluDb = drizzle(getPool(), { schema: schemaModule });
  }
  return globalForDb.__mahalluDb;
}

/**
 * Lazy singleton Drizzle ORM database instance backed by `getPool()`.
 * Lazily initializes on first property access so build-time/offline imports
 * do not eagerly crash before `DATABASE_URL` is provided.
 */
export const db: MahalluDb = new Proxy({} as MahalluDb, {
  get(_target, prop) {
    if (prop === "then") {
      return undefined;
    }
    const instance = getOrCreateDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

/**
 * Gracefully drains and closes the cached singleton `pg.Pool`.
 */
export async function closePool(): Promise<void> {
  const pool = globalForDb.__mahalluPgPool;
  globalForDb.__mahalluPgPool = undefined;
  globalForDb.__mahalluDb = undefined;
  if (pool) {
    await pool.end();
  }
}
