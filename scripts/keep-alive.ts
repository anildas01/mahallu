import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { createDbPool } from "@/db";
import { assertSecureRuntimeEnv } from "@/lib/env";

/**
 * Standalone Supabase Keep-Alive CLI (`pnpm db:keepalive`).
 * Executes a lightweight read query so Free-tier Supabase stays active.
 */
export async function runKeepAlive(): Promise<void> {
  loadEnv({ path: ".env.local" });
  assertSecureRuntimeEnv(process.env);

  const connectionString =
    process.env.DATABASE_URL?.trim() ||
    process.env.DATABASE_ADMIN_URL?.trim() ||
    process.env.DIRECT_URL?.trim();

  if (!connectionString) {
    throw new Error("Missing DATABASE_URL environment variable.");
  }

  const pool = createDbPool(connectionString);
  const startedAt = Date.now();
  try {
    const res = await pool.query<{
      alive: number;
      schema_ready: boolean;
    }>(
      `SELECT 1 AS alive, (to_regclass('public.fund_categories') IS NOT NULL) AS schema_ready`,
    );
    const schemaReady = Boolean(res.rows[0]?.schema_ready);
    if (schemaReady) {
      await pool.query(`SELECT count(*)::int AS count FROM fund_categories`);
    }
    console.log(
      `[keep-alive] OK (${Date.now() - startedAt}ms, schemaReady=${schemaReady})`,
    );
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runKeepAlive()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      console.error(
        "[keep-alive] Failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    });
}
