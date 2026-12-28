import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { config as loadEnv } from "dotenv";
import { eq, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { createDbPool } from "@/db";
import * as schemaModule from "@/db/schema";
import { accounts, users } from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { assertSecureRuntimeEnv } from "@/lib/env";
import { createUserSchema, strongPasswordSchema } from "@/lib/user-validation";

/**
 * Production Bootstrap Script (`scripts/bootstrap-prod.ts`)
 *
 * Idempotently initializes a clean production database with:
 *  1. The 6 standard Mahallu fund categories (`fund_categories`).
 *  2. A clean singleton `organization_settings` row (without overwriting existing data).
 *  3. One initial `PRESIDENT_ADMIN` user read STRICTLY from environment variables:
 *       - INITIAL_ADMIN_USERNAME
 *       - INITIAL_ADMIN_EMAIL
 *       - INITIAL_ADMIN_PASSWORD
 *       - INITIAL_ADMIN_NAME (optional, defaults to "Mahallu President")
 *
 * ZERO fake households, members, payments, or hardcoded passwords.
 */

export async function runProductionBootstrap(): Promise<void> {
  loadEnv({ path: ".env.local" });
  assertSecureRuntimeEnv(process.env);

  const connectionString =
    process.env.DATABASE_ADMIN_URL?.trim() ||
    process.env.DIRECT_URL?.trim() ||
    process.env.DATABASE_URL?.trim();

  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_ADMIN_URL or DATABASE_URL environment variable.",
    );
  }

  const rawUsername =
    process.env.INITIAL_ADMIN_USERNAME?.trim() ||
    process.env.ADMIN_USER?.trim() ||
    "";
  const rawEmail =
    process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase() ||
    (rawUsername ? `${rawUsername.toLowerCase()}@mahallu.local` : "");
  const rawPassword =
    process.env.INITIAL_ADMIN_PASSWORD ??
    process.env.ADMIN_PASSWORD ??
    "";
  const adminName =
    process.env.INITIAL_ADMIN_NAME?.trim() || "Mahallu President";

  const parsedUsername = createUserSchema.shape.username.safeParse(
    rawUsername.toLowerCase(),
  );
  if (!parsedUsername.success) {
    throw new Error(
      `Invalid INITIAL_ADMIN_USERNAME: ${parsedUsername.error.issues[0]?.message ?? "required (3-32 chars, lowercase letters/numbers/._-)"}`,
    );
  }

  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    throw new Error(
      "Invalid or missing INITIAL_ADMIN_EMAIL environment variable.",
    );
  }

  const parsedPassword = strongPasswordSchema.safeParse(rawPassword);
  if (!parsedPassword.success) {
    throw new Error(
      `Invalid INITIAL_ADMIN_PASSWORD: ${parsedPassword.error.issues[0]?.message ?? "minimum 12 chars with uppercase, lowercase, number, and symbol"}`,
    );
  }

  const pool = createDbPool(connectionString);
  const database = drizzle(pool, { schema: schemaModule });

  try {
    // 1. Seed 6 real fund_categories & clean singleton organization_settings
    const coreResult = await seedCoreData(database);
    console.log(
      `[bootstrap-prod] Core categories ready: ${coreResult.fundCategoriesCount} fund categories initialized.`,
    );

    // 2. Idempotently create the single initial PRESIDENT_ADMIN account
    const username = parsedUsername.data;
    const existing = await database
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(or(eq(users.username, username), eq(users.email, rawEmail)))
      .limit(1);

    if (existing[0]) {
      console.log(
        `[bootstrap-prod] Admin account already exists (@${existing[0].username}, role=${existing[0].role}). Skipping creation without modifying password.`,
      );
      return;
    }

    const userId = `usr-${randomUUID()}`;
    const accountId = `acc-${randomUUID()}`;
    const hashedPassword = await hashPassword(parsedPassword.data);

    await database.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        name: adminName,
        email: rawEmail,
        emailVerified: true,
        username,
        displayUsername: username,
        role: "PRESIDENT_ADMIN",
        banned: false,
        twoFactorEnabled: false,
        collectorCode: null,
        isActive: true,
      });

      await tx.insert(accounts).values({
        id: accountId,
        accountId: userId,
        providerId: "credential",
        userId,
        password: hashedPassword,
      });
    });

    console.log(
      `[bootstrap-prod] Initial PRESIDENT_ADMIN created successfully (username: @${username}, email: ${rawEmail}).`,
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
  runProductionBootstrap()
    .then(() => {
      process.exit(0);
    })
    .catch((error: unknown) => {
      console.error(
        "[bootstrap-prod] Failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    });
}
