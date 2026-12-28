import { readFileSync } from "node:fs";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool, createDbPool, db, isLocalHostUrl } from "@/db";
import * as schemaModule from "@/db/schema";
import {
  auditLogs,
  households,
  memberFeeSchedules,
  members,
  receiptAllocations,
  receipts,
  sessions,
  users,
} from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { getCurrentIstDateString, getCurrentIstYearMonth } from "@/lib/dates";
import { FatalSecurityError, assertSecureRuntimeEnv } from "@/lib/env";
import { neutralizeFormulaCell } from "@/lib/excel-export";
import {
  buildSafeWhatsAppReceiptUrl,
  getReceiptDetailSchema,
  recordExpenseSchema,
} from "@/lib/ledger-validation";
import { ALL_ROLES, RBAC_PERMISSIONS, type Role } from "@/lib/rbac";
import { setSessionDependenciesForTesting } from "@/lib/session";
import { neutralizeCsvCell } from "../../scripts/migrate-v1-to-v2";

// Mock ONLY Next.js cache revalidation (no-op in Vitest). ZERO DB or SQL mocks!
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Load ONLY local-only `.env.local` if TEST_DATABASE_URL was not already supplied.
// NEVER reads `.env` (production Supabase).
if (!process.env.TEST_DATABASE_URL) {
  loadDotenv({ path: ".env.local" });
}

import { recordExpenseAction } from "@/actions/expense.actions";
import {
  getReceiptDetailAction,
  recordReceiptAction,
} from "@/actions/receipt.actions";
import {
  getDuesRegisterAction,
  getReceiptForOfficialViewAction,
} from "@/actions/report.actions";
import { globalSearchAction } from "@/actions/search.actions";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim() || "";
const TEST_DB_ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL?.trim() || TEST_DB_URL;
const HAS_LIVE_LOCAL_TEST_DB =
  TEST_DB_URL.length > 0 && isLocalHostUrl(TEST_DB_URL);

// ============================================================================
// PART A: STATIC & UNIT OWASP TOP 10 / API TOP 10 REGRESSION INVARIANTS
// ============================================================================

describe("OWASP Top 10 & API Top 10 Regression Suite (Static & Unit)", () => {
  it("RBAC Sync: RBAC_PERMISSIONS['reports.dues'] includes COLLECTOR and matches ALL_ROLES", () => {
    expect(RBAC_PERMISSIONS["reports.dues"]).toContain("COLLECTOR");
    expect([...RBAC_PERMISSIONS["reports.dues"]].sort()).toEqual(
      [...ALL_ROLES].sort(),
    );
  });

  it("A03 / Injection: getReceiptDetailSchema strictly rejects 0, negatives, floats, NaN, and SQLi strings", () => {
    expect(getReceiptDetailSchema.safeParse({ receiptId: 42 }).success).toBe(
      true,
    );

    const invalidInputs: unknown[] = [
      0,
      -5,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "1; DROP TABLE receipts",
      "42",
      null,
      undefined,
    ];

    for (const badId of invalidInputs) {
      expect(
        getReceiptDetailSchema.safeParse({ receiptId: badId }).success,
      ).toBe(false);
    }
  });

  it("API3 / Path Traversal: recordExpenseSchema blocks traversal and external URLs in billAttachmentKey", () => {
    const todayIst = getCurrentIstDateString();
    for (const badKey of [
      "../.env",
      "expenses/../../.env.local",
      "https://evil.test/bill.pdf",
      "http://evil.test/bill.pdf",
      "//evil.test/bill.pdf",
      "/etc/passwd",
    ]) {
      const res = recordExpenseSchema.safeParse({
        idempotencyKey: globalThis.crypto.randomUUID(),
        title: "OWASP Traversal Probe",
        category: "Misc",
        amountPaise: 50_000,
        paymentMethod: "CASH",
        expenseDate: todayIst,
        billAttachmentKey: badKey,
      });
      expect(res.success).toBe(false);
    }
  });

  it("A03 / CWE-1236: Formula neutralization prefixes single quote on spreadsheet injection payloads", () => {
    const payloads = [
      "=CMD|'/C calc'!A0",
      "+1+1",
      "-2+3",
      "@SUM(A1)",
    ];
    for (const payload of payloads) {
      expect(neutralizeFormulaCell(payload)).toBe(`'${payload}`);
      expect(neutralizeCsvCell(payload)).toBe(`'${payload}`);
    }
  });

  it("A02 / A05 Misconfiguration: NODE_TLS_REJECT_UNAUTHORIZED=0 throws FatalSecurityError", () => {
    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
    ).toThrow(FatalSecurityError);
  });

  it("A05 Security Headers: next.config.ts enforces poweredByHeader: false, CSP, HSTS, X-Frame-Options, nosniff, no-referrer", () => {
    const configPath = path.resolve(process.cwd(), "next.config.ts");
    const content = readFileSync(configPath, "utf8");

    expect(content).toMatch(/poweredByHeader\s*:\s*false/);
    expect(content).toContain("Content-Security-Policy");
    expect(content).toContain("Strict-Transport-Security");
    expect(content).toContain("X-Frame-Options");
    expect(content).toContain("DENY");
    expect(content).toContain("X-Content-Type-Options");
    expect(content).toContain("nosniff");
    expect(content).toContain("Referrer-Policy");
    expect(content).toContain("no-referrer");
  });

  it("Open Redirect / WhatsApp Link Safety: buildSafeWhatsAppReceiptUrl emits strictly https://wa.me/91... with zero internal URLs or javascript: URIs", () => {
    const url = buildSafeWhatsAppReceiptUrl({
      phoneE164: "+919847011223",
      hasWhatsAppConsent: true,
      receiptNo: 3999,
      bookNo: 80,
      pageNo: 49,
      memberName: "Member javascript:alert(1) https://evil.test/dashboard",
      totalPaise: 50_000,
      paidDate: "2026-03-15",
      paymentMethod: "UPI",
      mahalluName: "Mahallu http://localhost:3000/receipts/3999",
    });

    expect(url).not.toBeNull();
    expect(url!.startsWith("https://wa.me/919847011223?text=")).toBe(true);

    const decoded = decodeURIComponent(url!.split("?text=")[1] ?? "");
    expect(decoded.toLowerCase()).not.toContain("http://");
    expect(decoded.toLowerCase()).not.toContain("https://");
    expect(decoded.toLowerCase()).not.toContain("localhost");
    expect(decoded.toLowerCase()).not.toContain("/dashboard");
    expect(decoded.toLowerCase()).not.toContain("/receipts");
    expect(url!.toLowerCase().startsWith("javascript:")).toBe(false);

    expect(
      buildSafeWhatsAppReceiptUrl({
        phoneE164: "+919847011223",
        hasWhatsAppConsent: false,
        receiptNo: 3999,
        bookNo: 80,
        pageNo: 49,
        memberName: "No Consent Member",
        totalPaise: 50_000,
        paidDate: "2026-03-15",
        paymentMethod: "CASH",
        mahalluName: "Mahallu",
      }),
    ).toBeNull();
  });
});

// ============================================================================
// PART B: LIVE PG18 OWASP BOLA, RBAC, ZOD & BUSINESS-LOGIC TAMPERING SUITE
// Runs against TEST_DATABASE_URL as least-privilege `mahallu_app` role.
// ============================================================================

describe.skipIf(!HAS_LIVE_LOCAL_TEST_DB)(
  "OWASP Live PG18 BOLA, RBAC & Validation Regression Suite (mahallu_app)",
  () => {
    const runTag = `owasp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    interface ActorSlot {
      id: string;
      sessionId: string;
      role: Role;
      collectorCode: string | null;
    }

    const actors: Record<
      "COLLECTOR_A" | "COLLECTOR_B" | "TREASURER" | "AUDITOR" | "PRESIDENT_ADMIN",
      ActorSlot
    > = {
      COLLECTOR_A: {
        id: `${runTag}-col-a`,
        sessionId: `${runTag}-sess-col-a`,
        role: "COLLECTOR",
        collectorCode: `CA-${runTag}`,
      },
      COLLECTOR_B: {
        id: `${runTag}-col-b`,
        sessionId: `${runTag}-sess-col-b`,
        role: "COLLECTOR",
        collectorCode: `CB-${runTag}`,
      },
      TREASURER: {
        id: `${runTag}-tr`,
        sessionId: `${runTag}-sess-tr`,
        role: "TREASURER",
        collectorCode: null,
      },
      AUDITOR: {
        id: `${runTag}-aud`,
        sessionId: `${runTag}-sess-aud`,
        role: "AUDITOR",
        collectorCode: null,
      },
      PRESIDENT_ADMIN: {
        id: `${runTag}-pa`,
        sessionId: `${runTag}-sess-pa`,
        role: "PRESIDENT_ADMIN",
        collectorCode: null,
      },
    };

    let currentActor: ActorSlot | null = null;
    let adminPool: ReturnType<typeof createDbPool> | null = null;
    let adminDb: ReturnType<typeof drizzle<typeof schemaModule>> | null = null;

    let householdId = 0;
    let memberId = 0;
    let collectorAReceiptId = 0;

    const todayIst = getCurrentIstDateString();
    const currentYm = getCurrentIstYearMonth();
    const currentMonthStart = `${String(currentYm.year).padStart(4, "0")}-${String(currentYm.month).padStart(2, "0")}-01`;

    function actAs(slot: ActorSlot | null): void {
      currentActor = slot;
    }

    beforeAll(async () => {
      await closePool();
      process.env.DATABASE_URL = TEST_DB_URL;

      adminPool = createDbPool(TEST_DB_ADMIN_URL);
      adminDb = drizzle(adminPool, { schema: schemaModule });

      await seedCoreData(adminDb);

      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
      for (const slot of Object.values(actors)) {
        const uname = slot.id.replace(/-/g, "_");
        await adminDb.insert(users).values({
          id: slot.id,
          name: `OWASP ${slot.id}`,
          email: `${slot.id}@mahallu.test`,
          emailVerified: true,
          username: uname,
          displayUsername: uname,
          role: slot.role,
          collectorCode: slot.collectorCode,
          isActive: true,
          banned: false,
        });

        await adminDb.insert(sessions).values({
          id: slot.sessionId,
          userId: slot.id,
          token: `tok-${slot.sessionId}`,
          expiresAt,
        });
      }

      const [hh] = await adminDb
        .insert(households)
        .values({
          wardNo: "WO",
          houseNo: `HO-${runTag}`,
          houseNameEn: `OWASP House ${runTag}`,
          createdBy: actors.PRESIDENT_ADMIN.id,
        })
        .returning({ id: households.id });
      householdId = hh.id;

      const [member] = await adminDb
        .insert(members)
        .values({
          householdId,
          memberCode: `OW-${runTag}`,
          nameEn: `OWASP Member ${runTag}`,
          phoneE164: "+919000991234",
          currentMonthlyPaise: 25_000n,
          status: "ACTIVE",
          joinedDate: currentMonthStart,
          createdBy: actors.PRESIDENT_ADMIN.id,
        })
        .returning({ id: members.id });
      memberId = member.id;

      await adminDb.insert(memberFeeSchedules).values({
        memberId,
        monthlyAmountPaise: 25_000n,
        effectiveFrom: currentMonthStart,
        effectiveTo: null,
        createdBy: actors.PRESIDENT_ADMIN.id,
      });

      setSessionDependenciesForTesting({
        async getRawSession() {
          if (!currentActor) {
            return null;
          }
          return {
            session: { id: currentActor.sessionId, userId: currentActor.id },
            user: { id: currentActor.id },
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
          return "198.51.100.42";
        },
      });

      // Create Collector A's receipt via real server action (also verifies server-side total computation!)
      actAs(actors.COLLECTOR_A);
      const created = await recordReceiptAction({
        idempotencyKey: globalThis.crypto.randomUUID(),
        memberId,
        paymentMethod: "CASH",
        paidDate: todayIst,
        // Tampered client field MUST be ignored; server computes total from allocations
        totalAmountPaise: 1,
        allocations: [
          {
            fundCategoryCode: "MONTHLY_VARI",
            billingYear: currentYm.year,
            billingMonth: currentYm.month,
            amountPaise: 15_000,
          },
        ],
      });
      if (!created.ok) {
        throw new Error(
          `Failed to seed Collector A receipt: ${created.error.code} ${created.error.message}`,
        );
      }
      expect(created.data.totalAmountPaise).toBe(15_000);
      collectorAReceiptId = created.data.id;
    }, 30_000);

    afterAll(async () => {
      setSessionDependenciesForTesting(null);

      if (adminDb) {
        const actorIds = Object.values(actors).map((a) => a.id);
        await adminDb
          .delete(auditLogs)
          .where(inArray(auditLogs.actorUserId, actorIds));

        if (memberId > 0) {
          const memberReceipts = await adminDb
            .select({ id: receipts.id })
            .from(receipts)
            .where(eq(receipts.memberId, memberId));
          if (memberReceipts.length > 0) {
            const rIds = memberReceipts.map((r) => r.id);
            await adminDb
              .delete(receiptAllocations)
              .where(inArray(receiptAllocations.receiptId, rIds));
            await adminDb.delete(receipts).where(inArray(receipts.id, rIds));
          }

          await adminDb
            .delete(memberFeeSchedules)
            .where(eq(memberFeeSchedules.memberId, memberId));
          await adminDb.delete(members).where(eq(members.id, memberId));
        }

        if (householdId > 0) {
          await adminDb
            .delete(households)
            .where(eq(households.id, householdId));
        }

        await adminDb
          .delete(sessions)
          .where(inArray(sessions.userId, actorIds));
        await adminDb.delete(users).where(inArray(users.id, actorIds));
      }

      await closePool();
      if (adminPool) {
        await adminPool.end();
      }
    }, 30_000);

    it("A01 / API1 BOLA: enforces Collector read-by-ID ownership on getReceiptDetailAction and getReceiptForOfficialViewAction", async () => {
      // 1. Unauthenticated -> UNAUTHORIZED
      actAs(null);
      const unauthDetail = await getReceiptDetailAction(collectorAReceiptId);
      expect(unauthDetail.ok).toBe(false);
      if (!unauthDetail.ok) expect(unauthDetail.error.code).toBe("UNAUTHORIZED");

      const unauthOfficial = await getReceiptForOfficialViewAction({
        receiptId: collectorAReceiptId,
      });
      expect(unauthOfficial.ok).toBe(false);
      if (!unauthOfficial.ok) {
        expect(unauthOfficial.error.code).toBe("UNAUTHORIZED");
      }

      // 2. Collector A (owner) -> ALLOWED
      actAs(actors.COLLECTOR_A);
      const ownerDetail = await getReceiptDetailAction(collectorAReceiptId);
      expect(ownerDetail.ok).toBe(true);

      const ownerOfficial = await getReceiptForOfficialViewAction({
        receiptId: collectorAReceiptId,
      });
      expect(ownerOfficial.ok).toBe(true);

      // 3. Collector B (non-owner) -> FORBIDDEN on both endpoints
      actAs(actors.COLLECTOR_B);
      const otherDetail = await getReceiptDetailAction(collectorAReceiptId);
      expect(otherDetail.ok).toBe(false);
      if (!otherDetail.ok) expect(otherDetail.error.code).toBe("FORBIDDEN");

      const otherOfficial = await getReceiptForOfficialViewAction({
        receiptId: collectorAReceiptId,
      });
      expect(otherOfficial.ok).toBe(false);
      if (!otherOfficial.ok) {
        expect(otherOfficial.error.code).toBe("FORBIDDEN");
      }

      // 4. Treasurer, Auditor, President Admin -> ALLOWED
      for (const privileged of [
        actors.TREASURER,
        actors.AUDITOR,
        actors.PRESIDENT_ADMIN,
      ]) {
        actAs(privileged);
        const privDetail = await getReceiptDetailAction(collectorAReceiptId);
        expect(privDetail.ok).toBe(true);

        const privOfficial = await getReceiptForOfficialViewAction({
          receiptId: collectorAReceiptId,
        });
        expect(privOfficial.ok).toBe(true);
      }
    });

    it("RBAC Dues Sync: getDuesRegisterAction succeeds for COLLECTOR", async () => {
      actAs(actors.COLLECTOR_B);
      const dues = await getDuesRegisterAction({
        year: currentYm.year,
        month: currentYm.month,
        wardNo: "WO",
      });
      expect(dues.ok).toBe(true);
    });

    it("A03 Validation: getReceiptDetailAction rejects invalid runtime IDs with VALIDATION_ERROR", async () => {
      actAs(actors.COLLECTOR_A);
      const invalidIds: unknown[] = [
        0,
        -5,
        1.5,
        Number.NaN,
        "1; DROP TABLE receipts",
      ];

      for (const badId of invalidIds) {
        const res = await getReceiptDetailAction(badId as number);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.code).toBe("VALIDATION_ERROR");
        }
      }
    });

    it("API3 Business Logic Tampering: rejects overpayment and blocks expense path traversal", async () => {
      // Member monthly due is ₹250 (25,000p); ₹150 (15,000p) already paid -> remaining ₹100 (10,000p).
      // Attempting to pay ₹200 (20,000p) must fail with CONFLICT.
      actAs(actors.COLLECTOR_A);
      const overpay = await recordReceiptAction({
        idempotencyKey: globalThis.crypto.randomUUID(),
        memberId,
        paymentMethod: "CASH",
        paidDate: todayIst,
        allocations: [
          {
            fundCategoryCode: "MONTHLY_VARI",
            billingYear: currentYm.year,
            billingMonth: currentYm.month,
            amountPaise: 20_000,
          },
        ],
      });
      expect(overpay.ok).toBe(false);
      if (!overpay.ok) {
        expect(overpay.error.code).toBe("CONFLICT");
      }

      // Expense billAttachmentKey path traversal / external URL rejected by server action
      actAs(actors.TREASURER);
      for (const badKey of ["../.env", "https://evil.test/bill.pdf"]) {
        const expRes = await recordExpenseAction({
          idempotencyKey: globalThis.crypto.randomUUID(),
          title: "Traversal Attempt Expense",
          category: "Misc",
          amountPaise: 50_000,
          paymentMethod: "CASH",
          expenseDate: todayIst,
          billAttachmentKey: badKey,
        });
        expect(expRes.ok).toBe(false);
        if (!expRes.ok) {
          expect(expRes.error.code).toBe("VALIDATION_ERROR");
        }
      }
    });

    it("A01 / DPDP: globalSearchAction enforces auth, Collector receipt scoping, and phone masking", async () => {
      // Unauthenticated -> UNAUTHORIZED
      actAs(null);
      const unauthSearch = await globalSearchAction({ query: runTag });
      expect(unauthSearch.ok).toBe(false);
      if (!unauthSearch.ok) {
        expect(unauthSearch.error.code).toBe("UNAUTHORIZED");
      }

      // Collector A -> sees own receipt and strictly masked member phone (never raw digits)
      actAs(actors.COLLECTOR_A);
      const ownerSearch = await globalSearchAction({ query: runTag });
      expect(ownerSearch.ok).toBe(true);
      if (ownerSearch.ok) {
        expect(
          ownerSearch.data.receipts.some((r) => r.id === collectorAReceiptId),
        ).toBe(true);
        const foundMember = ownerSearch.data.members.find(
          (m) => m.id === memberId,
        );
        expect(foundMember).toBeDefined();
        expect(foundMember?.phoneMasked).toBeTruthy();
        expect(foundMember?.phoneMasked).not.toContain("9000991234");
        expect(foundMember?.phoneMasked).toContain("•••");
        expect(foundMember?.phoneMasked).toMatch(/34$/);
      }

      // Collector B -> MUST NOT see Collector A's receipt in global search
      actAs(actors.COLLECTOR_B);
      const otherSearch = await globalSearchAction({ query: runTag });
      expect(otherSearch.ok).toBe(true);
      if (otherSearch.ok) {
        expect(
          otherSearch.data.receipts.some((r) => r.id === collectorAReceiptId),
        ).toBe(false);
      }
    });
  },
);
