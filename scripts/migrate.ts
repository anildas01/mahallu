import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDbPool } from "@/db";
import * as schemaModule from "@/db/schema";
import { assertSecureRuntimeEnv } from "@/lib/env";

/**
 * TLS-verified Drizzle SQL migration runner (`pnpm db:migrate`).
 * Uses `createDbPool` so `DATABASE_CA_CERT` (Supabase Root 2021 CA) works cleanly
 * with strict `rejectUnauthorized: true` TLS verification.
 */
export async function runMigrations(): Promise<void> {
  loadEnv({ path: ".env.local" });
  assertSecureRuntimeEnv(process.env);

  const connectionString =
    process.env.DATABASE_ADMIN_URL?.trim() ||
    process.env.DIRECT_URL?.trim() ||
    process.env.DATABASE_URL?.trim();

  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_ADMIN_URL, DIRECT_URL, or DATABASE_URL environment variable.",
    );
  }

  const pool = createDbPool(connectionString);
  const database = drizzle(pool, { schema: schemaModule });
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");

  try {
    console.log("[db:migrate] Applying Drizzle SQL migrations...");
    await migrate(database, { migrationsFolder });
    console.log("[db:migrate] All migrations applied cleanly.");
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      console.error(
        "[db:migrate] Failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    });
}
