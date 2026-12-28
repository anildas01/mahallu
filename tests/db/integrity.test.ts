import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DB_POOL_DEFAULTS,
  buildPoolConfig,
  createDbPool,
  isLocalHostUrl,
} from "@/db";
import {
  ALL_SCHEMA_TABLES,
  CONSENT_PURPOSES,
  LEDGER_STATUSES,
  MEMBER_STATUSES,
  PAYMENT_METHODS,
  USER_ROLES,
  accounts,
  auditLogs,
  authSchema,
  expenses,
  fundCategories,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  openingBalances,
  organizationSettings,
  rateLimits,
  receiptAllocations,
  receipts,
  schema,
  sessions,
  twoFactors,
  users,
  verifications,
} from "@/db/schema";
import { assertSafeSeedTarget } from "@/db/seed-fake";
import { CORE_FUND_CATEGORIES } from "@/db/seed-funds";
import { FatalSecurityError } from "@/lib/env";

const ROOT_DIR = path.resolve(process.cwd());
const INIT_SQL_PATH = path.join(ROOT_DIR, "drizzle", "0000_init.sql");
const JOURNAL_PATH = path.join(ROOT_DIR, "drizzle", "meta", "_journal.json");

const initSql = readFileSync(INIT_SQL_PATH, "utf8");
const journalJson = JSON.parse(readFileSync(JOURNAL_PATH, "utf8")) as {
  version: string;
  dialect: string;
  entries: Array<{
    idx: number;
    version: string;
    when: number;
    tag: string;
    breakpoints: boolean;
  }>;
};

const EXPECTED_17_TABLES = [
  "users",
  "sessions",
  "accounts",
  "verifications",
  "two_factors",
  "rate_limits",
  "organization_settings",
  "households",
  "members",
  "member_fee_schedules",
  "fund_categories",
  "receipts",
  "receipt_allocations",
  "expenses",
  "opening_balances",
  "member_consents",
  "audit_logs",
] as const;

const DOMAIN_NO_CASCADE_TABLES = [
  organizationSettings,
  households,
  members,
  memberFeeSchedules,
  fundCategories,
  receipts,
  receiptAllocations,
  expenses,
  openingBalances,
  memberConsents,
  auditLogs,
] as const;

function extractCreateTableBlock(sqlText: string, tableName: string): string {
  const regex = new RegExp(
    `CREATE TABLE "${tableName}" \\([\\s\\S]*?\\n\\);`,
    "m",
  );
  const match = regex.exec(sqlText);
  if (!match) {
    throw new Error(`CREATE TABLE block not found for "${tableName}"`);
  }
  return match[0];
}

describe("Static Drizzle Schema & SQL v1.1 Contract Integrity", () => {
  it("defines all 17 locked tables in Drizzle schema and drizzle/0000_init.sql", () => {
    expect(ALL_SCHEMA_TABLES).toHaveLength(17);
    expect([...ALL_SCHEMA_TABLES]).toEqual([...EXPECTED_17_TABLES]);

    const drizzleTableNames = Object.values(schema).map(
      (tbl) => getTableConfig(tbl).name,
    );
    expect(drizzleTableNames).toHaveLength(17);
    expect(new Set(drizzleTableNames)).toEqual(new Set(EXPECTED_17_TABLES));

    for (const tableName of EXPECTED_17_TABLES) {
      expect(initSql).toMatch(new RegExp(`CREATE TABLE "${tableName}" \\(`));
    }
  });

  it("exports locked enums and Better Auth v1.7+ authSchema mapping", () => {
    expect(USER_ROLES).toEqual([
      "PRESIDENT_ADMIN",
      "SECRETARY",
      "TREASURER",
      "COLLECTOR",
      "AUDITOR",
    ]);
    expect(MEMBER_STATUSES).toEqual([
      "ACTIVE",
      "INACTIVE",
      "MOVED",
      "DECEASED",
      "ARCHIVED",
    ]);
    expect(PAYMENT_METHODS).toEqual([
      "CASH",
      "UPI",
      "BANK_TRANSFER",
      "CHEQUE",
    ]);
    expect(LEDGER_STATUSES).toEqual(["POSTED", "VOIDED"]);
    expect(CONSENT_PURPOSES).toEqual([
      "CORE_LEDGER",
      "WHATSAPP_RECEIPTS",
      "DUES_REMINDERS",
    ]);

    expect(authSchema).toEqual({
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
      twoFactor: twoFactors,
      rateLimit: rateLimits,
    });

    // Verify key Better Auth v1.7.32 plugin columns exist on Drizzle tables
    const userCols = new Set(getTableConfig(users).columns.map((c) => c.name));
    for (const col of [
      "id",
      "name",
      "email",
      "email_verified",
      "image",
      "username",
      "display_username",
      "role",
      "banned",
      "ban_reason",
      "ban_expires",
      "two_factor_enabled",
      "collector_code",
      "is_active",
      "created_at",
      "updated_at",
    ]) {
      expect(userCols.has(col)).toBe(true);
    }

    const sessionCols = new Set(
      getTableConfig(sessions).columns.map((c) => c.name),
    );
    expect(sessionCols.has("impersonated_by")).toBe(true);

    const accountCols = new Set(
      getTableConfig(accounts).columns.map((c) => c.name),
    );
    for (const col of [
      "account_id",
      "provider_id",
      "access_token",
      "refresh_token",
      "id_token",
      "access_token_expires_at",
      "refresh_token_expires_at",
      "scope",
      "password",
    ]) {
      expect(accountCols.has(col)).toBe(true);
    }

    const twoFactorCols = new Set(
      getTableConfig(twoFactors).columns.map((c) => c.name),
    );
    for (const col of [
      "id",
      "secret",
      "backup_codes",
      "user_id",
      "verified",
      "failed_verification_count",
      "locked_until",
    ]) {
      expect(twoFactorCols.has(col)).toBe(true);
    }

    const rateLimitCols = new Set(
      getTableConfig(rateLimits).columns.map((c) => c.name),
    );
    expect(rateLimitCols.has("key")).toBe(true);
    expect(rateLimitCols.has("count")).toBe(true);
    expect(rateLimitCols.has("last_request")).toBe(true);
  });

  it("enforces ZERO ON DELETE CASCADE on all financial and member tables", () => {
    for (const tbl of DOMAIN_NO_CASCADE_TABLES) {
      const cfg = getTableConfig(tbl);
      for (const fk of cfg.foreignKeys) {
        expect(fk.onDelete).toBe("restrict");
        expect(fk.onDelete).not.toBe("cascade");
      }

      const sqlBlock = extractCreateTableBlock(initSql, cfg.name);
      expect(sqlBlock).not.toMatch(/ON DELETE CASCADE/i);
    }
  });

  it("enforces v1.1 Cross-Member Allocation Guard (uq_receipts_id_member + fk_alloc_receipt_member)", () => {
    const receiptsCfg = getTableConfig(receipts);
    const hasCompositeUnique = receiptsCfg.uniqueConstraints.some(
      (u) =>
        u.getName() === "uq_receipts_id_member" &&
        u.columns.map((c) => c.name).join(",") === "id,member_id",
    );
    expect(hasCompositeUnique).toBe(true);

    const allocCfg = getTableConfig(receiptAllocations);
    const compositeFk = allocCfg.foreignKeys.find(
      (fk) => fk.getName() === "fk_alloc_receipt_member",
    );
    expect(compositeFk).toBeDefined();
    expect(compositeFk?.onDelete).toBe("restrict");
    expect(
      compositeFk?.reference().columns.map((c) => c.name),
    ).toEqual(["receipt_id", "member_id"]);
    expect(
      compositeFk?.reference().foreignColumns.map((c) => c.name),
    ).toEqual(["id", "member_id"]);

    expect(initSql).toContain(
      'CONSTRAINT "uq_receipts_id_member" UNIQUE ("id", "member_id")',
    );
    expect(initSql).toContain(
      'CONSTRAINT "fk_alloc_receipt_member" FOREIGN KEY ("receipt_id", "member_id")',
    );
    expect(initSql).toContain(
      'REFERENCES "receipts"("id", "member_id") ON DELETE RESTRICT',
    );
  });

  it("includes extensions, sequences, CHECK constraints, and all 25 indexes in 0000_init.sql", () => {
    expect(initSql).toContain("CREATE EXTENSION IF NOT EXISTS pgcrypto;");
    expect(initSql).toContain("CREATE EXTENSION IF NOT EXISTS pg_trgm;");
    expect(initSql).toContain(
      'CREATE SEQUENCE "public"."receipt_no_seq" START WITH 3000 INCREMENT BY 1 NO CYCLE;',
    );
    expect(initSql).toContain(
      'CREATE SEQUENCE "public"."expense_voucher_seq" START WITH 1001 INCREMENT BY 1 NO CYCLE;',
    );

    // Key financial & DPDP CHECK constraints
    expect(initSql).toContain('CHECK ("current_monthly_paise" > 0)');
    expect(initSql).toContain('CHECK ("monthly_amount_paise" > 0)');
    expect(initSql).toContain('CHECK ("total_amount_paise" > 0)');
    expect(initSql).toContain('CHECK ("allocated_paise" > 0)');
    expect(initSql).toContain('CHECK ("amount_paise" > 0)');
    expect(initSql).toContain("EXTRACT(DAY FROM \"effective_from\") = 1");
    expect(initSql).toContain("length(trim(\"void_reason\")) >= 5");
    expect(initSql).toContain("^\\+91[6-9][0-9]{9}$");

    // Auth + partial/expression unique + performance indexes (30 total >= 19)
    const expectedIndexes = [
      "idx_sessions_user_id",
      "idx_accounts_user_id",
      "idx_verifications_identifier",
      "idx_two_factors_user_id",
      "idx_two_factors_secret",
      "uq_receipts_receipt_no",
      "uq_alloc_receipt_period",
      "uq_opening_balance_key",
      "idx_households_ward_no",
      "idx_households_name_en_trgm",
      "idx_households_name_ml_trgm",
      "idx_members_status_name",
      "idx_members_household",
      "idx_members_name_en_trgm",
      "idx_members_name_ml_trgm",
      "idx_members_phone_trgm",
      "idx_fee_sched_member_eff",
      "idx_receipts_paid_date",
      "idx_receipts_member_date",
      "idx_receipts_method_date",
      "idx_receipts_collector",
      "idx_alloc_period",
      "idx_alloc_member_period",
      "idx_alloc_receipt",
      "idx_expenses_date",
      "idx_expenses_method_date",
      "idx_expenses_category",
      "idx_consents_member",
      "idx_audit_entity",
      "idx_audit_actor",
    ];
    expect(expectedIndexes.length).toBeGreaterThanOrEqual(19);
    for (const idx of expectedIndexes) {
      expect(initSql).toContain(`"${idx}"`);
    }
  });

  it("includes v1.1 Block 16 RLS with mahallu_app, FORCE RLS, REVOKE anon/authenticated, and server_app_access policy", () => {
    expect(initSql).toContain(
      "CREATE ROLE mahallu_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;",
    );
    expect(initSql).toContain("ENABLE ROW LEVEL SECURITY;");
    expect(initSql).toContain("FORCE ROW LEVEL SECURITY;");
    expect(initSql).toContain(
      "REVOKE ALL ON TABLE %I FROM anon, authenticated;",
    );
    expect(initSql).toContain(
      "IF tbl IN ('receipts','receipt_allocations','expenses','audit_logs') THEN",
    );
    expect(initSql).toContain(
      "REVOKE DELETE ON TABLE %I FROM mahallu_app;",
    );
    expect(initSql).toContain(
      "CREATE POLICY server_app_access ON %I FOR ALL TO mahallu_app USING (true) WITH CHECK (true);",
    );
    expect(initSql).toContain(
      "CREATE POLICY owner_app_access ON %I FOR ALL TO %I USING (true) WITH CHECK (true);",
    );

    // Ensure journal & Drizzle statement-breakpoint formatting are valid
    expect(journalJson.dialect).toBe("postgresql");
    expect(journalJson.entries).toHaveLength(1);
    expect(journalJson.entries[0]?.tag).toBe("0000_init");
    expect(journalJson.entries[0]?.breakpoints).toBe(true);

    const doBlockIndex = initSql.indexOf("DO $$");
    expect(doBlockIndex).toBeGreaterThan(0);
    const doBlockTail = initSql.slice(doBlockIndex);
    expect(doBlockTail).not.toContain("--> statement-breakpoint");
  });

  it("locks all 6 V1 fund categories with bilingual English + Malayalam names", () => {
    expect(CORE_FUND_CATEGORIES.map((f) => f.code)).toEqual([
      "MONTHLY_VARI",
      "ZAKAT",
      "SADAQAH",
      "RAMADAN_EID",
      "MASJID_MAINTENANCE",
      "NIKAH_BURIAL",
    ]);
    for (const fund of CORE_FUND_CATEGORIES) {
      expect(fund.nameEn.trim().length).toBeGreaterThan(0);
      expect(fund.nameMl.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("Database Pool TLS & Fake Seed Safety Guards", () => {
  it("classifies local loopback URLs accurately", () => {
    expect(
      isLocalHostUrl("postgresql://mahallu_app:dev@127.0.0.1:5000/mahallu_dev"),
    ).toBe(true);
    expect(
      isLocalHostUrl("postgresql://mahallu_app:dev@localhost:5000/mahallu_dev"),
    ).toBe(true);
    expect(
      isLocalHostUrl("postgresql://mahallu_app:dev@[::1]:5000/mahallu_dev"),
    ).toBe(true);
    expect(
      isLocalHostUrl("postgresql://user:pass@db.staging.example.com:5432/app"),
    ).toBe(false);
    expect(isLocalHostUrl("not-a-valid-url")).toBe(false);
  });

  it("enforces bounded pool limits and strict TLS rejectUnauthorized: true for remote hosts", async () => {
    const fakePem =
      "-----BEGIN CERTIFICATE-----\nDEMO-CA-CERT\n-----END CERTIFICATE-----";

    const remoteConfig = buildPoolConfig(
      "postgresql://mahallu_app:secret@db.staging.example.com:5432/mahallu?sslmode=verify-full",
      {
        NODE_ENV: "production",
        DATABASE_CA_CERT: fakePem,
      },
    );

    expect(remoteConfig.max).toBe(DB_POOL_DEFAULTS.max);
    expect(remoteConfig.max).toBe(5);
    expect(remoteConfig.idleTimeoutMillis).toBe(30_000);
    expect(remoteConfig.connectionTimeoutMillis).toBe(10_000);
    expect(remoteConfig.connectionString).not.toContain("sslmode=");
    expect(remoteConfig.ssl).toEqual({
      rejectUnauthorized: true,
      ca: fakePem,
    });

    const remotePool = createDbPool(
      "postgresql://mahallu_app:secret@db.staging.example.com:5432/mahallu",
    );
    try {
      expect(remotePool.options.max).toBe(5);
      expect(remotePool.options.idleTimeoutMillis).toBe(30_000);
      expect(remotePool.options.connectionTimeoutMillis).toBe(10_000);
      expect(remotePool.options.ssl).toMatchObject({
        rejectUnauthorized: true,
      });
    } finally {
      await remotePool.end();
    }

    const localPool = createDbPool(
      "postgresql://mahallu_app:dev@127.0.0.1:5000/mahallu_fund_dev",
    );
    try {
      expect(localPool.options.max).toBe(5);
      expect(localPool.options.ssl).toBe(false);
    } finally {
      await localPool.end();
    }
  });

  it("rejects insecure sslmode, missing production CA cert, and NODE_TLS_REJECT_UNAUTHORIZED=0", () => {
    for (const mode of ["disable", "allow", "prefer", "no-verify"]) {
      expect(() =>
        createDbPool(
          `postgresql://mahallu_app:secret@db.staging.example.com:5432/mahallu?sslmode=${mode}`,
        ),
      ).toThrow(FatalSecurityError);
    }

    expect(() =>
      buildPoolConfig(
        "postgresql://mahallu_app:secret@db.prod.example.com:5432/mahallu",
        {
          NODE_ENV: "production",
          DATABASE_CA_CERT: "",
        },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      buildPoolConfig(
        "postgresql://mahallu_app:dev@127.0.0.1:5000/mahallu_fund_dev",
        {
          NODE_ENV: "development",
          NODE_TLS_REJECT_UNAUTHORIZED: "0",
        },
      ),
    ).toThrow(FatalSecurityError);
  });

  it("blocks fake dev seed on remote hosts unless --allow-staging is passed and always blocks production", () => {
    expect(() =>
      assertSafeSeedTarget(
        "postgresql://mahallu_app:dev@127.0.0.1:5000/mahallu_fund_dev",
        ["node", "seed-fake.ts"],
        { NODE_ENV: "development" },
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeSeedTarget(
        "postgresql://mahallu_app:secret@db.remote.example.com:5432/mahallu",
        ["node", "seed-fake.ts"],
        { NODE_ENV: "development" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeSeedTarget(
        "postgresql://mahallu_app:secret@db.staging.example.com:5432/mahallu",
        ["node", "seed-fake.ts", "--allow-staging"],
        { NODE_ENV: "development" },
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeSeedTarget(
        "postgresql://mahallu_app:dev@127.0.0.1:5000/mahallu_fund_dev",
        ["node", "seed-fake.ts", "--allow-staging"],
        { NODE_ENV: "production" },
      ),
    ).toThrow(FatalSecurityError);
  });
});

interface PgDatabaseError {
  code?: string;
}

async function expectPgErrorCode(
  client: PoolClient,
  savepointName: string,
  expectedCode: string,
  action: () => Promise<unknown>,
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await action();
    throw new Error(`Expected PostgreSQL error ${expectedCode}, but query succeeded.`);
  } catch (error: unknown) {
    const pgErr = error as PgDatabaseError;
    expect(pgErr.code).toBe(expectedCode);
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
  }
}

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "Live PostgreSQL Integrity, Constraints & mahallu_app RLS Suite",
  () => {
    let pool: Pool;

    beforeAll(() => {
      pool = createDbPool(process.env.TEST_DATABASE_URL);
    });

    afterAll(async () => {
      await pool.end();
    });

    it("enforces ON DELETE RESTRICT, CHECK > 0, idempotency UNIQUE, receipt_no_seq, cross-member composite FK, and mahallu_app RLS/no-DELETE", async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const userId = `usr-int-${randomUUID()}`;
        await client.query(
          `INSERT INTO users (id, name, email, role) VALUES ($1, $2, $3, 'TREASURER')`,
          [userId, "Integration Tester", `${userId}@mahallu.local`],
        );

        const hhRes = await client.query<{ id: string }>(
          `INSERT INTO households (house_name_en, created_by) VALUES ('Int Test House', $1) RETURNING id`,
          [userId],
        );
        const householdId = hhRes.rows[0].id;

        const mARes = await client.query<{ id: string }>(
          `INSERT INTO members (household_id, name_en, current_monthly_paise, created_by)
           VALUES ($1, 'Member A', 25000, $2) RETURNING id`,
          [householdId, userId],
        );
        const memberAId = mARes.rows[0].id;

        const mBRes = await client.query<{ id: string }>(
          `INSERT INTO members (household_id, name_en, current_monthly_paise, created_by)
           VALUES ($1, 'Member B', 25000, $2) RETURNING id`,
          [householdId, userId],
        );
        const memberBId = mBRes.rows[0].id;

        const fundCode = `TEST_FUND_${randomUUID().slice(0, 8).toUpperCase()}`;
        const fundRes = await client.query<{ id: number }>(
          `INSERT INTO fund_categories (code, name_en, name_ml, requires_billing_period)
           VALUES ($1, 'Test Fund', 'ടെസ്റ്റ് ഫണ്ട്', true) RETURNING id`,
          [fundCode],
        );
        const fundId = fundRes.rows[0].id;

        // 1. receipt_no_seq monotonic & unique
        const idem1 = randomUUID();
        const idem2 = randomUUID();
        const r1 = await client.query<{ id: string; receipt_no: string }>(
          `INSERT INTO receipts (idempotency_key, member_id, total_amount_paise, paid_date, collected_by)
           VALUES ($1, $2, 25000, '2026-02-15', $3) RETURNING id, receipt_no`,
          [idem1, memberAId, userId],
        );
        const r2 = await client.query<{ id: string; receipt_no: string }>(
          `INSERT INTO receipts (idempotency_key, member_id, total_amount_paise, paid_date, collected_by)
           VALUES ($1, $2, 25000, '2026-02-15', $3) RETURNING id, receipt_no`,
          [idem2, memberAId, userId],
        );
        expect(Number(r2.rows[0].receipt_no)).toBeGreaterThan(
          Number(r1.rows[0].receipt_no),
        );

        // 2. Duplicate receipt_no rejected (23505)
        await expectPgErrorCode(client, "sp_dup_rcpt_no", "23505", () =>
          client.query(
            `INSERT INTO receipts (receipt_no, idempotency_key, member_id, total_amount_paise, paid_date, collected_by)
             VALUES ($1, $2, $3, 25000, '2026-02-15', $4)`,
            [r1.rows[0].receipt_no, randomUUID(), memberAId, userId],
          ),
        );

        // 3. Duplicate idempotency_key rejected (23505)
        await expectPgErrorCode(client, "sp_dup_idem", "23505", () =>
          client.query(
            `INSERT INTO receipts (idempotency_key, member_id, total_amount_paise, paid_date, collected_by)
             VALUES ($1, $2, 25000, '2026-02-15', $3)`,
            [idem1, memberAId, userId],
          ),
        );

        // 4. CHECK > 0 constraints enforced (23514)
        await expectPgErrorCode(client, "sp_chk_rcpt_zero", "23514", () =>
          client.query(
            `INSERT INTO receipts (idempotency_key, member_id, total_amount_paise, paid_date, collected_by)
             VALUES ($1, $2, 0, '2026-02-15', $3)`,
            [randomUUID(), memberAId, userId],
          ),
        );

        await expectPgErrorCode(client, "sp_chk_exp_neg", "23514", () =>
          client.query(
            `INSERT INTO expenses (idempotency_key, title, category, amount_paise, expense_date, recorded_by)
             VALUES ($1, 'Invalid', 'Misc', -100, '2026-02-15', $2)`,
            [randomUUID(), userId],
          ),
        );

        // 5. v1.1 Cross-Member Allocation Guard rejects mismatched (receipt_id, member_id) (23503)
        await expectPgErrorCode(client, "sp_cross_member_fk", "23503", () =>
          client.query(
            `INSERT INTO receipt_allocations (receipt_id, member_id, fund_category_id, billing_year, billing_month, allocated_paise)
             VALUES ($1, $2, $3, 2026, 2, 25000)`,
            [r1.rows[0].id, memberBId, fundId],
          ),
        );

        // Same-member allocation succeeds
        await client.query(
          `INSERT INTO receipt_allocations (receipt_id, member_id, fund_category_id, billing_year, billing_month, allocated_paise)
           VALUES ($1, $2, $3, 2026, 2, 25000)`,
          [r1.rows[0].id, memberAId, fundId],
        );

        // 6. ON DELETE RESTRICT blocks deleting member with receipts (PG SQLSTATE 23001 restrict_violation)
        await expectPgErrorCode(client, "sp_restrict_member", "23001", () =>
          client.query(`DELETE FROM members WHERE id = $1`, [memberAId]),
        );

        // 7. Audit log insert & read succeed under RLS
        const auditRes = await client.query<{ id: string }>(
          `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, request_id)
           VALUES ($1, 'TREASURER', 'INTEGRATION_TEST', 'receipt', $2, $3) RETURNING id`,
          [userId, r1.rows[0].id, randomUUID()],
        );
        expect(auditRes.rows[0]?.id).toBeDefined();

        // 8. Non-superuser `mahallu_app` RLS read/write + DELETE denial on receipts & audit_logs
        const whoami = await client.query<{ current_user: string; rolsuper: boolean }>(
          `SELECT current_user, rolsuper FROM pg_roles WHERE rolname = current_user`,
        );
        const currentUser = whoami.rows[0]?.current_user;
        const isSuperuser = whoami.rows[0]?.rolsuper ?? false;

        if (currentUser === "mahallu_app" || isSuperuser) {
          if (isSuperuser) {
            await client.query(`SET LOCAL ROLE mahallu_app`);
          }

          const rlsRead = await client.query<{ id: string }>(
            `SELECT id FROM receipts WHERE id = $1`,
            [r1.rows[0].id],
          );
          expect(rlsRead.rows).toHaveLength(1);

          await expectPgErrorCode(client, "sp_no_del_receipts", "42501", () =>
            client.query(`DELETE FROM receipts WHERE id = $1`, [r1.rows[0].id]),
          );

          await expectPgErrorCode(client, "sp_no_del_audit", "42501", () =>
            client.query(`DELETE FROM audit_logs WHERE id = $1`, [
              auditRes.rows[0].id,
            ]),
          );
        }
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
  },
);
