import { config as loadDotenv } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool, createDbPool, db, isLocalHostUrl } from "@/db";
import * as schemaModule from "@/db/schema";
import {
  auditLogs,
  expenses,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  openingBalances,
  receiptAllocations,
  receipts,
  sessions,
  users,
} from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { getCurrentIstDateString, getCurrentIstYearMonth } from "@/lib/dates";
import {
  buildSafeWhatsAppReceiptUrl,
  buildUpiPayUri,
  deriveDeterministicBatchItemUuid,
  isValidPrivateBillAttachmentKey,
  recordExpenseSchema,
} from "@/lib/ledger-validation";
import type { Role } from "@/lib/rbac";
import { setSessionDependenciesForTesting } from "@/lib/session";
import { generateUpiQrSvg } from "@/lib/upi-qr";

// Mock ONLY Next.js cache revalidation (no-op in Vitest). ZERO DB or SQL mocks!
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Load ONLY local-only `.env.local` if TEST_DATABASE_URL was not already supplied.
// NEVER reads `.env` (production Supabase).
if (!process.env.TEST_DATABASE_URL) {
  loadDotenv({ path: ".env.local" });
}

import {
  listExpensesAction,
  recordExpenseAction,
  voidExpenseAction,
} from "@/actions/expense.actions";
import {
  listOpeningBalancesAction,
  upsertOpeningBalanceAction,
} from "@/actions/opening-balance.actions";
import {
  getReceiptDetailAction,
  listPendingForCollectionAction,
  listReceiptsAction,
  recordBatchReceiptsAction,
  recordReceiptAction,
  voidReceiptAction,
} from "@/actions/receipt.actions";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim() || "";
const TEST_DB_ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL?.trim() || TEST_DB_URL;
const HAS_LIVE_LOCAL_TEST_DB =
  TEST_DB_URL.length > 0 && isLocalHostUrl(TEST_DB_URL);

function shiftYearMonth(
  base: { year: number; month: number },
  deltaMonths: number,
): { year: number; month: number } {
  const total = base.year * 12 + (base.month - 1) + deltaMonths;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function monthStartIso(ym: { year: number; month: number }): string {
  return `${String(ym.year).padStart(4, "0")}-${String(ym.month).padStart(2, "0")}-01`;
}

// ============================================================================
// PART A: PURE SECURITY, PRIVACY & DETERMINISTIC UUID UNIT INVARIANTS
// ============================================================================

describe("P2-T2 Ledger Validation, Privacy & UPI QR Unit Invariants", () => {
  it("deriveDeterministicBatchItemUuid produces deterministic RFC-4122 v5 UUIDs", () => {
    const batchKey = "550e8400-e29b-41d4-a716-446655440000";
    const u0a = deriveDeterministicBatchItemUuid(batchKey, 0);
    const u0b = deriveDeterministicBatchItemUuid(batchKey.toUpperCase(), 0);
    const u1 = deriveDeterministicBatchItemUuid(batchKey, 1);

    expect(u0a).toBe(u0b);
    expect(u0a).not.toBe(u1);
    expect(u0a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(u1).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("rejects public URLs and path traversal in expense billAttachmentKey", () => {
    const invalidKeys = [
      "https://public-bucket.supabase.co/storage/v1/object/public/bills/1.pdf",
      "http://evil.example.com/bill.jpg",
      "//cdn.example.com/bill.pdf",
      "/etc/passwd",
      "../secrets.txt",
      "expenses/2026/../../secret.pdf",
      "ab", // too short (< 3)
      "expenses/bill with spaces.pdf",
    ];

    for (const key of invalidKeys) {
      expect(isValidPrivateBillAttachmentKey(key)).toBe(false);
      const parsed = recordExpenseSchema.safeParse({
        idempotencyKey: globalThis.crypto.randomUUID(),
        title: "Test Utility Bill",
        category: "Electricity/Water",
        amountPaise: 50_000,
        paymentMethod: "UPI",
        expenseDate: getCurrentIstDateString(),
        billAttachmentKey: key,
      });
      expect(parsed.success).toBe(false);
    }

    const validKeys = [
      "expenses/2026/03/voucher-1001.pdf",
      "private_bills/kseb_feb_2026.jpg",
      "vouchers/2026.04/receipt-99.png",
    ];

    for (const key of validKeys) {
      expect(isValidPrivateBillAttachmentKey(key)).toBe(true);
      const parsed = recordExpenseSchema.safeParse({
        idempotencyKey: globalThis.crypto.randomUUID(),
        title: "Test Utility Bill",
        category: "Electricity/Water",
        amountPaise: 50_000,
        paymentMethod: "UPI",
        expenseDate: getCurrentIstDateString(),
        billAttachmentKey: key,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("buildSafeWhatsAppReceiptUrl enforces WHATSAPP_RECEIPTS consent and strips all admin/internal URLs", () => {
    // 1. Without consent -> MUST return null
    const noConsent = buildSafeWhatsAppReceiptUrl({
      phoneE164: "+919847012345",
      hasWhatsAppConsent: false,
      receiptNo: 3101,
      bookNo: 63,
      pageNo: 1,
      memberName: "Ameen K.",
      totalPaise: 50_000,
      paidDate: "2026-03-15",
      paymentMethod: "UPI",
      mahalluName: "Demo Mahallu Jama-ath",
    });
    expect(noConsent).toBeNull();

    // 2. Missing or malformed phone -> MUST return null
    expect(
      buildSafeWhatsAppReceiptUrl({
        phoneE164: null,
        hasWhatsAppConsent: true,
        receiptNo: 3101,
        bookNo: 63,
        pageNo: 1,
        memberName: "Ameen K.",
        totalPaise: 50_000,
        paidDate: "2026-03-15",
        paymentMethod: "CASH",
        mahalluName: "Demo Mahallu Jama-ath",
      }),
    ).toBeNull();

    // 3. With consent + valid +91 phone -> clean wa.me/91XXXXXXXXXX & ZERO internal/admin URLs in text
    const url = buildSafeWhatsAppReceiptUrl({
      phoneE164: "+919847012345",
      hasWhatsAppConsent: true,
      receiptNo: 3101,
      bookNo: 63,
      pageNo: 1,
      memberName: "Ameen https://evil.test/dashboard /receipts/3101",
      totalPaise: 125_000,
      paidDate: "2026-03-15",
      paymentMethod: "UPI",
      mahalluName: "Demo Mahallu http://localhost:3000/dashboard",
    });

    expect(url).not.toBeNull();
    expect(url!.startsWith("https://wa.me/919847012345?text=")).toBe(true);

    const decodedText = decodeURIComponent(url!.split("?text=")[1] ?? "");
    expect(decodedText).toContain("#3101");
    expect(decodedText).toContain("₹1,250");
    expect(decodedText).toContain("Ameen");
    expect(decodedText.toLowerCase()).not.toContain("http://");
    expect(decodedText.toLowerCase()).not.toContain("https://");
    expect(decodedText.toLowerCase()).not.toContain("localhost");
    expect(decodedText.toLowerCase()).not.toContain("/dashboard");
    expect(decodedText.toLowerCase()).not.toContain("/receipts");
  });

  it("buildUpiPayUri & generateUpiQrSvg build valid upi://pay URIs and SVG QR markup", async () => {
    expect(buildUpiPayUri({ vpa: "" })).toBeNull();
    expect(buildUpiPayUri({ vpa: "not-a-vpa" })).toBeNull();

    const uri = buildUpiPayUri({
      vpa: "mahallufund@sbi",
      payeeName: "Demo Mahallu Committee",
      amountPaise: 25_050,
      note: "Monthly Vari Mar 2026",
      txnRef: "RCPT-3001",
    });

    expect(uri).not.toBeNull();
    expect(uri!.startsWith("upi://pay?")).toBe(true);
    expect(uri).toContain("pa=mahallufund%40sbi");
    expect(uri).toContain("am=250.50");
    expect(uri).toContain("cu=INR");

    const svg = await generateUpiQrSvg(uri!);
    expect(svg).toContain("<svg");
    expect(svg).toContain("</svg>");
  });
});

// ============================================================================
// PART B: UNMOCKED LIVE PG18 CONCURRENCY, IDEMPOTENCY, LEDGER & RBAC SUITE
// Runs against TEST_DATABASE_URL as least-privilege `mahallu_app` role.
// ============================================================================

describe.skipIf(!HAS_LIVE_LOCAL_TEST_DB)(
  "P2-T2 Live PG18 Immutable Ledger & Concurrency Suite (mahallu_app)",
  () => {
    const runTag = `p2t2-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const userIds: Record<Role, string> = {
      PRESIDENT_ADMIN: `${runTag}-pa`,
      SECRETARY: `${runTag}-sec`,
      TREASURER: `${runTag}-tr`,
      COLLECTOR: `${runTag}-col`,
      AUDITOR: `${runTag}-aud`,
    };
    const sessionIds: Record<Role, string> = {
      PRESIDENT_ADMIN: `${runTag}-sess-pa`,
      SECRETARY: `${runTag}-sess-sec`,
      TREASURER: `${runTag}-sess-tr`,
      COLLECTOR: `${runTag}-sess-col`,
      AUDITOR: `${runTag}-sess-aud`,
    };

    let activeAuthRole: Role | null = null;
    let adminPool: ReturnType<typeof createDbPool> | null = null;
    let adminDb: ReturnType<typeof drizzle<typeof schemaModule>> | null = null;

    let householdId = 0;
    let memberAId = 0; // Concurrency + batch + consented WhatsApp
    let memberBId = 0; // Partial Cash+UPI + multi-month/multi-fund + over-allocation
    let memberCId = 0; // Batch partner + no WhatsApp consent

    const createdReceiptIds: number[] = [];
    const createdExpenseIds: number[] = [];
    const createdOpeningBalanceIds: number[] = [];

    const todayIst = getCurrentIstDateString();
    const currentYm = getCurrentIstYearMonth();
    const monthMinus2 = shiftYearMonth(currentYm, -2);
    const monthMinus1 = shiftYearMonth(currentYm, -1);
    const monthCurr = currentYm;
    const monthFuture1 = shiftYearMonth(currentYm, 1);

    function actAs(role: Role | null): void {
      activeAuthRole = role;
    }

    beforeAll(async () => {
      await closePool();
      process.env.DATABASE_URL = TEST_DB_URL;

      adminPool = createDbPool(TEST_DB_ADMIN_URL);
      adminDb = drizzle(adminPool, { schema: schemaModule });

      await seedCoreData(adminDb);

      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const allRoles: Role[] = [
        "PRESIDENT_ADMIN",
        "SECRETARY",
        "TREASURER",
        "COLLECTOR",
        "AUDITOR",
      ];

      for (const role of allRoles) {
        await adminDb.insert(users).values({
          id: userIds[role],
          name: `Test ${role} (${runTag})`,
          email: `${role.toLowerCase()}.${runTag}@mahallu.test`,
          emailVerified: true,
          username: `${role.toLowerCase()}_${runTag}`,
          displayUsername: `${role.toLowerCase()}_${runTag}`,
          role,
          collectorCode: role === "COLLECTOR" ? `COL-${runTag}` : null,
          isActive: true,
          banned: false,
        });

        await adminDb.insert(sessions).values({
          id: sessionIds[role],
          userId: userIds[role],
          token: `tok-${sessionIds[role]}`,
          expiresAt,
        });
      }

      const [hh] = await adminDb
        .insert(households)
        .values({
          wardNo: "W9",
          houseNo: `H-${runTag}`,
          houseNameEn: `Concurrency Manzil ${runTag}`,
          houseNameMl: "കോൺകറൻസി മൻസിൽ",
          address: "Test Ward 9, Kerala",
          createdBy: userIds.SECRETARY,
        })
        .returning({ id: households.id });
      householdId = hh.id;

      const joinedStart = monthStartIso(monthMinus2);

      const [mA] = await adminDb
        .insert(members)
        .values({
          householdId,
          memberCode: `MA-${runTag}`,
          nameEn: `Member Alpha ${runTag}`,
          nameMl: "അംഗം ആൽഫ",
          phoneE164: "+919847000101",
          currentMonthlyPaise: 25_000n,
          status: "ACTIVE",
          joinedDate: joinedStart,
          createdBy: userIds.SECRETARY,
        })
        .returning({ id: members.id });
      memberAId = mA.id;

      const [mB] = await adminDb
        .insert(members)
        .values({
          householdId,
          memberCode: `MB-${runTag}`,
          nameEn: `Member Beta ${runTag}`,
          nameMl: "അംഗം ബീറ്റ",
          phoneE164: "+919847000102",
          currentMonthlyPaise: 30_000n,
          status: "ACTIVE",
          joinedDate: joinedStart,
          createdBy: userIds.SECRETARY,
        })
        .returning({ id: members.id });
      memberBId = mB.id;

      const [mC] = await adminDb
        .insert(members)
        .values({
          householdId,
          memberCode: `MC-${runTag}`,
          nameEn: `Member Gamma ${runTag}`,
          nameMl: "അംഗം ഗാമ",
          phoneE164: "+919847000103",
          currentMonthlyPaise: 20_000n,
          status: "ACTIVE",
          joinedDate: joinedStart,
          createdBy: userIds.SECRETARY,
        })
        .returning({ id: members.id });
      memberCId = mC.id;

      await adminDb.insert(memberFeeSchedules).values([
        {
          memberId: memberAId,
          monthlyAmountPaise: 25_000n,
          effectiveFrom: joinedStart,
          effectiveTo: null,
          createdBy: userIds.SECRETARY,
        },
        {
          memberId: memberBId,
          monthlyAmountPaise: 30_000n,
          effectiveFrom: joinedStart,
          effectiveTo: null,
          createdBy: userIds.SECRETARY,
        },
        {
          memberId: memberCId,
          monthlyAmountPaise: 20_000n,
          effectiveFrom: joinedStart,
          effectiveTo: null,
          createdBy: userIds.SECRETARY,
        },
      ]);

      await adminDb.insert(memberConsents).values([
        {
          memberId: memberAId,
          purpose: "CORE_LEDGER",
          policyVersion: "1.0",
          channel: "PAPER_FORM",
          grantedByUserId: userIds.SECRETARY,
        },
        {
          memberId: memberAId,
          purpose: "WHATSAPP_RECEIPTS",
          policyVersion: "1.0",
          channel: "PAPER_FORM",
          grantedByUserId: userIds.SECRETARY,
        },
        {
          memberId: memberBId,
          purpose: "CORE_LEDGER",
          policyVersion: "1.0",
          channel: "PAPER_FORM",
          grantedByUserId: userIds.SECRETARY,
        },
        {
          memberId: memberCId,
          purpose: "CORE_LEDGER",
          policyVersion: "1.0",
          channel: "PAPER_FORM",
          grantedByUserId: userIds.SECRETARY,
        },
      ]);

      // Wire session resolver directly to live PostgreSQL users + sessions tables
      setSessionDependenciesForTesting({
        async getRawSession() {
          if (!activeAuthRole) {
            return null;
          }
          return {
            session: {
              id: sessionIds[activeAuthRole],
              userId: userIds[activeAuthRole],
            },
            user: {
              id: userIds[activeAuthRole],
            },
          };
        },
        async findUserById(userId: string) {
          const rows = await db
            .select({
              id: users.id,
              username: users.username,
              email: users.email,
              name: users.name,
              role: users.role,
              collectorCode: users.collectorCode,
              isActive: users.isActive,
              banned: users.banned,
            })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
          return rows[0] ?? null;
        },
        async findSessionById(sessionId: string) {
          const rows = await db
            .select({
              id: sessions.id,
              userId: sessions.userId,
              expiresAt: sessions.expiresAt,
            })
            .from(sessions)
            .where(eq(sessions.id, sessionId))
            .limit(1);
          return rows[0] ?? null;
        },
        async getClientIp() {
          return "203.0.113.55";
        },
      });
    }, 30_000);

    afterAll(async () => {
      setSessionDependenciesForTesting(null);

      if (adminDb) {
        const testUserIdList = Object.values(userIds);
        const testMemberIds = [memberAId, memberBId, memberCId].filter(
          (id) => id > 0,
        );

        await adminDb
          .delete(auditLogs)
          .where(inArray(auditLogs.actorUserId, testUserIdList));

        if (testMemberIds.length > 0) {
          const memberReceipts = await adminDb
            .select({ id: receipts.id })
            .from(receipts)
            .where(inArray(receipts.memberId, testMemberIds));
          const allReceiptIds = Array.from(
            new Set([
              ...createdReceiptIds,
              ...memberReceipts.map((r) => r.id),
            ]),
          );
          if (allReceiptIds.length > 0) {
            await adminDb
              .delete(receiptAllocations)
              .where(inArray(receiptAllocations.receiptId, allReceiptIds));
            await adminDb
              .delete(receipts)
              .where(inArray(receipts.id, allReceiptIds));
          }
        }

        if (createdExpenseIds.length > 0) {
          await adminDb
            .delete(expenses)
            .where(inArray(expenses.id, createdExpenseIds));
        }

        if (createdOpeningBalanceIds.length > 0) {
          await adminDb
            .delete(openingBalances)
            .where(inArray(openingBalances.id, createdOpeningBalanceIds));
        }

        if (testMemberIds.length > 0) {
          await adminDb
            .delete(memberConsents)
            .where(inArray(memberConsents.memberId, testMemberIds));
          await adminDb
            .delete(memberFeeSchedules)
            .where(inArray(memberFeeSchedules.memberId, testMemberIds));
          await adminDb
            .delete(members)
            .where(inArray(members.id, testMemberIds));
        }

        if (householdId > 0) {
          await adminDb
            .delete(households)
            .where(eq(households.id, householdId));
        }

        await adminDb
          .delete(sessions)
          .where(inArray(sessions.userId, testUserIdList));
        await adminDb
          .delete(users)
          .where(inArray(users.id, testUserIdList));
      }

      await closePool();
      if (adminPool) {
        await adminPool.end();
      }
    }, 30_000);

    it(
      "1) 20-way concurrent recordReceiptAction issues 20 distinct sequential receipt numbers with 0 duplicates and 0 deadlocks",
      async () => {
        actAs("COLLECTOR");

        const tasks = Array.from({ length: 20 }, (_, i) =>
          recordReceiptAction({
            idempotencyKey: globalThis.crypto.randomUUID(),
            memberId: i % 2 === 0 ? memberAId : memberCId,
            paymentMethod: i % 2 === 0 ? "CASH" : "UPI",
            utrReference: i % 2 === 0 ? null : `UTR-CONC-${runTag}-${i}`,
            paidDate: todayIst,
            remarks: `20-way concurrency item ${i}`,
            allocations: [
              {
                fundCategoryCode: i % 2 === 0 ? "SADAQAH" : "ZAKAT",
                amountPaise: 10_000 + i * 100,
              },
            ],
          }),
        );

        const results = await Promise.all(tasks);

        const receiptNos: number[] = [];
        for (const res of results) {
          expect(res.ok).toBe(true);
          if (res.ok) {
            expect(res.data.deduplicated).toBe(false);
            expect(res.data.receiptNo).not.toBeNull();
            receiptNos.push(res.data.receiptNo!);
            createdReceiptIds.push(res.data.id);
          }
        }

        expect(receiptNos).toHaveLength(20);
        expect(new Set(receiptNos).size).toBe(20);

        const sorted = [...receiptNos].sort((a, b) => a - b);
        expect(sorted[sorted.length - 1] - sorted[0]).toBeGreaterThanOrEqual(
          19,
        );
      },
      30_000,
    );

    it(
      "2) Double-submit and concurrent duplicate idempotency_key deduplicate cleanly for both single and batch receipts",
      async () => {
        actAs("COLLECTOR");

        // 2a) Single receipt sequential + 5-way concurrent duplicate
        const singleKey = globalThis.crypto.randomUUID();
        const singlePayload = {
          idempotencyKey: singleKey,
          memberId: memberAId,
          paymentMethod: "UPI" as const,
          utrReference: `UTR-IDEMP-${runTag}`,
          paidDate: todayIst,
          allocations: [{ fundCategoryCode: "SADAQAH", amountPaise: 15_000 }],
        };

        const first = await recordReceiptAction(singlePayload);
        expect(first.ok).toBe(true);
        if (!first.ok) {
          return;
        }
        expect(first.data.deduplicated).toBe(false);
        createdReceiptIds.push(first.data.id);

        const second = await recordReceiptAction(singlePayload);
        expect(second.ok).toBe(true);
        if (second.ok) {
          expect(second.data.deduplicated).toBe(true);
          expect(second.data.id).toBe(first.data.id);
          expect(second.data.receiptNo).toBe(first.data.receiptNo);
        }

        // True concurrent duplicate race on a brand-new key
        const raceKey = globalThis.crypto.randomUUID();
        const racePayload = {
          idempotencyKey: raceKey,
          memberId: memberAId,
          paymentMethod: "CASH" as const,
          paidDate: todayIst,
          allocations: [{ fundCategoryCode: "RAMADAN_EID", amountPaise: 20_000 }],
        };

        const raceResults = await Promise.all(
          Array.from({ length: 5 }, () => recordReceiptAction(racePayload)),
        );
        const raceIds = new Set<number>();
        const raceNos = new Set<number>();
        for (const r of raceResults) {
          expect(r.ok).toBe(true);
          if (r.ok) {
            raceIds.add(r.data.id);
            raceNos.add(r.data.receiptNo!);
            createdReceiptIds.push(r.data.id);
          }
        }
        expect(raceIds.size).toBe(1);
        expect(raceNos.size).toBe(1);

        const dbCountRace = await db
          .select({ id: receipts.id })
          .from(receipts)
          .where(eq(receipts.idempotencyKey, raceKey));
        expect(dbCountRace).toHaveLength(1);

        // 2b) Batch receipts atomic commit + concurrent retry deduplication
        const batchKey = globalThis.crypto.randomUUID();
        const batchPayload = {
          batchIdempotencyKey: batchKey,
          items: [
            {
              memberId: memberAId,
              paymentMethod: "CASH" as const,
              paidDate: todayIst,
              allocations: [
                {
                  fundCategoryCode: "MONTHLY_VARI",
                  billingYear: monthMinus2.year,
                  billingMonth: monthMinus2.month,
                  amountPaise: 25_000,
                },
              ],
            },
            {
              memberId: memberCId,
              paymentMethod: "UPI" as const,
              utrReference: `UTR-BATCH-1-${runTag}`,
              paidDate: todayIst,
              allocations: [
                {
                  fundCategoryCode: "MONTHLY_VARI",
                  billingYear: monthMinus2.year,
                  billingMonth: monthMinus2.month,
                  amountPaise: 20_000,
                },
              ],
            },
            {
              memberId: memberAId,
              paymentMethod: "UPI" as const,
              utrReference: `UTR-BATCH-2-${runTag}`,
              paidDate: todayIst,
              allocations: [{ fundCategoryCode: "ZAKAT", amountPaise: 50_000 }],
            },
            {
              memberId: memberCId,
              paymentMethod: "CASH" as const,
              paidDate: todayIst,
              allocations: [
                { fundCategoryCode: "MASJID_MAINTENANCE", amountPaise: 15_000 },
              ],
            },
          ],
        };

        const batchFirst = await recordBatchReceiptsAction(batchPayload);
        expect(batchFirst.ok).toBe(true);
        if (!batchFirst.ok) {
          return;
        }
        expect(batchFirst.data.count).toBe(4);
        expect(batchFirst.data.deduplicatedCount).toBe(0);
        expect(batchFirst.data.cashTotalPaise).toBe(40_000);
        expect(batchFirst.data.upiTotalPaise).toBe(70_000);
        expect(batchFirst.data.grandTotalPaise).toBe(110_000);
        expect(batchFirst.data.minReceiptNo).not.toBeNull();
        expect(batchFirst.data.maxReceiptNo).not.toBeNull();

        for (const r of batchFirst.data.receipts) {
          createdReceiptIds.push(r.id);
        }

        // Concurrent duplicate retries of identical batchIdempotencyKey
        const batchRetries = await Promise.all([
          recordBatchReceiptsAction(batchPayload),
          recordBatchReceiptsAction(batchPayload),
          recordBatchReceiptsAction(batchPayload),
        ]);

        for (const retry of batchRetries) {
          expect(retry.ok).toBe(true);
          if (retry.ok) {
            expect(retry.data.count).toBe(4);
            expect(retry.data.deduplicatedCount).toBe(4);
            expect(retry.data.receipts.map((r) => r.id)).toEqual(
              batchFirst.data.receipts.map((r) => r.id),
            );
          }
        }
      },
      30_000,
    );

    it(
      "3) Supports partial Cash+UPI installments, rejects over-allocation with CONFLICT, and guarantees multi-month/multi-fund reprint parity",
      async () => {
        actAs("COLLECTOR");

        // Member B monthly due = ₹300 (30,000 paise)
        // Installment 1: ₹100 Cash for monthMinus2
        const part1 = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberBId,
          paymentMethod: "CASH",
          paidDate: todayIst,
          allocations: [
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthMinus2.year,
              billingMonth: monthMinus2.month,
              amountPaise: 10_000,
            },
          ],
        });
        expect(part1.ok).toBe(true);
        if (part1.ok) {
          createdReceiptIds.push(part1.data.id);
        }

        // Installment 2: ₹200 UPI for same monthMinus2 (completes exact ₹300 due)
        const part2 = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberBId,
          paymentMethod: "UPI",
          utrReference: `UTR-PART2-${runTag}`,
          paidDate: todayIst,
          allocations: [
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthMinus2.year,
              billingMonth: monthMinus2.month,
              amountPaise: 20_000,
            },
          ],
        });
        expect(part2.ok).toBe(true);
        if (part2.ok) {
          createdReceiptIds.push(part2.data.id);
        }

        // Over-allocation guard: ₹1 more for already-settled monthMinus2 MUST fail with CONFLICT
        const overAlloc = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberBId,
          paymentMethod: "CASH",
          paidDate: todayIst,
          allocations: [
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthMinus2.year,
              billingMonth: monthMinus2.month,
              amountPaise: 100,
            },
          ],
        });
        expect(overAlloc.ok).toBe(false);
        if (!overAlloc.ok) {
          expect(overAlloc.error.code).toBe("CONFLICT");
        }

        // Future billing month without allowAdvance MUST fail VALIDATION_ERROR
        const blockedAdvance = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberBId,
          paymentMethod: "CASH",
          paidDate: todayIst,
          allowAdvance: false,
          allocations: [
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthFuture1.year,
              billingMonth: monthFuture1.month,
              amountPaise: 30_000,
            },
          ],
        });
        expect(blockedAdvance.ok).toBe(false);
        if (!blockedAdvance.ok) {
          expect(blockedAdvance.error.code).toBe("VALIDATION_ERROR");
        }

        // Multi-month (monthMinus1 + monthFuture1 advance) + Multi-fund (ZAKAT + SADAQAH)
        // Leaves monthCurr (₹300 = 30,000 paise) unpaid so remaining balance check is exact!
        const multiRes = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberBId,
          paymentMethod: "BANK_TRANSFER",
          utrReference: `NEFT-MULTI-${runTag}`,
          paidDate: todayIst,
          allowAdvance: true,
          allocations: [
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthMinus1.year,
              billingMonth: monthMinus1.month,
              amountPaise: 30_000,
            },
            {
              fundCategoryCode: "MONTHLY_VARI",
              billingYear: monthFuture1.year,
              billingMonth: monthFuture1.month,
              amountPaise: 30_000,
            },
            {
              fundCategoryCode: "ZAKAT",
              amountPaise: 50_000,
            },
            {
              fundCategoryCode: "SADAQAH",
              amountPaise: 20_000,
            },
          ],
        });
        expect(multiRes.ok).toBe(true);
        if (!multiRes.ok) {
          return;
        }
        createdReceiptIds.push(multiRes.data.id);
        expect(multiRes.data.totalAmountPaise).toBe(130_000);

        // Verify 100% reprint parity via getReceiptDetailAction
        const detailRes = await getReceiptDetailAction(multiRes.data.id);
        expect(detailRes.ok).toBe(true);
        if (detailRes.ok) {
          const d = detailRes.data;
          expect(d.allocations).toHaveLength(4);
          const allocSum = d.allocations.reduce(
            (acc, a) => acc + a.allocatedPaise,
            0,
          );
          expect(allocSum).toBe(d.totalAmountPaise);
          expect(d.totalAmountPaise).toBe(130_000);
          expect(d.remainingVariBalancePaise).toBe(30_000); // monthCurr unpaid
          expect(d.remainingVariPendingMonths).toBe(1);
          expect(d.collectorName).toContain("COLLECTOR");
          expect(d.hasWhatsAppConsent).toBe(false);
          expect(d.whatsAppUrl).toBeNull();
        }
      },
      30_000,
    );

    it(
      "4) Enforces strict 401 UNAUTHORIZED & 403 FORBIDDEN RBAC and collector-only receipt scoping",
      async () => {
        // Seed one receipt as TREASURER so we can verify COLLECTOR list scoping
        actAs("TREASURER");
        const treasurerReceipt = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberAId,
          paymentMethod: "CASH",
          paidDate: todayIst,
          allocations: [{ fundCategoryCode: "NIKAH_BURIAL", amountPaise: 12_000 }],
        });
        expect(treasurerReceipt.ok).toBe(true);
        if (!treasurerReceipt.ok) {
          return;
        }
        createdReceiptIds.push(treasurerReceipt.data.id);

        // 4a) Unauthenticated -> 401 UNAUTHORIZED everywhere
        actAs(null);
        const unauthChecks = await Promise.all([
          recordReceiptAction({}),
          recordBatchReceiptsAction({}),
          voidReceiptAction({ receiptId: treasurerReceipt.data.id, voidReason: "Unauthenticated attempt" }),
          getReceiptDetailAction(treasurerReceipt.data.id),
          listReceiptsAction({}),
          listPendingForCollectionAction({}),
          recordExpenseAction({}),
          voidExpenseAction({ expenseId: 1, voidReason: "Unauthenticated attempt" }),
          listExpensesAction({}),
          upsertOpeningBalanceAction({}),
          listOpeningBalancesAction(),
        ]);
        for (const r of unauthChecks) {
          expect(r.ok).toBe(false);
          if (!r.ok) {
            expect(r.error.code).toBe("UNAUTHORIZED");
          }
        }

        // 4b) COLLECTOR -> 403 FORBIDDEN on voidReceipt, recordExpense, voidExpense, upsertOpeningBalance, listExpenses, listOpeningBalances
        actAs("COLLECTOR");
        const collectorDenied = await Promise.all([
          voidReceiptAction({
            receiptId: treasurerReceipt.data.id,
            voidReason: "Collector should never be permitted to void receipts",
          }),
          recordExpenseAction({
            idempotencyKey: globalThis.crypto.randomUUID(),
            title: "Unauthorized Collector Expense",
            category: "Misc",
            amountPaise: 5_000,
            paymentMethod: "CASH",
            expenseDate: todayIst,
          }),
          voidExpenseAction({
            expenseId: 1,
            voidReason: "Collector cannot void expense vouchers",
          }),
          upsertOpeningBalanceAction({
            asOfDate: todayIst,
            paymentMethod: "CASH",
            balancePaise: 100_000,
          }),
          listExpensesAction({}),
          listOpeningBalancesAction(),
        ]);
        for (const r of collectorDenied) {
          expect(r.ok).toBe(false);
          if (!r.ok) {
            expect(r.error.code).toBe("FORBIDDEN");
          }
        }

        // Verify COLLECTOR listReceiptsAction strictly filters collectedBy === actor.userId
        const colList = await listReceiptsAction({ page: 1, pageSize: 100 });
        expect(colList.ok).toBe(true);
        if (colList.ok) {
          expect(colList.data.items.length).toBeGreaterThan(0);
          for (const item of colList.data.items) {
            expect(item.collectedBy).toBe(userIds.COLLECTOR);
            expect(item.id).not.toBe(treasurerReceipt.data.id);
          }
        }

        // 4c) AUDITOR -> 403 FORBIDDEN on ALL writes, allowed on reads
        actAs("AUDITOR");
        const auditorDenied = await Promise.all([
          recordReceiptAction({
            idempotencyKey: globalThis.crypto.randomUUID(),
            memberId: memberAId,
            paymentMethod: "CASH",
            paidDate: todayIst,
            allocations: [{ fundCategoryCode: "SADAQAH", amountPaise: 5_000 }],
          }),
          recordBatchReceiptsAction({
            batchIdempotencyKey: globalThis.crypto.randomUUID(),
            items: [],
          }),
          voidReceiptAction({
            receiptId: treasurerReceipt.data.id,
            voidReason: "Auditor is strictly read-only",
          }),
          recordExpenseAction({
            idempotencyKey: globalThis.crypto.randomUUID(),
            title: "Auditor write attempt",
            category: "Misc",
            amountPaise: 1_000,
            paymentMethod: "CASH",
            expenseDate: todayIst,
          }),
          voidExpenseAction({
            expenseId: 1,
            voidReason: "Auditor is strictly read-only",
          }),
          upsertOpeningBalanceAction({
            asOfDate: todayIst,
            paymentMethod: "CASH",
            balancePaise: 0,
          }),
        ]);
        for (const r of auditorDenied) {
          expect(r.ok).toBe(false);
          if (!r.ok) {
            expect(r.error.code).toBe("FORBIDDEN");
          }
        }

        const auditorReads = await Promise.all([
          listReceiptsAction({ page: 1, pageSize: 10 }),
          getReceiptDetailAction(treasurerReceipt.data.id),
          listExpensesAction({ page: 1, pageSize: 10 }),
          listOpeningBalancesAction(),
        ]);
        for (const r of auditorReads) {
          expect(r.ok).toBe(true);
        }
      },
      30_000,
    );

    it(
      "5) voidReceiptAction, recordExpenseAction, voidExpenseAction, and upsertOpeningBalanceAction preserve immutable rows with audit_logs before/after state",
      async () => {
        actAs("TREASURER");

        // 5a) Void receipt preserves row as VOIDED + audit_logs before/after
        const rcptToVoid = await recordReceiptAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          memberId: memberAId,
          paymentMethod: "CASH",
          paidDate: todayIst,
          allocations: [{ fundCategoryCode: "SADAQAH", amountPaise: 7_500 }],
        });
        expect(rcptToVoid.ok).toBe(true);
        if (!rcptToVoid.ok) {
          return;
        }
        createdReceiptIds.push(rcptToVoid.data.id);

        const shortReason = await voidReceiptAction({
          receiptId: rcptToVoid.data.id,
          voidReason: "too short",
        });
        expect(shortReason.ok).toBe(false);
        if (!shortReason.ok) {
          expect(shortReason.error.code).toBe("VALIDATION_ERROR");
        }

        const voidRcptRes = await voidReceiptAction({
          receiptId: rcptToVoid.data.id,
          voidReason: "Entered wrong member household by mistake",
        });
        expect(voidRcptRes.ok).toBe(true);
        if (voidRcptRes.ok) {
          expect(voidRcptRes.data.status).toBe("VOIDED");
          expect(voidRcptRes.data.receiptNo).toBe(rcptToVoid.data.receiptNo);
        }

        // Double void rejected with CONFLICT
        const doubleVoidRcpt = await voidReceiptAction({
          receiptId: rcptToVoid.data.id,
          voidReason: "Attempting to void an already voided receipt",
        });
        expect(doubleVoidRcpt.ok).toBe(false);
        if (!doubleVoidRcpt.ok) {
          expect(doubleVoidRcpt.error.code).toBe("CONFLICT");
        }

        // Verify row preserved in PostgreSQL + audit_logs before/after
        const [preservedRcpt] = await db
          .select()
          .from(receipts)
          .where(eq(receipts.id, rcptToVoid.data.id));
        expect(preservedRcpt).toBeDefined();
        expect(preservedRcpt.status).toBe("VOIDED");
        expect(preservedRcpt.receiptNo).toBe(rcptToVoid.data.receiptNo);

        const rcptVoidAudits = await db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.entityType, "receipt"),
              eq(auditLogs.entityId, String(rcptToVoid.data.id)),
              eq(auditLogs.action, "RECEIPT_VOIDED"),
            ),
          );
        expect(rcptVoidAudits).toHaveLength(1);
        expect(
          (rcptVoidAudits[0].beforeState as Record<string, unknown>)?.status,
        ).toBe("POSTED");
        expect(
          (rcptVoidAudits[0].afterState as Record<string, unknown>)?.status,
        ).toBe("VOIDED");

        // 5b) Expense reject public URL, record valid private key, deduplicate, and void with audit_logs
        const badUrlExpense = await recordExpenseAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          title: "Bad Public URL Bill",
          category: "Maintenance",
          amountPaise: 25_000,
          paymentMethod: "UPI",
          expenseDate: todayIst,
          billAttachmentKey: "https://public.supabase.co/storage/v1/bill.pdf",
        });
        expect(badUrlExpense.ok).toBe(false);
        if (!badUrlExpense.ok) {
          expect(badUrlExpense.error.code).toBe("VALIDATION_ERROR");
        }

        const expKey = globalThis.crypto.randomUUID();
        const expRes = await recordExpenseAction({
          idempotencyKey: expKey,
          title: `KSEB Bill ${runTag}`,
          category: "Electricity/Water",
          fundCategoryCode: "MASJID_MAINTENANCE",
          amountPaise: 42_500,
          paymentMethod: "UPI",
          referenceNo: `KSEB-${runTag}`,
          expenseDate: todayIst,
          billAttachmentKey: `expenses/2026/${runTag}-bill.pdf`,
          description: "Live PG18 test expense voucher",
        });
        expect(expRes.ok).toBe(true);
        if (!expRes.ok) {
          return;
        }
        expect(expRes.data.deduplicated).toBe(false);
        expect(expRes.data.voucherNo).toBeGreaterThan(0);
        createdExpenseIds.push(expRes.data.id);

        // Retry same expense idempotencyKey -> deduplicated
        const expRetry = await recordExpenseAction({
          idempotencyKey: expKey,
          title: `KSEB Bill ${runTag}`,
          category: "Electricity/Water",
          amountPaise: 42_500,
          paymentMethod: "UPI",
          expenseDate: todayIst,
        });
        expect(expRetry.ok).toBe(true);
        if (expRetry.ok) {
          expect(expRetry.data.deduplicated).toBe(true);
          expect(expRetry.data.id).toBe(expRes.data.id);
        }

        // Void expense
        const voidExpRes = await voidExpenseAction({
          expenseId: expRes.data.id,
          voidReason: "Duplicate utility bill uploaded in error",
        });
        expect(voidExpRes.ok).toBe(true);

        const [preservedExp] = await db
          .select()
          .from(expenses)
          .where(eq(expenses.id, expRes.data.id));
        expect(preservedExp).toBeDefined();
        expect(preservedExp.status).toBe("VOIDED");

        const expVoidAudits = await db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.entityType, "expense"),
              eq(auditLogs.entityId, String(expRes.data.id)),
              eq(auditLogs.action, "EXPENSE_VOIDED"),
            ),
          );
        expect(expVoidAudits).toHaveLength(1);
        expect(
          (expVoidAudits[0].beforeState as Record<string, unknown>)?.status,
        ).toBe("POSTED");
        expect(
          (expVoidAudits[0].afterState as Record<string, unknown>)?.status,
        ).toBe("VOIDED");

        // 5c) Upsert Opening Balance (insert + update same key + audit_logs)
        const testAnchorDate = "2024-04-01";
        const obCreate = await upsertOpeningBalanceAction({
          asOfDate: testAnchorDate,
          paymentMethod: "CHEQUE",
          fundCategoryCode: "ZAKAT",
          balancePaise: 500_000,
          notes: `Initial test anchor ${runTag}`,
        });
        expect(obCreate.ok).toBe(true);
        if (!obCreate.ok) {
          return;
        }
        createdOpeningBalanceIds.push(obCreate.data.id);
        expect(obCreate.data.balancePaise).toBe(500_000);

        const obUpdate = await upsertOpeningBalanceAction({
          asOfDate: testAnchorDate,
          paymentMethod: "CHEQUE",
          fundCategoryCode: "ZAKAT",
          balancePaise: 750_000,
          notes: `Updated test anchor ${runTag}`,
        });
        expect(obUpdate.ok).toBe(true);
        if (obUpdate.ok) {
          expect(obUpdate.data.id).toBe(obCreate.data.id);
          expect(obUpdate.data.balancePaise).toBe(750_000);
        }

        const obAudits = await db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.entityType, "opening_balance"),
              eq(auditLogs.entityId, String(obCreate.data.id)),
              eq(auditLogs.action, "OPENING_BALANCE_SET"),
            ),
          );
        expect(obAudits.length).toBeGreaterThanOrEqual(2);
      },
      30_000,
    );
  },
);
