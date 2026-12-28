import { existsSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool, isLocalHostUrl } from "@/db";
import * as schemaModule from "@/db/schema";
import {
  auditLogs,
  expenses,
  households,
  memberFeeSchedules,
  members,
  receiptAllocations,
  receipts,
  users,
} from "@/db/schema";
import { FatalSecurityError } from "@/lib/env";
import {
  assertSafeMigrationTarget,
  buildSyntheticLegacyV1Fixture,
  deriveLegacyUuid,
  migrateLegacySnapshot,
  neutralizeCsvCell,
  normalizeIndianPhone,
  reconcileMigrationParity,
} from "../../scripts/migrate-v1-to-v2";

// Load ONLY local-only `.env.local` if TEST_DATABASE_URL was not already supplied.
// NEVER reads `.env` (production Supabase).
if (!process.env.TEST_DATABASE_URL) {
  loadDotenv({ path: ".env.local" });
}

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim() || "";
const TEST_DB_ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL?.trim() || TEST_DB_URL;
const HAS_LIVE_LOCAL_TEST_DB =
  TEST_DB_URL.length > 0 && isLocalHostUrl(TEST_DB_URL);

// ============================================================================
// PART A: PURE SAFETY GUARD, NORMALIZATION & CSV INJECTION UNIT TESTS
// ============================================================================

describe("P4-T1 ETL Safety Guards, Phone Normalization & CWE-1236 CSV Safety", () => {
  it("assertSafeMigrationTarget refuses Supabase hosts, remote hosts, NODE_ENV=production, and TLS disable", () => {
    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@db.xyz.supabase.co:5432/postgres",
        { NODE_ENV: "test" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeMigrationTarget(
        "postgresql://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
        { NODE_ENV: "development" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@db.internal.example.com:5432/mahallu",
        { NODE_ENV: "test" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@127.0.0.1:5432/mahallu_fund_test",
        { NODE_ENV: "production" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@127.0.0.1:5432/mahallu_fund_test",
        { NODE_ENV: "test", NODE_TLS_REJECT_UNAUTHORIZED: "0" },
      ),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@127.0.0.1:5432/mahallu_fund_test",
        { NODE_ENV: "test" },
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeMigrationTarget(
        "postgres://u:p@localhost:5432/mahallu_fund_test",
        { NODE_ENV: "development" },
      ),
    ).not.toThrow();
  });

  it("normalizeIndianPhone handles dirty valid strings and safely nulls invalid values", () => {
    expect(normalizeIndianPhone("98765 43210")).toEqual({
      phoneE164: "+919876543210",
      hadDirtyInvalid: false,
    });
    expect(normalizeIndianPhone("09876543211")).toEqual({
      phoneE164: "+919876543211",
      hadDirtyInvalid: false,
    });
    expect(normalizeIndianPhone("+91-98765 43212")).toEqual({
      phoneE164: "+919876543212",
      hadDirtyInvalid: false,
    });
    expect(normalizeIndianPhone("invalid-phone")).toEqual({
      phoneE164: null,
      hadDirtyInvalid: true,
    });
    expect(normalizeIndianPhone("12345")).toEqual({
      phoneE164: null,
      hadDirtyInvalid: true,
    });
    expect(normalizeIndianPhone(null)).toEqual({
      phoneE164: null,
      hadDirtyInvalid: false,
    });
  });

  it("neutralizeCsvCell neutralizes CWE-1236 formula characters and quotes CSV delimiters", () => {
    expect(neutralizeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(neutralizeCsvCell("+1+1")).toBe("'+1+1");
    expect(neutralizeCsvCell("-2+3")).toBe("'-2+3");
    expect(neutralizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(neutralizeCsvCell("\t=1+1")).toBe("'\t=1+1");
    // RFC 4180 quotes values containing carriage returns (\r) after CWE-1236 prefixing
    expect(neutralizeCsvCell("\r=1+1")).toBe('"\'\r=1+1"');
    expect(neutralizeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
  });

  it("deriveLegacyUuid creates deterministic RFC-4122 v5 UUIDs", () => {
    const a = deriveLegacyUuid("legacy-v1-payment:990001:rcpt-4501-CASH");
    const b = deriveLegacyUuid("legacy-v1-payment:990001:rcpt-4501-CASH");
    const c = deriveLegacyUuid("legacy-v1-payment:990002:rcpt-4501-CASH");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

// ============================================================================
// PART B: LIVE PG18 ZERO-DATA-LOSS ETL, PARITY & IDEMPOTENCY SUITE
// Runs against isolated local PostgreSQL using admin connection (required for setval).
// ============================================================================

describe.skipIf(!HAS_LIVE_LOCAL_TEST_DB)(
  "P4-T1 Live PG18 Zero-Data-Loss ETL & Parity Reconciliation Suite",
  () => {
    const runTag = `etl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const systemActorUserId = `usr-${runTag}-admin`;
    const tempCsvPath = path.join(
      os.tmpdir(),
      `mahallu-migration-exceptions-${runTag}.csv`,
    );

    const fixture = buildSyntheticLegacyV1Fixture();
    const legacyMemberIds = fixture.members.map((m) => m.id);
    const legacyExpenseKeys = fixture.expenses.map((e) =>
      deriveLegacyUuid(`legacy-v1-expense:${e.id}`),
    );

    let adminPool: ReturnType<typeof createDbPool> | null = null;
    let adminDb: ReturnType<typeof drizzle<typeof schemaModule>> | null = null;

    beforeAll(async () => {
      assertSafeMigrationTarget(TEST_DB_ADMIN_URL, process.env);
      adminPool = createDbPool(TEST_DB_ADMIN_URL);
      adminDb = drizzle(adminPool, { schema: schemaModule });

      // Ensure no stale synthetic fixture rows remain from any interrupted prior run
      const staleMembers = await adminDb
        .select({ id: members.id, householdId: members.householdId })
        .from(members)
        .where(inArray(members.legacyMemberId, legacyMemberIds));

      if (staleMembers.length > 0) {
        const staleMemberIds = staleMembers.map((m) => m.id);
        const staleHouseholdIds = Array.from(
          new Set(staleMembers.map((m) => m.householdId)),
        );
        const staleReceipts = await adminDb
          .select({ id: receipts.id })
          .from(receipts)
          .where(inArray(receipts.memberId, staleMemberIds));
        if (staleReceipts.length > 0) {
          const rIds = staleReceipts.map((r) => r.id);
          await adminDb
            .delete(receiptAllocations)
            .where(inArray(receiptAllocations.receiptId, rIds));
          await adminDb.delete(receipts).where(inArray(receipts.id, rIds));
        }
        await adminDb
          .delete(memberFeeSchedules)
          .where(inArray(memberFeeSchedules.memberId, staleMemberIds));
        await adminDb
          .delete(members)
          .where(inArray(members.id, staleMemberIds));
        await adminDb
          .delete(households)
          .where(inArray(households.id, staleHouseholdIds));
      }

      if (legacyExpenseKeys.length > 0) {
        await adminDb
          .delete(expenses)
          .where(inArray(expenses.idempotencyKey, legacyExpenseKeys));
      }

      await adminDb.insert(users).values({
        id: systemActorUserId,
        name: `ETL Test Actor (${runTag})`,
        email: `${runTag}@mahallu.test`,
        emailVerified: true,
        username: runTag.replace(/-/g, "_"),
        displayUsername: runTag.replace(/-/g, "_"),
        role: "PRESIDENT_ADMIN",
        isActive: true,
        banned: false,
      });
    }, 30_000);

    afterAll(async () => {
      try {
        if (adminDb) {
          await adminDb
            .delete(auditLogs)
            .where(eq(auditLogs.actorUserId, systemActorUserId));

          const migratedMembers = await adminDb
            .select({ id: members.id, householdId: members.householdId })
            .from(members)
            .where(inArray(members.legacyMemberId, legacyMemberIds));

          if (migratedMembers.length > 0) {
            const mIds = migratedMembers.map((m) => m.id);
            const hIds = Array.from(
              new Set(migratedMembers.map((m) => m.householdId)),
            );
            const migratedReceipts = await adminDb
              .select({ id: receipts.id })
              .from(receipts)
              .where(inArray(receipts.memberId, mIds));

            if (migratedReceipts.length > 0) {
              const rIds = migratedReceipts.map((r) => r.id);
              await adminDb
                .delete(receiptAllocations)
                .where(inArray(receiptAllocations.receiptId, rIds));
              await adminDb
                .delete(receipts)
                .where(inArray(receipts.id, rIds));
            }

            await adminDb
              .delete(memberFeeSchedules)
              .where(inArray(memberFeeSchedules.memberId, mIds));
            await adminDb.delete(members).where(inArray(members.id, mIds));
            await adminDb
              .delete(households)
              .where(inArray(households.id, hIds));
          }

          if (legacyExpenseKeys.length > 0) {
            await adminDb
              .delete(expenses)
              .where(inArray(expenses.idempotencyKey, legacyExpenseKeys));
          }

          await adminDb
            .delete(users)
            .where(eq(users.id, systemActorUserId));
        }
      } finally {
        rmSync(tempCsvPath, { force: true });
        if (adminPool) {
          await adminPool.end();
        }
      }
    }, 30_000);

    it("migrates synthetic legacy v1 fixture with zero variance, advances receipt_no_seq, logs anomalies CSV, and is 100% idempotent on re-run", async () => {
      expect(adminDb).not.toBeNull();
      const db = adminDb!;

      // --- FIRST RUN ---
      const firstResult = await migrateLegacySnapshot(db, fixture, {
        systemActorUserId,
        exceptionsCsvPath: tempCsvPath,
      });

      expect(firstResult.householdsInserted).toBe(6);
      expect(firstResult.membersInserted).toBe(6);
      expect(firstResult.membersReused).toBe(0);
      expect(firstResult.receiptsInserted).toBe(8);
      expect(firstResult.allocationsInserted).toBe(9);
      expect(firstResult.expensesInserted).toBe(3);
      expect(firstResult.skippedPendingStubs).toBe(2);
      expect(firstResult.rejectedRows).toBe(0);
      expect(firstResult.maxLegacyReceiptNo).toBe(4512);
      expect(firstResult.advancedReceiptSeqTo).toBeGreaterThanOrEqual(4512);

      // Reconcile 100% paise parity
      const firstParity = await reconcileMigrationParity(
        db,
        fixture,
        firstResult,
      );

      expect(firstParity.passed).toBe(true);
      expect(firstParity.rejectedRows).toBe(0);
      expect(firstParity.rowCountBalanced).toBe(true);
      expect(firstParity.sourcePaymentRows).toBe(
        firstParity.importedAllocationRows + firstParity.skippedPendingStubs,
      );
      expect(firstParity.sourcePaymentRows).toBe(11);
      expect(firstParity.importedAllocationRows).toBe(9);
      expect(firstParity.skippedPendingStubs).toBe(2);

      expect(firstParity.sourceGrandTotalPaise).toBe(240_000n);
      expect(firstParity.v2ReceiptsGrandTotalPaise).toBe(240_000n);
      expect(firstParity.v2AllocationsGrandTotalPaise).toBe(240_000n);
      expect(firstParity.grandTotalVariancePaise).toBe(0n);

      expect(firstParity.sourceCashTotalPaise).toBe(155_000n);
      expect(firstParity.cashTotalVariancePaise).toBe(0n);
      expect(firstParity.sourceUpiTotalPaise).toBe(85_000n);
      expect(firstParity.upiTotalVariancePaise).toBe(0n);

      expect(firstParity.sourceExpenseTotalPaise).toBe(2_265_000n);
      expect(firstParity.expenseTotalVariancePaise).toBe(0n);

      expect(firstParity.perMemberParity).toHaveLength(6);
      for (const memberParity of firstParity.perMemberParity) {
        expect(memberParity.variancePaise).toBe(0n);
        expect(memberParity.v2AllocationsPaise).toBe(
          memberParity.v2ReceiptsPaise,
        );
      }

      // Verify normalized Indian phones persisted properly
      const persistedMembers = await db
        .select({
          legacyMemberId: members.legacyMemberId,
          phoneE164: members.phoneE164,
        })
        .from(members)
        .where(inArray(members.legacyMemberId, legacyMemberIds));

      const phoneByLegacyId = new Map(
        persistedMembers.map((m) => [m.legacyMemberId, m.phoneE164]),
      );
      expect(phoneByLegacyId.get(990001)).toBe("+919876543210");
      expect(phoneByLegacyId.get(990002)).toBe("+919876543211");
      expect(phoneByLegacyId.get(990003)).toBeNull();
      expect(phoneByLegacyId.get(990004)).toBe("+919876543212");
      expect(phoneByLegacyId.get(990005)).toBeNull();
      expect(phoneByLegacyId.get(990006)).toBeNull();

      // Verify IST midnight date conversion on legacy payment 880011 (2025-04-28T18:45Z -> 2025-04-29 IST)
      const [midnightReceipt] = await db
        .select({ paidDate: receipts.paidDate })
        .from(receipts)
        .where(eq(receipts.receiptNo, 4510))
        .limit(1);
      expect(midnightReceipt?.paidDate).toBe("2025-04-29");

      // Verify receipt_no_seq advances strictly past maxLegacyReceiptNo (4512)
      const nextSeqRes = await db.execute<{ next_no: string }>(
        sql`SELECT nextval('receipt_no_seq')::text AS next_no`,
      );
      const nextReceiptNo = Number(nextSeqRes.rows[0]?.next_no ?? 0);
      expect(nextReceiptNo).toBeGreaterThan(firstResult.maxLegacyReceiptNo);

      // Verify exceptions CSV written with all required anomaly codes
      expect(existsSync(tempCsvPath)).toBe(true);
      const csvContent = readFileSync(tempCsvPath, "utf8");
      expect(csvContent).toContain(
        "entity_type,legacy_id,member_id,exception_code,original_value,resolution,amount_paise",
      );
      expect(csvContent).toContain("NULL_PAID_AT");
      expect(csvContent).toContain("DUPLICATE_RECEIPT_NO");
      expect(csvContent).toContain("NULL_RECEIPT_NO");
      expect(csvContent).toContain("DIRTY_PHONE");
      expect(csvContent).toContain("SKIPPED_PENDING_STUB");

      // Verify audit log summary entry created
      const auditRows = await db
        .select({ action: auditLogs.action, entityType: auditLogs.entityType })
        .from(auditLogs)
        .where(eq(auditLogs.actorUserId, systemActorUserId));
      expect(auditRows.some((a) => a.action === "LEGACY_V1_MIGRATION_IMPORTED")).toBe(
        true,
      );

      // --- SECOND RUN (100% IDEMPOTENCY PROOF) ---
      const secondResult = await migrateLegacySnapshot(db, fixture, {
        systemActorUserId,
        exceptionsCsvPath: tempCsvPath,
      });

      expect(secondResult.householdsInserted).toBe(0);
      expect(secondResult.membersInserted).toBe(0);
      expect(secondResult.membersReused).toBe(6);
      expect(secondResult.receiptsInserted).toBe(0);
      expect(secondResult.receiptsReused).toBe(8);
      expect(secondResult.allocationsInserted).toBe(0);
      expect(secondResult.expensesInserted).toBe(0);
      expect(secondResult.expensesReused).toBe(3);
      expect(secondResult.rejectedRows).toBe(0);

      const secondParity = await reconcileMigrationParity(
        db,
        fixture,
        secondResult,
      );
      expect(secondParity.passed).toBe(true);
      expect(secondParity.grandTotalVariancePaise).toBe(0n);
      expect(secondParity.cashTotalVariancePaise).toBe(0n);
      expect(secondParity.upiTotalVariancePaise).toBe(0n);
      expect(secondParity.expenseTotalVariancePaise).toBe(0n);
    }, 30_000);
  },
);
