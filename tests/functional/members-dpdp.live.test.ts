import { eq, inArray, sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Route Drizzle singleton strictly to isolated TEST_DATABASE_URL (`mahallu_app` on `mahallu_fund_test`)
const testDbUrl = process.env.TEST_DATABASE_URL;
const testAdminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const originalDatabaseUrl = process.env.DATABASE_URL;

if (testDbUrl) {
  process.env.DATABASE_URL = testDbUrl;
}

import {
  anonymizeMemberPiiAction,
  archiveMemberAction,
  createHouseholdAndMemberAction,
  getMemberLedgerAction,
  listMembersAction,
  updateMemberAction,
  updateMemberConsentAction,
} from "@/actions/member.actions";
import {
  getOrgSettingsAction,
  getPublicPrivacyNoticeData,
  updateOrgSettingsAction,
} from "@/actions/org.actions";
import { closePool, db } from "@/db";
import {
  auditLogs,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  organizationSettings,
  receiptAllocations,
  receipts,
  sessions,
  users,
} from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { getCurrentIstYearMonth } from "@/lib/dates";
import {
  anonymizeMemberPiiSchema,
  createHouseholdAndMemberSchema,
  getFirstOfMonthDate,
  getLastDayOfPreviousMonth,
  listMembersSchema,
  maskPhoneE164,
  normalizeIndianPhoneE164,
  updateOrgSettingsSchema,
} from "@/lib/member-validation";
import { setSessionDependenciesForTesting } from "@/lib/session";

function addMonths(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number; monthStart: string } {
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return {
    year: nextYear,
    month: nextMonth,
    monthStart: `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`,
  };
}

// ============================================================================
// 1. PURE UNIT TESTS (Phone Normalization, Masking, Date Math, Zod Schemas)
// ============================================================================

describe("Member Validation, Indian Phone Normalization & DPDP Schema Rules", () => {
  it("normalizes 10-digit, 0-prefixed, 91-prefixed, and +91-prefixed Indian mobiles to strict E.164", () => {
    expect(normalizeIndianPhoneE164("9847012345")).toBe("+919847012345");
    expect(normalizeIndianPhoneE164("09847012345")).toBe("+919847012345");
    expect(normalizeIndianPhoneE164("919847012345")).toBe("+919847012345");
    expect(normalizeIndianPhoneE164("+919847012345")).toBe("+919847012345");
    expect(normalizeIndianPhoneE164("+91 98470-12345")).toBe("+919847012345");
    expect(normalizeIndianPhoneE164("0 60000 12345")).toBe("+916000012345");
    expect(normalizeIndianPhoneE164("")).toBeNull();
    expect(normalizeIndianPhoneE164("   ")).toBeNull();
    expect(normalizeIndianPhoneE164(null)).toBeNull();
    expect(normalizeIndianPhoneE164(undefined)).toBeNull();

    expect(() => normalizeIndianPhoneE164("5847012345")).toThrow();
    expect(() => normalizeIndianPhoneE164("984701234")).toThrow();
    expect(() => normalizeIndianPhoneE164("+14155551234")).toThrow();
    expect(() => normalizeIndianPhoneE164("not-a-phone")).toThrow();
  });

  it("masks Indian E.164 phones cleanly for bulk list views", () => {
    expect(maskPhoneE164("+919847012345")).toBe("+91 98470 •••45");
    expect(maskPhoneE164("9847012345")).toBe("+91 98470 •••45");
    expect(maskPhoneE164(null)).toBeNull();
    expect(maskPhoneE164("")).toBeNull();
  });

  it("computes leap-year-aware prior-month closing dates and 1st-of-month truncation", () => {
    expect(getFirstOfMonthDate("2025-10-19")).toBe("2025-10-01");
    expect(getLastDayOfPreviousMonth("2026-01-01")).toBe("2025-12-31");
    expect(getLastDayOfPreviousMonth("2024-03-01")).toBe("2024-02-29");
    expect(getLastDayOfPreviousMonth("2025-03-01")).toBe("2025-02-28");
    expect(getLastDayOfPreviousMonth("2026-05-01")).toBe("2026-04-30");
  });

  it("enforces DPDP Sec 9 adult attestation, CORE_LEDGER consent, pageSize <= 100 cap, and strict ANONYMIZE confirmation", () => {
    const missingAdult = createHouseholdAndMemberSchema.safeParse({
      houseNameEn: "Palm House",
      nameEn: "Test Adult",
      monthlyRupees: 250,
      joinedDate: "2026-01-01",
      isAdultAttested: false,
      consents: ["CORE_LEDGER"],
    });
    expect(missingAdult.success).toBe(false);

    const missingCoreConsent = createHouseholdAndMemberSchema.safeParse({
      houseNameEn: "Palm House",
      nameEn: "Test Adult",
      monthlyRupees: 250,
      joinedDate: "2026-01-01",
      isAdultAttested: true,
      consents: ["WHATSAPP_RECEIPTS"],
    });
    expect(missingCoreConsent.success).toBe(false);

    const oversizedPage = listMembersSchema.safeParse({
      page: 1,
      pageSize: 101,
    });
    expect(oversizedPage.success).toBe(false);

    const badConfirm = anonymizeMemberPiiSchema.safeParse({
      memberId: 1,
      confirmationText: "DELETE",
      reason: "Written request received by Secretary",
    });
    expect(badConfirm.success).toBe(false);

    const invalidBookSize = updateOrgSettingsSchema.safeParse({
      mahalluNameEn: "Test Mahallu",
      mahalluNameMl: "ടെസ്റ്റ് മഹല്ല്",
      addressEn: "Kozhikode, Kerala 673001",
      addressMl: "കോഴിക്കോട്, കേരളം",
      receiptBookSize: 9,
      grievanceOfficerName: "Secretary",
      grievanceOfficerContact: "sec@mahallu.test",
      privacyPolicyVersion: "1.0",
    });
    expect(invalidBookSize.success).toBe(false);
  });
});

// ============================================================================
// 2. UNMOCKED LIVE PG18 INTEGRATION SUITE (mahallu_app + RLS)
// ============================================================================

describe.skipIf(!testDbUrl)(
  "Live PostgreSQL 18 Households, Members, Effective-Dated Fees & DPDP Compliance Suite",
  () => {
    const suffix = globalThis.crypto.randomUUID().slice(0, 8);
    const paId = `p2-pa-${suffix}`;
    const secId = `p2-sec-${suffix}`;
    const trId = `p2-tr-${suffix}`;
    const colId = `p2-col-${suffix}`;
    const audId = `p2-aud-${suffix}`;
    const testUserIds = [paId, secId, trId, colId, audId];

    const sessByRole = {
      PRESIDENT_ADMIN: `p2-sess-pa-${suffix}`,
      SECRETARY: `p2-sess-sec-${suffix}`,
      TREASURER: `p2-sess-tr-${suffix}`,
      COLLECTOR: `p2-sess-col-${suffix}`,
      AUDITOR: `p2-sess-aud-${suffix}`,
    } as const;

    const createdHouseholdIds: number[] = [];
    const createdMemberIds: number[] = [];
    let fundIds: Record<string, number> = {};
    let originalOrgRow: typeof organizationSettings.$inferSelect | null = null;

    const wireLiveSession = (uid: string | null, sid: string | null) => {
      setSessionDependenciesForTesting({
        async getRawSession() {
          if (!uid || !sid) return null;
          return { session: { id: sid, userId: uid }, user: { id: uid } };
        },
        async findUserById(id: string) {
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
            .where(eq(users.id, id))
            .limit(1);
          return rows[0] ?? null;
        },
        async findSessionById(id: string) {
          const rows = await db
            .select({
              id: sessions.id,
              userId: sessions.userId,
              expiresAt: sessions.expiresAt,
            })
            .from(sessions)
            .where(eq(sessions.id, id))
            .limit(1);
          return rows[0] ?? null;
        },
      });
    };

    beforeAll(async () => {
      const seeded = await seedCoreData(db);
      fundIds = seeded.fundCategoryByCode;

      const existingOrg = await db
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.id, 1))
        .limit(1);
      originalOrgRow = existingOrg[0] ?? null;

      const now = new Date();
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);

      await db.insert(users).values([
        {
          id: paId,
          name: "P2 Test President",
          email: `p2.pa.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `p2.pa.${suffix}`,
          displayUsername: `p2.pa.${suffix}`,
          role: "PRESIDENT_ADMIN",
          banned: false,
          twoFactorEnabled: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: secId,
          name: "P2 Test Secretary",
          email: `p2.sec.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `p2.sec.${suffix}`,
          displayUsername: `p2.sec.${suffix}`,
          role: "SECRETARY",
          banned: false,
          twoFactorEnabled: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: trId,
          name: "P2 Test Treasurer",
          email: `p2.tr.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `p2.tr.${suffix}`,
          displayUsername: `p2.tr.${suffix}`,
          role: "TREASURER",
          banned: false,
          twoFactorEnabled: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: colId,
          name: "P2 Test Collector",
          email: `p2.col.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `p2.col.${suffix}`,
          displayUsername: `p2.col.${suffix}`,
          role: "COLLECTOR",
          collectorCode: `P2C-${suffix.slice(0, 4).toUpperCase()}`,
          banned: false,
          twoFactorEnabled: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: audId,
          name: "P2 Test Auditor",
          email: `p2.aud.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `p2.aud.${suffix}`,
          displayUsername: `p2.aud.${suffix}`,
          role: "AUDITOR",
          banned: false,
          twoFactorEnabled: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      await db.insert(sessions).values([
        {
          id: sessByRole.PRESIDENT_ADMIN,
          userId: paId,
          token: `tok-pa-${suffix}`,
          expiresAt,
        },
        {
          id: sessByRole.SECRETARY,
          userId: secId,
          token: `tok-sec-${suffix}`,
          expiresAt,
        },
        {
          id: sessByRole.TREASURER,
          userId: trId,
          token: `tok-tr-${suffix}`,
          expiresAt,
        },
        {
          id: sessByRole.COLLECTOR,
          userId: colId,
          token: `tok-col-${suffix}`,
          expiresAt,
        },
        {
          id: sessByRole.AUDITOR,
          userId: audId,
          token: `tok-aud-${suffix}`,
          expiresAt,
        },
      ]);
    }, 30_000);

    afterAll(async () => {
      setSessionDependenciesForTesting(null);
      await closePool();

      if (testAdminUrl) {
        const adminPool = new Pool({ connectionString: testAdminUrl });
        try {
          // Restore singleton organization_settings so test mutations never pollute shared DB
          if (originalOrgRow) {
            await adminPool.query(
              `UPDATE organization_settings
               SET mahallu_name_en = $1,
                   mahallu_name_ml = $2,
                   address_en = $3,
                   address_ml = $4,
                   registration_no = $5,
                   receipt_book_size = $6,
                   upi_vpa = $7,
                   upi_payee_name = $8,
                   grievance_officer_name = $9,
                   grievance_officer_contact = $10,
                   privacy_policy_version = $11,
                   updated_by_user_id = $12,
                   updated_at = $13
               WHERE id = 1`,
              [
                originalOrgRow.mahalluNameEn,
                originalOrgRow.mahalluNameMl,
                originalOrgRow.addressEn,
                originalOrgRow.addressMl,
                originalOrgRow.registrationNo,
                originalOrgRow.receiptBookSize,
                originalOrgRow.upiVpa,
                originalOrgRow.upiPayeeName,
                originalOrgRow.grievanceOfficerName,
                originalOrgRow.grievanceOfficerContact,
                originalOrgRow.privacyPolicyVersion,
                originalOrgRow.updatedByUserId,
                originalOrgRow.updatedAt,
              ],
            );
          } else {
            await adminPool.query(
              `UPDATE organization_settings SET updated_by_user_id = NULL WHERE updated_by_user_id = ANY($1::text[])`,
              [testUserIds],
            );
          }

          if (createdMemberIds.length > 0) {
            await adminPool.query(
              `DELETE FROM receipt_allocations WHERE member_id = ANY($1::bigint[])`,
              [createdMemberIds],
            );
            await adminPool.query(
              `DELETE FROM receipts WHERE member_id = ANY($1::bigint[])`,
              [createdMemberIds],
            );
            await adminPool.query(
              `DELETE FROM member_consents WHERE member_id = ANY($1::bigint[])`,
              [createdMemberIds],
            );
            await adminPool.query(
              `DELETE FROM member_fee_schedules WHERE member_id = ANY($1::bigint[])`,
              [createdMemberIds],
            );
            await adminPool.query(
              `DELETE FROM members WHERE id = ANY($1::bigint[])`,
              [createdMemberIds],
            );
          }

          if (createdHouseholdIds.length > 0) {
            await adminPool.query(
              `DELETE FROM households WHERE id = ANY($1::bigint[])`,
              [createdHouseholdIds],
            );
          }

          await adminPool.query(
            `DELETE FROM audit_logs WHERE actor_user_id = ANY($1::text[])`,
            [testUserIds],
          );
          await adminPool.query(
            `DELETE FROM users WHERE id = ANY($1::text[])`,
            [testUserIds],
          );
        } finally {
          await adminPool.end();
        }
      }

      if (originalDatabaseUrl !== undefined) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }, 30_000);

    it(
      "(1) enforces 401 unauthenticated and 403 RBAC matrix across members, DPDP, and org settings actions",
      async () => {
        // 1A. Unauthenticated -> 401 UNAUTHORIZED everywhere
        wireLiveSession(null, null);

        const unauthChecks = await Promise.all([
          getOrgSettingsAction(),
          updateOrgSettingsAction({}),
          createHouseholdAndMemberAction({}),
          updateMemberAction({}),
          archiveMemberAction({}),
          anonymizeMemberPiiAction({}),
          listMembersAction({}),
          getMemberLedgerAction({ memberId: 1 }),
          updateMemberConsentAction({}),
        ]);
        for (const res of unauthChecks) {
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.code).toBe("UNAUTHORIZED");
          }
        }

        // 1B. COLLECTOR and AUDITOR -> 403 FORBIDDEN on all write/settings mutations
        for (const [uid, sid] of [
          [colId, sessByRole.COLLECTOR],
          [audId, sessByRole.AUDITOR],
        ] as const) {
          wireLiveSession(uid, sid);

          const forbiddenResults = await Promise.all([
            createHouseholdAndMemberAction({
              houseNameEn: "Denied House",
              nameEn: "Denied Member",
              monthlyRupees: 250,
              joinedDate: "2026-01-01",
              isAdultAttested: true,
              consents: ["CORE_LEDGER"],
            }),
            updateMemberAction({
              memberId: 1,
              nameEn: "Denied Update",
            }),
            archiveMemberAction({
              memberId: 1,
              status: "INACTIVE",
              reason: "Should be denied by RBAC",
            }),
            anonymizeMemberPiiAction({
              memberId: 1,
              confirmationText: "ANONYMIZE",
              reason: "Should be denied by RBAC for non-PA",
            }),
            updateMemberConsentAction({
              memberId: 1,
              purpose: "WHATSAPP_RECEIPTS",
              granted: false,
            }),
            updateOrgSettingsAction({
              mahalluNameEn: "Unauthorized Org",
              mahalluNameMl: "അനുമതിയില്ലാത്ത മഹല്ല്",
              addressEn: "Kozhikode, Kerala",
              addressMl: "കോഴിക്കോട്, കേരളം",
              receiptBookSize: 50,
              grievanceOfficerName: "Officer",
              grievanceOfficerContact: "officer@test.org",
              privacyPolicyVersion: "1.1",
            }),
          ]);

          for (const res of forbiddenResults) {
            expect(res.ok).toBe(false);
            if (!res.ok) {
              expect(res.error.code).toBe("FORBIDDEN");
            }
          }

          // Read access (listMembersAction & getOrgSettingsAction) is allowed for ALL_ROLES
          const readSettings = await getOrgSettingsAction();
          expect(readSettings.ok).toBe(true);
        }

        // 1C. SECRETARY and TREASURER denied on PA-only anonymizeMemberPiiAction
        for (const [uid, sid] of [
          [secId, sessByRole.SECRETARY],
          [trId, sessByRole.TREASURER],
        ] as const) {
          wireLiveSession(uid, sid);
          const anonDenied = await anonymizeMemberPiiAction({
            memberId: 1,
            confirmationText: "ANONYMIZE",
            reason: "Only President / Admin can anonymize PII",
          });
          expect(anonDenied.ok).toBe(false);
          if (!anonDenied.ok) {
            expect(anonDenied.error.code).toBe("FORBIDDEN");
          }
        }

        // 1D. TREASURER denied on archiveMemberAction (PA/SEC only)
        wireLiveSession(trId, sessByRole.TREASURER);
        const trArchiveDenied = await archiveMemberAction({
          memberId: 1,
          status: "INACTIVE",
          reason: "Treasurer cannot soft-archive members",
        });
        expect(trArchiveDenied.ok).toBe(false);
        if (!trArchiveDenied.ok) {
          expect(trArchiveDenied.error.code).toBe("FORBIDDEN");
        }

        // 1E. SECRETARY updates organization_settings & public privacy helper exposes ONLY non-sensitive fields
        wireLiveSession(secId, sessByRole.SECRETARY);
        const orgUpdate = await updateOrgSettingsAction({
          mahalluNameEn: `P2 Test Jama-ath ${suffix}`,
          mahalluNameMl: `പി2 ടെസ്റ്റ് ജമാഅത്ത് ${suffix}`,
          addressEn: "Emerald Lane, Kozhikode, Kerala 673001",
          addressMl: "എമറാൾഡ് ലെയ്ൻ, കോഴിക്കോട്, കേരളം",
          registrationNo: `REG-${suffix}`,
          receiptBookSize: 100,
          upiVpa: "secretvpa@sbi",
          upiPayeeName: "P2 Jama-ath",
          grievanceOfficerName: `Officer ${suffix}`,
          grievanceOfficerContact: `dpdp.${suffix}@mahallu.test`,
          privacyPolicyVersion: "2.1",
        });
        expect(orgUpdate.ok).toBe(true);

        const publicNotice = await getPublicPrivacyNoticeData();
        expect(publicNotice.mahalluNameEn).toBe(`P2 Test Jama-ath ${suffix}`);
        expect(publicNotice.grievanceOfficerName).toBe(`Officer ${suffix}`);
        expect(publicNotice.privacyPolicyVersion).toBe("2.1");
        expect("upiVpa" in publicNotice).toBe(false);
        expect("receiptBookSize" in publicNotice).toBe(false);
      },
      30_000,
    );

    it(
      "(2, 3, 4 & 6) proves effective-dated fee raise preserves historical dues, advance payments stay visible, soft-archive & DPDP anonymization preserve 100% financial totals",
      async () => {
        wireLiveSession(secId, sessByRole.SECRETARY);

        const currentIst = getCurrentIstYearMonth();
        const joinPeriod = addMonths(currentIst.year, currentIst.month, -4);
        const monthPlus1 = addMonths(currentIst.year, currentIst.month, -3);
        const monthPlus2 = addMonths(currentIst.year, currentIst.month, -2);
        const feeRaisePeriod = addMonths(currentIst.year, currentIst.month, -1);
        const advancePeriod1 = addMonths(currentIst.year, currentIst.month, 2);
        const advancePeriod2 = addMonths(currentIst.year, currentIst.month, 3);

        // Step A: Create household + member via action (raw 10-digit phone normalized to +91)
        const createRes = await createHouseholdAndMemberAction({
          wardNo: `W-${suffix}`,
          houseNo: "42A",
          houseNameEn: `Alabaster House ${suffix}`,
          houseNameMl: `അലബാസ്റ്റർ ഹൗസ് ${suffix}`,
          address: "Masjid Road, Kerala",
          memberCode: `P2M-${suffix.toUpperCase()}`,
          nameEn: `Abdul Karim ${suffix}`,
          nameMl: `അബ്ദുൽ കരീം ${suffix}`,
          phoneE164: "9847011223",
          isHeadOfHousehold: true,
          isAdultAttested: true,
          monthlyRupees: 200, // ₹200 = 20_000 paise
          joinedDate: `${joinPeriod.year}-${String(joinPeriod.month).padStart(2, "0")}-12`,
          consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS", "DUES_REMINDERS"],
          consentChannel: "PAPER_FORM",
        });

        expect(createRes.ok).toBe(true);
        if (!createRes.ok) throw new Error(createRes.error.message);

        const { memberId, householdId } = createRes.data;
        createdHouseholdIds.push(householdId);
        createdMemberIds.push(memberId);

        expect(createRes.data.initialEffectiveFrom).toBe(joinPeriod.monthStart);
        expect(createRes.data.currentMonthlyPaise).toBe(20_000);
        expect(createRes.data.phoneMasked).toBe("+91 98470 •••23");

        // Verify stored phone is normalized E.164 and initial consents match policy version 2.1
        const [storedMember] = await db
          .select()
          .from(members)
          .where(eq(members.id, memberId));
        expect(storedMember?.phoneE164).toBe("+919847011223");

        const initialConsents = await db
          .select()
          .from(memberConsents)
          .where(eq(memberConsents.memberId, memberId));
        expect(initialConsents).toHaveLength(3);
        expect(initialConsents.every((c) => c.policyVersion === "2.1")).toBe(
          true,
        );

        // Step B: Seed real POSTED receipts (historical full, partial, advance future months, Zakat) + 1 VOIDED receipt
        const variId = fundIds.MONTHLY_VARI;
        const zakatId = fundIds.ZAKAT;
        expect(variId).toBeDefined();
        expect(zakatId).toBeDefined();

        // Receipt 1: Full ₹200 for joinPeriod + Partial ₹100 for monthPlus1 + ₹500 Zakat
        const [rcpt1] = await db
          .insert(receipts)
          .values({
            idempotencyKey: globalThis.crypto.randomUUID(),
            memberId,
            totalAmountPaise: 80_000n,
            paymentMethod: "CASH",
            paidDate: joinPeriod.monthStart,
            status: "POSTED",
            collectedBy: colId,
          })
          .returning({ id: receipts.id });

        await db.insert(receiptAllocations).values([
          {
            receiptId: rcpt1.id,
            memberId,
            fundCategoryId: variId,
            billingYear: joinPeriod.year,
            billingMonth: joinPeriod.month,
            amountDueSnapshotPaise: 20_000n,
            allocatedPaise: 20_000n,
          },
          {
            receiptId: rcpt1.id,
            memberId,
            fundCategoryId: variId,
            billingYear: monthPlus1.year,
            billingMonth: monthPlus1.month,
            amountDueSnapshotPaise: 20_000n,
            allocatedPaise: 10_000n,
          },
          {
            receiptId: rcpt1.id,
            memberId,
            fundCategoryId: zakatId,
            billingYear: null,
            billingMonth: null,
            amountDueSnapshotPaise: null,
            allocatedPaise: 50_000n,
          },
        ]);

        // Receipt 2: VOIDED receipt for monthPlus2 (must NEVER count toward paid!)
        const [rcptVoid] = await db
          .insert(receipts)
          .values({
            idempotencyKey: globalThis.crypto.randomUUID(),
            memberId,
            totalAmountPaise: 20_000n,
            paymentMethod: "CASH",
            paidDate: monthPlus2.monthStart,
            status: "VOIDED",
            collectedBy: colId,
            voidedAt: new Date(),
            voidedBy: trId,
            voidReason: "Duplicate test receipt voided",
          })
          .returning({ id: receipts.id });

        await db.insert(receiptAllocations).values({
          receiptId: rcptVoid.id,
          memberId,
          fundCategoryId: variId,
          billingYear: monthPlus2.year,
          billingMonth: monthPlus2.month,
          amountDueSnapshotPaise: 20_000n,
          allocatedPaise: 20_000n,
        });

        // Step C: Raise monthly fee from ₹200 -> ₹350 effective feeRaisePeriod (last month)
        const raiseRes = await updateMemberAction({
          memberId,
          nameEn: `Abdul Karim ${suffix}`,
          nameMl: `അബ്ദുൽ കരീം ${suffix}`,
          phoneE164: "9847011223",
          newMonthlyRupees: 350, // ₹350 = 35_000 paise
          feeEffectiveFrom: feeRaisePeriod.monthStart,
        });
        expect(raiseRes.ok).toBe(true);
        if (!raiseRes.ok) throw new Error(raiseRes.error.message);
        expect(raiseRes.data.feeChanged).toBe(true);
        expect(raiseRes.data.currentMonthlyPaise).toBe(35_000);

        // Reject overlapping or non-increasing feeEffectiveFrom with CONFLICT
        const overlapRes = await updateMemberAction({
          memberId,
          nameEn: `Abdul Karim ${suffix}`,
          newMonthlyRupees: 400,
          feeEffectiveFrom: feeRaisePeriod.monthStart,
        });
        expect(overlapRes.ok).toBe(false);
        if (!overlapRes.ok) {
          expect(overlapRes.error.code).toBe("CONFLICT");
        }

        // Verify member_fee_schedules rows: 2 non-overlapping schedules
        const schedules = await db
          .select()
          .from(memberFeeSchedules)
          .where(eq(memberFeeSchedules.memberId, memberId))
          .orderBy(memberFeeSchedules.effectiveFrom);

        expect(schedules).toHaveLength(2);
        expect(schedules[0].monthlyAmountPaise).toBe(20_000n);
        expect(schedules[0].effectiveFrom).toBe(joinPeriod.monthStart);
        expect(schedules[0].effectiveTo).toBe(
          getLastDayOfPreviousMonth(feeRaisePeriod.monthStart),
        );
        expect(schedules[1].monthlyAmountPaise).toBe(35_000n);
        expect(schedules[1].effectiveFrom).toBe(feeRaisePeriod.monthStart);
        expect(schedules[1].effectiveTo).toBeNull();

        // Step D: Record Advance Payments for 2 FUTURE months beyond current IST month!
        const [rcptAdvance] = await db
          .insert(receipts)
          .values({
            idempotencyKey: globalThis.crypto.randomUUID(),
            memberId,
            totalAmountPaise: 70_000n,
            paymentMethod: "UPI",
            utrReference: `UTR-ADV-${suffix}`,
            paidDate: `${currentIst.year}-${String(currentIst.month).padStart(2, "0")}-01`,
            status: "POSTED",
            collectedBy: colId,
          })
          .returning({ id: receipts.id });

        await db.insert(receiptAllocations).values([
          {
            receiptId: rcptAdvance.id,
            memberId,
            fundCategoryId: variId,
            billingYear: advancePeriod1.year,
            billingMonth: advancePeriod1.month,
            amountDueSnapshotPaise: 35_000n,
            allocatedPaise: 35_000n,
          },
          {
            receiptId: rcptAdvance.id,
            memberId,
            fundCategoryId: variId,
            billingYear: advancePeriod2.year,
            billingMonth: advancePeriod2.month,
            amountDueSnapshotPaise: 35_000n,
            allocatedPaise: 35_000n,
          },
        ]);

        // Step E: Verify Member Ledger (historical dues NOT mutated + advance payments visible & totaled!)
        const ledgerBefore = await getMemberLedgerAction({ memberId });
        expect(ledgerBefore.ok).toBe(true);
        if (!ledgerBefore.ok) throw new Error(ledgerBefore.error.message);

        const byMonth = new Map(
          ledgerBefore.data.monthlyTimeline.map((m) => [m.monthStart, m]),
        );

        // Historical months before fee raise STILL use ₹200 (20_000 paise)
        const mJoin = byMonth.get(joinPeriod.monthStart);
        expect(mJoin).toMatchObject({
          duePaise: 20_000,
          paidPaise: 20_000,
          pendingPaise: 0,
          status: "PAID",
          isFutureMonth: false,
        });

        const mPartial = byMonth.get(monthPlus1.monthStart);
        expect(mPartial).toMatchObject({
          duePaise: 20_000,
          paidPaise: 10_000,
          pendingPaise: 10_000,
          status: "PARTIAL",
          isFutureMonth: false,
        });

        // Month with only VOIDED receipt remains PENDING with ₹200 due
        const mVoided = byMonth.get(monthPlus2.monthStart);
        expect(mVoided).toMatchObject({
          duePaise: 20_000,
          paidPaise: 0,
          pendingPaise: 20_000,
          status: "PENDING",
          isFutureMonth: false,
        });

        // Months on/after fee raise use ₹350 (35_000 paise)
        const mRaised = byMonth.get(feeRaisePeriod.monthStart);
        expect(mRaised).toMatchObject({
          duePaise: 35_000,
          paidPaise: 0,
          pendingPaise: 35_000,
          status: "PENDING",
          isFutureMonth: false,
        });

        // Future ADVANCE months NEVER disappear and have pendingPaise === 0!
        const mAdv1 = byMonth.get(advancePeriod1.monthStart);
        expect(mAdv1).toMatchObject({
          duePaise: 35_000,
          paidPaise: 35_000,
          pendingPaise: 0,
          status: "ADVANCE",
          isFutureMonth: true,
        });
        const mAdv2 = byMonth.get(advancePeriod2.monthStart);
        expect(mAdv2).toMatchObject({
          duePaise: 35_000,
          paidPaise: 35_000,
          pendingPaise: 0,
          status: "ADVANCE",
          isFutureMonth: true,
        });

        // Exact financial totals including advance payments:
        // Vari Paid = 20_000 + 10_000 + 35_000 + 35_000 = 100_000 paise (₹1,000)
        // Other Funds Paid = 50_000 paise (₹500 Zakat)
        // Total All Funds Paid = 150_000 paise (₹1,500)
        expect(ledgerBefore.data.summary.totalVariPaidPaise).toBe(100_000);
        expect(ledgerBefore.data.summary.totalAdvanceVariPaise).toBe(70_000);
        expect(ledgerBefore.data.summary.totalPendingVariPaise).toBe(100_000);
        expect(ledgerBefore.data.summary.totalOtherFundsPaidPaise).toBe(50_000);
        expect(ledgerBefore.data.summary.totalPaidAllFundsPaise).toBe(150_000);
        expect(ledgerBefore.data.otherFundDonations).toHaveLength(1);
        expect(ledgerBefore.data.receipts).toHaveLength(3); // 2 POSTED + 1 VOIDED

        // Step F: Withdraw WHATSAPP_RECEIPTS consent & verify audit + DB state
        const consentRes = await updateMemberConsentAction({
          memberId,
          purpose: "WHATSAPP_RECEIPTS",
          granted: false,
          reason: "Member opted out verbally",
        });
        expect(consentRes.ok).toBe(true);

        // Step G: Soft-archive via archiveMemberAction -> preserves 100% receipts/allocations
        const archiveRes = await archiveMemberAction({
          memberId,
          status: "MOVED",
          reason: "Household relocated to another Mahallu",
        });
        expect(archiveRes.ok).toBe(true);
        if (archiveRes.ok) {
          expect(archiveRes.data.status).toBe("MOVED");
        }

        const ledgerAfterArchive = await getMemberLedgerAction({ memberId });
        expect(ledgerAfterArchive.ok).toBe(true);
        if (ledgerAfterArchive.ok) {
          expect(ledgerAfterArchive.data.member.status).toBe("MOVED");
          expect(ledgerAfterArchive.data.member.archivedAt).not.toBeNull();
          expect(ledgerAfterArchive.data.receipts).toHaveLength(3);
          expect(ledgerAfterArchive.data.summary.totalVariPaidPaise).toBe(
            100_000,
          );
          expect(ledgerAfterArchive.data.summary.totalPaidAllFundsPaise).toBe(
            150_000,
          );
        }

        // Step H: DPDP Sec 12 PII Anonymization as PRESIDENT_ADMIN
        wireLiveSession(paId, sessByRole.PRESIDENT_ADMIN);
        const anonRes = await anonymizeMemberPiiAction({
          memberId,
          confirmationText: "ANONYMIZE",
          reason: "DPDP Section 12 verified written erasure request #2026-09",
        });
        expect(anonRes.ok).toBe(true);
        if (!anonRes.ok) throw new Error(anonRes.error.message);

        expect(anonRes.data.nameEn).toBe(`Archived Member #${memberId}`);
        expect(anonRes.data.status).toBe("ARCHIVED");
        expect(anonRes.data.withdrawnConsentsCount).toBe(2); // CORE_LEDGER + DUES_REMINDERS remained active

        // Verify DB row directly: name_en pseudonymized, name_ml & phone_e164 nulled, anonymized_at set
        const [anonMember] = await db
          .select()
          .from(members)
          .where(eq(members.id, memberId));
        expect(anonMember?.nameEn).toBe(`Archived Member #${memberId}`);
        expect(anonMember?.nameMl).toBeNull();
        expect(anonMember?.phoneE164).toBeNull();
        expect(anonMember?.status).toBe("ARCHIVED");
        expect(anonMember?.anonymizedAt).not.toBeNull();

        // All consents withdrawn
        const allConsentsAfter = await db
          .select()
          .from(memberConsents)
          .where(eq(memberConsents.memberId, memberId));
        expect(allConsentsAfter.every((c) => c.withdrawnAt !== null)).toBe(
          true,
        );

        // 100% of receipts, allocations & financial sums preserved after anonymization!
        const ledgerAfterAnon = await getMemberLedgerAction({ memberId });
        expect(ledgerAfterAnon.ok).toBe(true);
        if (ledgerAfterAnon.ok) {
          expect(ledgerAfterAnon.data.member.nameEn).toBe(
            `Archived Member #${memberId}`,
          );
          expect(ledgerAfterAnon.data.member.nameMl).toBeNull();
          expect(ledgerAfterAnon.data.member.phoneE164).toBeNull();
          expect(ledgerAfterAnon.data.receipts).toHaveLength(3);
          expect(ledgerAfterAnon.data.summary.totalVariPaidPaise).toBe(100_000);
          expect(ledgerAfterAnon.data.summary.totalOtherFundsPaidPaise).toBe(
            50_000,
          );
          expect(ledgerAfterAnon.data.summary.totalPaidAllFundsPaise).toBe(
            150_000,
          );
        }

        // Verify all expected audit_logs exist and MEMBER_PII_ANONYMIZED redacts raw PII
        const memberAudits = await db
          .select()
          .from(auditLogs)
          .where(
            inArray(auditLogs.action, [
              "MEMBER_CREATED",
              "MEMBER_UPDATED",
              "MEMBER_FEE_CHANGED",
              "MEMBER_CONSENT_UPDATED",
              "MEMBER_ARCHIVED",
              "MEMBER_PII_ANONYMIZED",
            ]),
          );
        const thisMemberAudits = memberAudits.filter(
          (a) => a.entityId === String(memberId),
        );
        const actions = thisMemberAudits.map((a) => a.action);
        expect(actions).toContain("MEMBER_CREATED");
        expect(actions).toContain("MEMBER_UPDATED");
        expect(actions).toContain("MEMBER_FEE_CHANGED");
        expect(actions).toContain("MEMBER_CONSENT_UPDATED");
        expect(actions).toContain("MEMBER_ARCHIVED");
        expect(actions).toContain("MEMBER_PII_ANONYMIZED");

        const anonAudit = thisMemberAudits.find(
          (a) => a.action === "MEMBER_PII_ANONYMIZED",
        );
        const serializedAnonAudit = JSON.stringify({
          before: anonAudit?.beforeState,
          after: anonAudit?.afterState,
        });
        expect(serializedAnonAudit).not.toContain(`Abdul Karim ${suffix}`);
        expect(serializedAnonAudit).not.toContain("+919847011223");
      },
      30_000,
    );

    it(
      "(5) supports server-side pagination, pageSize <= 100 cap, phone masking, and pg_trgm search across >500 seeded members",
      async () => {
        const bulkTag = `bulk${suffix}`;
        const bulkWardA = `BA-${suffix}`;
        const bulkWardB = `BB-${suffix}`;

        const insertedHouseholds = await db
          .insert(households)
          .values([
            {
              wardNo: bulkWardA,
              houseNo: "100",
              houseNameEn: `GreenHill ${bulkTag}`,
              houseNameMl: `ഗ്രീൻഹിൽ ${bulkTag}`,
              createdBy: secId,
            },
            {
              wardNo: bulkWardB,
              houseNo: "200",
              houseNameEn: `EmeraldPalace ${bulkTag}`,
              houseNameMl: `എമറാൾഡ് പാലസ് ${bulkTag}`,
              createdBy: secId,
            },
          ])
          .returning({ id: households.id });

        const hhA = insertedHouseholds[0].id;
        const hhB = insertedHouseholds[1].id;
        createdHouseholdIds.push(hhA, hhB);

        // Seed 515 synthetic members (>500) in a single bulk insert
        const bulkValues: (typeof members.$inferInsert)[] = [];
        for (let i = 1; i <= 514; i += 1) {
          const seqStr = String(i).padStart(4, "0");
          const tenDigit = `984700${seqStr}`;
          bulkValues.push({
            householdId: i % 2 === 0 ? hhB : hhA,
            memberCode: `B${suffix.toUpperCase()}-${seqStr}`,
            nameEn: `Member ${seqStr} ${bulkTag}`,
            nameMl: `അംഗം ${seqStr} ${bulkTag}`,
            phoneE164: `+91${tenDigit}`,
            isHeadOfHousehold: true,
            isAdultAttested: true,
            currentMonthlyPaise: 25_000n,
            status: "ACTIVE",
            joinedDate: "2026-01-01",
            createdBy: secId,
          });
        }

        // 515th distinctive needle member for Malayalam, house name, code & phone pg_trgm search
        bulkValues.push({
          householdId: hhB,
          memberCode: `NDL-${suffix.toUpperCase()}`,
          nameEn: `NeedleZainab ${bulkTag}`,
          nameMl: `മലപ്പുറം സ്പെഷ്യൽ ${bulkTag}`,
          phoneE164: "+919847054321",
          isHeadOfHousehold: true,
          isAdultAttested: true,
          currentMonthlyPaise: 50_000n,
          status: "ACTIVE",
          joinedDate: "2026-01-01",
          createdBy: secId,
        });

        const insertedBulk = await db
          .insert(members)
          .values(bulkValues)
          .returning({ id: members.id });
        for (const row of insertedBulk) {
          createdMemberIds.push(row.id);
        }
        expect(insertedBulk).toHaveLength(515);

        wireLiveSession(audId, sessByRole.AUDITOR);

        // Verify pageSize > 100 cap is strictly enforced
        const capped = await listMembersAction({
          page: 1,
          pageSize: 150,
          query: bulkTag,
        });
        expect(capped.ok).toBe(false);
        if (!capped.ok) {
          expect(capped.error.code).toBe("VALIDATION_ERROR");
        }

        // Verify pagination across all 515 seeded members (pageSize = 50 -> 11 pages, last page = 15)
        const page1 = await listMembersAction({
          page: 1,
          pageSize: 50,
          query: bulkTag,
        });
        expect(page1.ok).toBe(true);
        if (!page1.ok) throw new Error(page1.error.message);
        expect(page1.data.totalCount).toBe(515);
        expect(page1.data.items).toHaveLength(50);
        expect(page1.data.totalPages).toBe(11);
        expect(page1.data.wards).toContain(bulkWardA);
        expect(page1.data.wards).toContain(bulkWardB);

        const page11 = await listMembersAction({
          page: 11,
          pageSize: 50,
          query: bulkTag,
        });
        expect(page11.ok).toBe(true);
        if (page11.ok) {
          expect(page11.data.items).toHaveLength(15);
        }

        // Verify phone numbers are ALWAYS masked in bulk list responses
        for (const item of page1.data.items) {
          expect("phoneE164" in item).toBe(false);
          if (item.phoneMasked) {
            expect(item.phoneMasked).toMatch(/^\+91 \d{5} •••\d{2}$/);
          }
        }

        // Verify pg_trgm search across English name, Malayalam name, House name, Member Code & Phone
        const byMalayalam = await listMembersAction({
          page: 1,
          pageSize: 25,
          query: `മലപ്പുറം സ്പെഷ്യൽ ${bulkTag}`,
        });
        expect(byMalayalam.ok).toBe(true);
        if (byMalayalam.ok) {
          expect(byMalayalam.data.totalCount).toBe(1);
          expect(byMalayalam.data.items[0].nameEn).toBe(
            `NeedleZainab ${bulkTag}`,
          );
          expect(byMalayalam.data.items[0].phoneMasked).toBe("+91 98470 •••21");
          expect(JSON.stringify(byMalayalam.data)).not.toContain(
            "+919847054321",
          );
        }

        const byPhone = await listMembersAction({
          page: 1,
          pageSize: 25,
          query: "9847054321",
        });
        expect(byPhone.ok).toBe(true);
        if (byPhone.ok) {
          expect(
            byPhone.data.items.some(
              (m) => m.nameEn === `NeedleZainab ${bulkTag}`,
            ),
          ).toBe(true);
        }

        const byCodeAndWard = await listMembersAction({
          page: 1,
          pageSize: 25,
          query: `NDL-${suffix.toUpperCase()}`,
          wardNo: bulkWardB,
        });
        expect(byCodeAndWard.ok).toBe(true);
        if (byCodeAndWard.ok) {
          expect(byCodeAndWard.data.totalCount).toBe(1);
          expect(byCodeAndWard.data.items[0].houseNameEn).toBe(
            `EmeraldPalace ${bulkTag}`,
          );
        }

        // Verify pg_trgm extension is active in PostgreSQL 18
        const extCheck = await db.execute<{ extname: string }>(
          sql`SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'`,
        );
        expect(extCheck.rows.length).toBeGreaterThanOrEqual(1);
      },
      30_000,
    );
  },
);
