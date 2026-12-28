import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Workbook } from "exceljs";
import { NextRequest } from "next/server";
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
  getCashbookReportAction,
  getDashboardSummaryAction,
  getDuesRegisterAction,
  listAuditLogsAction,
} from "@/actions/report.actions";
import { GET as getExcelExport } from "@/app/api/exports/excel/route";
import { GET as getPdfExport } from "@/app/api/exports/pdf/route";
import { closePool, createDbPool, db } from "@/db";
import {
  expenses,
  households,
  memberFeeSchedules,
  members,
  openingBalances,
  receiptAllocations,
  receipts,
  sessions,
  users,
} from "@/db/schema";
import { DEFAULT_ORGANIZATION_SETTINGS, seedCoreData } from "@/db/seed-funds";
import {
  paiseToEnglishWords,
  paiseToMalayalamWords,
} from "@/lib/amount-words";
import { getCurrentIstDateString } from "@/lib/dates";
import {
  buildAuditWorkbook,
  buildMemberWorkbook,
  neutralizeFormulaCell,
  sanitizeWorksheetName,
} from "@/lib/excel-export";
import {
  closePdfBrowser,
  renderPdfBuffer,
  renderPdfWithDiagnostics,
} from "@/lib/pdf-export";
import {
  computeCashbookSummary,
  computeDuesRegister,
  computeYearlyCashbook,
  fetchMemberLedgerForExport,
  fetchReceiptForExport,
  type MemberLedgerExportData,
  type ReceiptExportData,
} from "@/lib/reporting-engine";
import { setSessionDependenciesForTesting } from "@/lib/session";

function toExcelLoadBuffer(buf: Buffer): Parameters<Workbook["xlsx"]["load"]>[0] {
  return buf.buffer.slice(
    buf.byteOffset,
    buf.byteOffset + buf.byteLength,
  ) as unknown as Parameters<Workbook["xlsx"]["load"]>[0];
}

// ============================================================================
// 1. AMOUNT IN WORDS, FORMULA-SAFE EXCEL, AND HARFBUZZ MALAYALAM PDF PROOFS
// ============================================================================

describe("Indian Amount-in-Words (English + Malayalam)", () => {
  it("converts Indian rupees and paise accurately in English and Malayalam", () => {
    expect(paiseToEnglishWords(0n)).toBe("Rupees Zero Only");
    expect(paiseToEnglishWords(100_000n)).toBe("Rupees One Thousand Only");
    expect(paiseToEnglishWords(12_500_000n)).toBe(
      "Rupees One Lakh Twenty-Five Thousand Only",
    );
    expect(paiseToEnglishWords(12_500_050n)).toBe(
      "Rupees One Lakh Twenty-Five Thousand and Fifty Paise Only",
    );

    expect(paiseToMalayalamWords(100_000n)).toBe("ആയിരം രൂപ മാത്രം");
    expect(paiseToMalayalamWords(25_000n)).toBe("ഇരുന്നൂറ്റി അൻപത് രൂപ മാത്രം");
    expect(paiseToMalayalamWords(10_000_000n)).toBe("ഒരു ലക്ഷം രൂപ മാത്രം");
  });
});

describe("Formula-Safe Excel Export (exceljs) & >35-char Kerala Sheet Sanitization", () => {
  it("sanitizes illegal characters, truncates >35-char Kerala names to <=31 chars, and deduplicates", () => {
    const used = new Set<string>();
    const longKeralaName =
      "Muhammed Abdul Rahiman Valiyaveettil Thangal / Ward:[04]?*";

    const first = sanitizeWorksheetName(longKeralaName, used);
    const second = sanitizeWorksheetName(longKeralaName, used);
    const third = sanitizeWorksheetName(longKeralaName, used);

    expect(first.length).toBeLessThanOrEqual(31);
    expect(second.length).toBeLessThanOrEqual(31);
    expect(third.length).toBeLessThanOrEqual(31);
    expect(first).not.toMatch(/[\\/*?:[\]]/);
    expect(new Set([first, second, third]).size).toBe(3);
    expect(second.endsWith("_2")).toBe(true);
    expect(third.endsWith("_3")).toBe(true);
  });

  it("neutralizes CWE-1236 formula injection payloads (=, +, -, @, tab, cr) and round-trips a valid XLSX buffer", async () => {
    expect(neutralizeFormulaCell("=CMD|'/C calc'!A0")).toBe(
      "'=CMD|'/C calc'!A0",
    );
    expect(neutralizeFormulaCell("+1+1")).toBe("'+1+1");
    expect(neutralizeFormulaCell("-2+3")).toBe("'-2+3");
    expect(neutralizeFormulaCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(neutralizeFormulaCell("\t=1+1")).toBe("'\t=1+1");
    expect(neutralizeFormulaCell("\r=1+1")).toBe("'\r=1+1");
    expect(neutralizeFormulaCell("Valiyaveettil House")).toBe(
      "Valiyaveettil House",
    );
    expect(neutralizeFormulaCell(1500)).toBe(1500);

    const syntheticLedger: MemberLedgerExportData = {
      member: {
        id: 901,
        memberCode: "MH-LONG-01",
        nameEn: "Muhammed Abdul Rahiman Valiyaveettil Thangal",
        nameMl: "മുഹമ്മദ് അബ്ദുൽ റഹിമാൻ വലിയവീട്ടിൽ തങ്ങൾ",
        status: "ACTIVE",
        joinedDate: "2026-01-01",
        currentMonthlyPaise: 25_000,
        houseNameEn: "=CMD|'/C calc'!A0",
        houseNameMl: "വലിയവീട്ടിൽ",
        wardNo: "04",
        houseNo: "412",
        address: "+1+1",
      },
      monthlyVariSchedule: [
        {
          year: 2026,
          month: 3,
          periodLabelEn: "Mar 2026",
          periodLabelMl: "മാർച്ച് 2026",
          monthStart: "2026-03-01",
          duePaise: 25_000,
          paidPaise: 25_000,
          pendingPaise: 0,
          isAdvanceMonth: false,
          status: "PAID",
        },
      ],
      receipts: [
        {
          id: 5001,
          receiptNo: 3501,
          bookNo: 71,
          pageNo: 1,
          paidDate: "2026-03-15",
          status: "POSTED",
          paymentMethod: "UPI",
          utrReference: "+1+1",
          totalAmountPaise: 25_000,
          remarks: "=CMD|'/C calc'!A0",
          collectorName: "@SUM(A1)",
          allocations: [
            {
              id: 1,
              fundCategoryId: 1,
              fundCode: "MONTHLY_VARI",
              fundNameEn: "Monthly Vari",
              fundNameMl: "മാസവരി",
              billingYear: 2026,
              billingMonth: 3,
              periodLabelEn: "Mar 2026",
              periodLabelMl: "മാർച്ച് 2026",
              amountDueSnapshotPaise: 25_000,
              allocatedPaise: 25_000,
            },
          ],
        },
        {
          id: 5002,
          receiptNo: 3502,
          bookNo: 71,
          pageNo: 2,
          paidDate: "2026-03-16",
          status: "POSTED",
          paymentMethod: "CASH",
          utrReference: "-2+3",
          totalAmountPaise: 25_000,
          remarks: "@SUM(A1)",
          collectorName: "Collector A",
          allocations: [],
        },
      ],
      totals: {
        totalPostedReceiptsPaise: 50_000,
        totalVariPaidPaise: 25_000,
        totalOtherFundsPaidPaise: 25_000,
        totalDueToDatePaise: 25_000,
        totalPendingToDatePaise: 0,
        totalAdvancePaidPaise: 0,
        postedReceiptCount: 2,
        voidedReceiptCount: 0,
      },
      asOfYearMonth: { year: 2026, month: 3 },
      organization: {
        mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
        mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
        addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
        addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
        registrationNo: null,
        receiptBookSize: 50,
        upiVpa: null,
        upiPayeeName: null,
        grievanceOfficerName:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
        grievanceOfficerContact:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
        privacyPolicyVersion: "1.0",
      },
    };

    const xlsxBuffer = await buildMemberWorkbook(syntheticLedger);
    expect(Buffer.isBuffer(xlsxBuffer)).toBe(true);
    expect(xlsxBuffer.byteLength).toBeGreaterThan(2000);
    // Valid XLSX ZIP magic header ("PK\x03\x04")
    expect(xlsxBuffer.subarray(0, 4).toString("hex")).toBe("504b0304");

    // Read workbook back with ExcelJS and verify sheet names & neutralized cells
    const parsed = new Workbook();
    await parsed.xlsx.load(toExcelLoadBuffer(xlsxBuffer));

    expect(parsed.worksheets.length).toBe(2);
    for (const ws of parsed.worksheets) {
      expect(ws.name.length).toBeLessThanOrEqual(31);
    }
    expect(parsed.worksheets[0]!.name).not.toBe(parsed.worksheets[1]!.name);

    const receiptsSheet = parsed.worksheets[1]!;
    const row2 = receiptsSheet.getRow(2);
    const row3 = receiptsSheet.getRow(3);

    expect(row2.getCell(6).value).toBe("'+1+1");
    expect(row2.getCell(9).value).toBe("'@SUM(A1)");
    expect(row2.getCell(10).value).toBe("'=CMD|'/C calc'!A0");
    expect(row3.getCell(6).value).toBe("'-2+3");
    expect(row3.getCell(10).value).toBe("'@SUM(A1)");

    // Also verify audit workbook neutralizes formula injection in action/entityId
    const auditBuffer = await buildAuditWorkbook({
      organization: syntheticLedger.organization,
      logs: [
        {
          id: 1,
          actorUserId: "u1",
          actorName: "=HYPERLINK(\"http://evil\")",
          actorUsername: "u1",
          actorRole: "TREASURER",
          action: "+EXPORT",
          entityType: "report",
          entityId: "-2+3",
          beforeState: null,
          afterState: { formula: "@SUM(A1)" },
          requestId: randomUUID(),
          ipHash: null,
          createdAt: "2026-03-15T06:30:00.000Z",
        },
      ],
    });
    const parsedAudit = new Workbook();
    await parsedAudit.xlsx.load(toExcelLoadBuffer(auditBuffer));
    const auditRow = parsedAudit.worksheets[0]!.getRow(2);
    expect(auditRow.getCell(3).value).toBe("'=HYPERLINK(\"http://evil\")");
    expect(auditRow.getCell(5).value).toBe("'+EXPORT");
    expect(auditRow.getCell(7).value).toBe("'-2+3");
  }, 30_000);
});

describe("Offline HarfBuzz Unicode Malayalam PDF Renderer (playwright-core + @fontsource)", () => {
  it("renders valid A5 Malayalam receipt PDF embedding Noto Sans Malayalam with non-zero glyph bounds", async () => {
    const sampleReceipt: ReceiptExportData = {
      id: 777,
      receiptNo: 3777,
      bookNo: 76,
      pageNo: 27,
      paidDate: "2026-03-15",
      status: "POSTED",
      paymentMethod: "UPI",
      utrReference: "UTR-ML-40260315",
      remarks: "മാസവരി + സംഭാവന",
      totalAmountPaise: 100_000,
      amountWordsEn: paiseToEnglishWords(100_000),
      amountWordsMl: paiseToMalayalamWords(100_000),
      voidedAt: null,
      voidReason: null,
      voidedByName: null,
      createdAt: "2026-03-15T06:30:00.000Z",
      member: {
        id: 101,
        memberCode: "MH-0101",
        nameEn: "Abdul Rahiman",
        nameMl: "അബ്ദുൽ റഹിമാൻ",
        houseNameEn: "Valiyaveettil",
        houseNameMl: "വലിയവീട്ടിൽ",
        wardNo: "04",
        houseNo: "408",
        address: "Kozhikode, Kerala",
      },
      collector: {
        id: "col-1",
        name: "Field Collector",
        collectorCode: "COL-04",
      },
      allocations: [
        {
          id: 1,
          fundCategoryId: 1,
          fundCode: "MONTHLY_VARI",
          fundNameEn: "Monthly Vari",
          fundNameMl: "മാസവരി",
          billingYear: 2026,
          billingMonth: 3,
          periodLabelEn: "Mar 2026",
          periodLabelMl: "മാർച്ച് 2026",
          amountDueSnapshotPaise: 100_000,
          allocatedPaise: 100_000,
        },
      ],
      remainingVariBalancePaise: 0,
      organization: {
        mahalluNameEn: "Valiyaveettil Mahallu Jama-ath (Test)",
        mahalluNameMl: "വലിയവീട്ടിൽ മഹല്ല് ജമാഅത്ത്",
        addressEn: "Kozhikode, Kerala - 673001",
        addressMl: "കോഴിക്കോട്, കേരളം - 673001",
        registrationNo: "KL-WQF-2026",
        receiptBookSize: 50,
        upiVpa: "mahallu@sbi",
        upiPayeeName: "Valiyaveettil Jama-ath",
        grievanceOfficerName: "Committee Secretary",
        grievanceOfficerContact: "secretary@mahallu.example",
        privacyPolicyVersion: "1.0",
      },
    };

    expect(sampleReceipt.amountWordsMl).toBe("ആയിരം രൂപ മാത്രം");

    const result = await renderPdfWithDiagnostics(
      "receipt",
      sampleReceipt,
      "bilingual",
    );

    // 1. Valid PDF header & EOF trailer
    expect(result.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const tail = result.buffer
      .subarray(Math.max(0, result.buffer.length - 64))
      .toString("ascii");
    expect(tail).toContain("%%EOF");

    // 2. Embedded Noto Sans Malayalam font present inside PDF binary bytes
    const pdfLatin1 = result.buffer.toString("latin1");
    expect(pdfLatin1).toMatch(/NotoSansMalayalam|Noto/i);

    // 3. Chromium document.fonts confirmed Noto Sans Malayalam loaded with non-zero bounding box
    expect(result.loadedFontFamilies).toContain("Noto Sans Malayalam");
    expect(result.malayalamBoundingBox).not.toBeNull();
    expect(result.malayalamBoundingBox!.width).toBeGreaterThan(0);
    expect(result.malayalamBoundingBox!.height).toBeGreaterThan(0);

    // 4. Verify wrapper `renderPdfBuffer` produces valid PDF bytes too
    const directBuf = await renderPdfBuffer("receipt", sampleReceipt, "ml");
    expect(directBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  }, 60_000);
});

// ============================================================================
// 2. UNMOCKED LIVE PG18 RECONCILIATION, EXPLAIN ANALYZE & RBAC SUITE
// ============================================================================

describe.skipIf(!testDbUrl)(
  "Live PG18 Reconciliation, EXPLAIN ANALYZE Plans, Exports & RBAC Suite (mahallu_app)",
  () => {
    const suffix = randomUUID().slice(0, 8);
    // Dedicated isolated synthetic year (within CHECK 2000..2100) + unique ward
    const TEST_YEAR = 2088;
    const TEST_WARD = `WRPT-${suffix}`;

    const treasurerId = `rpt-tr-${suffix}`;
    const auditorId = `rpt-aud-${suffix}`;
    const secretaryId = `rpt-sec-${suffix}`;
    const collectorId = `rpt-col-${suffix}`;

    const trSessId = `rpt-sess-tr-${suffix}`;
    const audSessId = `rpt-sess-aud-${suffix}`;
    const secSessId = `rpt-sess-sec-${suffix}`;
    const colSessId = `rpt-sess-col-${suffix}`;

    const createdUserIds = [treasurerId, auditorId, secretaryId, collectorId];
    const createdHouseholdIds: number[] = [];
    const createdMemberIds: number[] = [];
    const createdReceiptIds: number[] = [];
    const createdExpenseIds: number[] = [];
    const createdOpeningBalanceIds: number[] = [];

    let variFundId = 0;
    let zakatFundId = 0;
    let memberAId = 0;
    let memberBId = 0;
    let memberCId = 0;
    let receiptAId = 0;
    let midnightReceiptId = 0;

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
      const { fundCategoryByCode } = await seedCoreData(db);
      variFundId = fundCategoryByCode.MONTHLY_VARI;
      zakatFundId = fundCategoryByCode.ZAKAT;

      const now = new Date();
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);

      await db.insert(users).values([
        {
          id: treasurerId,
          name: "Report Live Treasurer",
          email: `rpt.tr.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `rpt.tr.${suffix}`,
          displayUsername: `rpt.tr.${suffix}`,
          role: "TREASURER",
          isActive: true,
          banned: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: auditorId,
          name: "Report Live Auditor",
          email: `rpt.aud.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `rpt.aud.${suffix}`,
          displayUsername: `rpt.aud.${suffix}`,
          role: "AUDITOR",
          isActive: true,
          banned: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: secretaryId,
          name: "Report Live Secretary",
          email: `rpt.sec.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `rpt.sec.${suffix}`,
          displayUsername: `rpt.sec.${suffix}`,
          role: "SECRETARY",
          isActive: true,
          banned: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: collectorId,
          name: "Report Live Collector",
          email: `rpt.col.${suffix}@mahallu.test`,
          emailVerified: true,
          username: `rpt.col.${suffix}`,
          displayUsername: `rpt.col.${suffix}`,
          role: "COLLECTOR",
          collectorCode: `COL-${suffix.slice(0, 4).toUpperCase()}`,
          isActive: true,
          banned: false,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      await db.insert(sessions).values([
        {
          id: trSessId,
          userId: treasurerId,
          token: `rpt-tok-tr-${suffix}`,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: audSessId,
          userId: auditorId,
          token: `rpt-tok-aud-${suffix}`,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: secSessId,
          userId: secretaryId,
          token: `rpt-tok-sec-${suffix}`,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: colSessId,
          userId: collectorId,
          token: `rpt-tok-col-${suffix}`,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      // 1. Anchor opening balances for ALL 4 payment methods on 2088-01-01
      //    (isolating 2088 cashbook cleanly from any earlier dev/test records)
      const obInserted = await db
        .insert(openingBalances)
        .values([
          {
            asOfDate: `${TEST_YEAR}-01-01`,
            paymentMethod: "CASH",
            fundCategoryId: null,
            balancePaise: 500_000n, // ₹5,000.00
            notes: `Isolated test anchor ${suffix}`,
            createdBy: treasurerId,
          },
          {
            asOfDate: `${TEST_YEAR}-01-01`,
            paymentMethod: "UPI",
            fundCategoryId: null,
            balancePaise: 200_000n, // ₹2,000.00
            notes: `Isolated test anchor ${suffix}`,
            createdBy: treasurerId,
          },
          {
            asOfDate: `${TEST_YEAR}-01-01`,
            paymentMethod: "BANK_TRANSFER",
            fundCategoryId: null,
            balancePaise: 0n,
            notes: `Isolated test anchor ${suffix}`,
            createdBy: treasurerId,
          },
          {
            asOfDate: `${TEST_YEAR}-01-01`,
            paymentMethod: "CHEQUE",
            fundCategoryId: null,
            balancePaise: 0n,
            notes: `Isolated test anchor ${suffix}`,
            createdBy: treasurerId,
          },
        ])
        .returning({ id: openingBalances.id });
      createdOpeningBalanceIds.push(...obInserted.map((r) => r.id));

      // 2. Seed Household & 3 Members in TEST_WARD
      const [hh] = await db
        .insert(households)
        .values({
          wardNo: TEST_WARD,
          houseNo: "101",
          houseNameEn: `Valiyaveettil Reconciliation House ${suffix}`,
          houseNameMl: "വലിയവീട്ടിൽ",
          address: "Malappuram, Kerala",
          createdBy: secretaryId,
        })
        .returning({ id: households.id });
      createdHouseholdIds.push(hh.id);

      const insertedMembers = await db
        .insert(members)
        .values([
          {
            householdId: hh.id,
            memberCode: `RPT-A-${suffix}`,
            nameEn: `Valiyaveettil Member A Advance ${suffix}`,
            nameMl: "വലിയവീട്ടിൽ അംഗം എ",
            currentMonthlyPaise: 25_000n, // ₹250.00
            status: "ACTIVE",
            joinedDate: `${TEST_YEAR}-03-01`,
            createdBy: secretaryId,
          },
          {
            householdId: hh.id,
            memberCode: `RPT-B-${suffix}`,
            nameEn: `Member B Arrears ${suffix}`,
            nameMl: "അംഗം ബി",
            currentMonthlyPaise: 30_000n, // ₹300.00
            status: "ACTIVE",
            joinedDate: `${TEST_YEAR}-03-01`,
            createdBy: secretaryId,
          },
          {
            householdId: hh.id,
            memberCode: `RPT-C-${suffix}`,
            nameEn: `Member C Overpaid ${suffix}`,
            nameMl: "അംഗം സി",
            currentMonthlyPaise: 25_000n, // ₹250.00
            status: "ACTIVE",
            joinedDate: `${TEST_YEAR}-03-01`,
            createdBy: secretaryId,
          },
        ])
        .returning({ id: members.id });

      memberAId = insertedMembers[0]!.id;
      memberBId = insertedMembers[1]!.id;
      memberCId = insertedMembers[2]!.id;
      createdMemberIds.push(memberAId, memberBId, memberCId);

      await db.insert(memberFeeSchedules).values([
        {
          memberId: memberAId,
          monthlyAmountPaise: 25_000n,
          effectiveFrom: `${TEST_YEAR}-03-01`,
          effectiveTo: null,
          createdBy: secretaryId,
        },
        {
          memberId: memberBId,
          monthlyAmountPaise: 30_000n,
          effectiveFrom: `${TEST_YEAR}-03-01`,
          effectiveTo: null,
          createdBy: secretaryId,
        },
        {
          memberId: memberCId,
          monthlyAmountPaise: 25_000n,
          effectiveFrom: `${TEST_YEAR}-03-01`,
          effectiveTo: null,
          createdBy: secretaryId,
        },
      ]);

      // 3. Receipt 1 (2088-03-15, CASH, collected by Collector):
      //    Member A pays Mar + Apr + May (current + 2 advance months = ₹750.00)
      const [rcptA] = await db
        .insert(receipts)
        .values({
          idempotencyKey: randomUUID(),
          memberId: memberAId,
          totalAmountPaise: 75_000n,
          paymentMethod: "CASH",
          paidDate: `${TEST_YEAR}-03-15`,
          status: "POSTED",
          remarks: "March + 2 advance months",
          collectedBy: collectorId,
        })
        .returning({ id: receipts.id });
      receiptAId = rcptA.id;
      createdReceiptIds.push(rcptA.id);

      await db.insert(receiptAllocations).values([
        {
          receiptId: rcptA.id,
          memberId: memberAId,
          fundCategoryId: variFundId,
          billingYear: TEST_YEAR,
          billingMonth: 3,
          amountDueSnapshotPaise: 25_000n,
          allocatedPaise: 25_000n,
        },
        {
          receiptId: rcptA.id,
          memberId: memberAId,
          fundCategoryId: variFundId,
          billingYear: TEST_YEAR,
          billingMonth: 4,
          amountDueSnapshotPaise: 25_000n,
          allocatedPaise: 25_000n,
        },
        {
          receiptId: rcptA.id,
          memberId: memberAId,
          fundCategoryId: variFundId,
          billingYear: TEST_YEAR,
          billingMonth: 5,
          amountDueSnapshotPaise: 25_000n,
          allocatedPaise: 25_000n,
        },
      ]);

      // 4. Receipt 2 (2088-03-20, UPI, collected by Treasurer):
      //    Member C overpays March Vari (₹500.00 against ₹250.00 due) -> proves zero masking of Member B!
      const [rcptC] = await db
        .insert(receipts)
        .values({
          idempotencyKey: randomUUID(),
          memberId: memberCId,
          totalAmountPaise: 50_000n,
          paymentMethod: "UPI",
          utrReference: `UTR-OVER-${suffix}`,
          paidDate: `${TEST_YEAR}-03-20`,
          status: "POSTED",
          collectedBy: treasurerId,
        })
        .returning({ id: receipts.id });
      createdReceiptIds.push(rcptC.id);

      await db.insert(receiptAllocations).values({
        receiptId: rcptC.id,
        memberId: memberCId,
        fundCategoryId: variFundId,
        billingYear: TEST_YEAR,
        billingMonth: 3,
        amountDueSnapshotPaise: 25_000n,
        allocatedPaise: 50_000n,
      });

      // 5. Month-end Expense on 2088-03-31 (₹1,500.00 = 150_000n CASH)
      //    Must be INCLUDED in March 2088 outflows (half-open < 2088-04-01)!
      const [expMarEnd] = await db
        .insert(expenses)
        .values({
          idempotencyKey: randomUUID(),
          title: `Month-End Electricity Bill ${suffix}`,
          category: "Electricity/Water",
          fundCategoryId: variFundId,
          amountPaise: 150_000n,
          paymentMethod: "CASH",
          expenseDate: `${TEST_YEAR}-03-31`,
          status: "POSTED",
          recordedBy: treasurerId,
        })
        .returning({ id: expenses.id });
      createdExpenseIds.push(expMarEnd.id);

      // 6. IST Midnight 00:15 Receipt (2088-04-01T00:15:00+05:30 == 2088-03-31T18:45:00Z):
      //    Must land in APRIL 2088 (NOT March 2088)!
      const istMidnightInstant = new Date(`${TEST_YEAR}-03-31T18:45:00.000Z`);
      const istMidnightPaidDate = getCurrentIstDateString(istMidnightInstant);
      expect(istMidnightPaidDate).toBe(`${TEST_YEAR}-04-01`);

      const [rcptMidnight] = await db
        .insert(receipts)
        .values({
          idempotencyKey: randomUUID(),
          memberId: memberAId,
          totalAmountPaise: 100_000n, // ₹1,000.00 Zakat
          paymentMethod: "UPI",
          utrReference: `UTR-MIDNIGHT-${suffix}`,
          paidDate: istMidnightPaidDate,
          status: "POSTED",
          remarks: "IST 00:15 midnight Zakat receipt",
          collectedBy: treasurerId,
        })
        .returning({ id: receipts.id });
      midnightReceiptId = rcptMidnight.id;
      createdReceiptIds.push(rcptMidnight.id);

      await db.insert(receiptAllocations).values({
        receiptId: rcptMidnight.id,
        memberId: memberAId,
        fundCategoryId: zakatFundId,
        billingYear: null,
        billingMonth: null,
        amountDueSnapshotPaise: null,
        allocatedPaise: 100_000n,
      });

      // 7. VOIDED receipt in March 2088 (must be excluded from all sums!)
      const [rcptVoided] = await db
        .insert(receipts)
        .values({
          idempotencyKey: randomUUID(),
          memberId: memberBId,
          totalAmountPaise: 30_000n,
          paymentMethod: "CASH",
          paidDate: `${TEST_YEAR}-03-25`,
          status: "VOIDED",
          collectedBy: collectorId,
          voidedAt: now,
          voidedBy: treasurerId,
          voidReason: "Voided duplicate entry for reconciliation test",
        })
        .returning({ id: receipts.id });
      createdReceiptIds.push(rcptVoided.id);

      await db.insert(receiptAllocations).values({
        receiptId: rcptVoided.id,
        memberId: memberBId,
        fundCategoryId: variFundId,
        billingYear: TEST_YEAR,
        billingMonth: 3,
        amountDueSnapshotPaise: 30_000n,
        allocatedPaise: 30_000n,
      });
    }, 30_000);

    afterAll(async () => {
      setSessionDependenciesForTesting(null);
      await closePdfBrowser();
      await closePool();

      if (testAdminUrl) {
        const adminPool = new Pool({ connectionString: testAdminUrl });
        try {
          await adminPool.query(
            `DELETE FROM audit_logs WHERE actor_user_id = ANY($1)`,
            [createdUserIds],
          );
          if (createdReceiptIds.length > 0) {
            await adminPool.query(
              `DELETE FROM receipt_allocations WHERE receipt_id = ANY($1::bigint[])`,
              [createdReceiptIds],
            );
            await adminPool.query(
              `DELETE FROM receipts WHERE id = ANY($1::bigint[])`,
              [createdReceiptIds],
            );
          }
          if (createdExpenseIds.length > 0) {
            await adminPool.query(
              `DELETE FROM expenses WHERE id = ANY($1::bigint[])`,
              [createdExpenseIds],
            );
          }
          if (createdOpeningBalanceIds.length > 0) {
            await adminPool.query(
              `DELETE FROM opening_balances WHERE id = ANY($1::bigint[])`,
              [createdOpeningBalanceIds],
            );
          }
          if (createdMemberIds.length > 0) {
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
          await adminPool.query(`DELETE FROM users WHERE id = ANY($1)`, [
            createdUserIds,
          ]);
        } finally {
          await adminPool.end();
        }
      }

      if (originalDatabaseUrl !== undefined) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }, 30_000);

    it("reconciles Dashboard == Monthly Cashbook == Yearly Cashbook == Member Ledger to ₹0.00 variance across IST midnight & month-end with zero arrears masking", async () => {
      wireLiveSession(treasurerId, trSessId);

      const [
        marchDashRes,
        aprilDashRes,
        marchCashbook,
        aprilCashbook,
        yearlyCashbook,
        marchDues,
        ledgerA,
        ledgerB,
        ledgerC,
      ] = await Promise.all([
        getDashboardSummaryAction({
          year: TEST_YEAR,
          month: 3,
          wardNo: TEST_WARD,
        }),
        getDashboardSummaryAction({
          year: TEST_YEAR,
          month: 4,
          wardNo: TEST_WARD,
        }),
        computeCashbookSummary({
          startDate: `${TEST_YEAR}-03-01`,
          endDate: `${TEST_YEAR}-04-01`,
        }),
        computeCashbookSummary({
          startDate: `${TEST_YEAR}-04-01`,
          endDate: `${TEST_YEAR}-05-01`,
        }),
        computeYearlyCashbook({ year: TEST_YEAR }),
        computeDuesRegister({
          year: TEST_YEAR,
          month: 3,
          wardNo: TEST_WARD,
        }),
        // Evaluate Member A ledger as of March 20, 2088 so Apr & May are true advance months
        fetchMemberLedgerForExport(
          memberAId,
          new Date(`${TEST_YEAR}-03-20T06:30:00.000Z`),
        ),
        fetchMemberLedgerForExport(
          memberBId,
          new Date(`${TEST_YEAR}-03-20T06:30:00.000Z`),
        ),
        fetchMemberLedgerForExport(
          memberCId,
          new Date(`${TEST_YEAR}-03-20T06:30:00.000Z`),
        ),
      ]);

      expect(marchDashRes.ok).toBe(true);
      expect(aprilDashRes.ok).toBe(true);
      if (!marchDashRes.ok || !aprilDashRes.ok) return;

      const marchDash = marchDashRes.data;
      const aprilDash = aprilDashRes.data;
      const yearlyMar = yearlyCashbook.months[2]!; // March (index 2)
      const yearlyApr = yearlyCashbook.months[3]!; // April (index 3)

      // Exact expected March 2088 figures:
      // Opening: ₹5,000 CASH + ₹2,000 UPI = 700_000 paise
      // Inflows: 75_000 (Member A CASH) + 50_000 (Member C UPI) = 125_000 paise
      //          (VOIDED 30_000 excluded; IST 00:15 midnight 100_000 in April!)
      // Outflows: 150_000 (2088-03-31 month-end CASH expense INCLUDED!)
      // Closing: 700_000 + 125_000 - 150_000 = 675_000 paise
      expect(marchCashbook.openingBalancePaise).toBe(700_000);
      expect(marchCashbook.periodInflowsPaise).toBe(125_000);
      expect(marchCashbook.periodOutflowsPaise).toBe(150_000);
      expect(marchCashbook.closingBalancePaise).toBe(675_000);

      // Dashboard == Monthly Cashbook == Yearly Cashbook (March) -> ₹0.00 variance!
      expect(marchDash.cashbook.openingBalancePaise).toBe(
        marchCashbook.openingBalancePaise,
      );
      expect(marchDash.cashbook.periodInflowsPaise).toBe(
        marchCashbook.periodInflowsPaise,
      );
      expect(marchDash.cashbook.periodOutflowsPaise).toBe(
        marchCashbook.periodOutflowsPaise,
      );
      expect(marchDash.cashbook.closingBalancePaise).toBe(
        marchCashbook.closingBalancePaise,
      );
      expect(yearlyMar.openingBalancePaise).toBe(
        marchCashbook.openingBalancePaise,
      );
      expect(yearlyMar.inflowsPaise).toBe(marchCashbook.periodInflowsPaise);
      expect(yearlyMar.outflowsPaise).toBe(marchCashbook.periodOutflowsPaise);
      expect(yearlyMar.closingBalancePaise).toBe(
        marchCashbook.closingBalancePaise,
      );

      // Exact carry-forward Closing(March) == Opening(April)
      expect(aprilCashbook.openingBalancePaise).toBe(
        marchCashbook.closingBalancePaise,
      );
      expect(yearlyApr.openingBalancePaise).toBe(yearlyMar.closingBalancePaise);

      // IST midnight 00:15 (2088-04-01 IST) receipt lands cleanly in April 2088!
      expect(aprilCashbook.periodInflowsPaise).toBe(100_000);
      expect(aprilCashbook.closingBalancePaise).toBe(775_000);
      expect(aprilDash.cashbook.closingBalancePaise).toBe(
        aprilCashbook.closingBalancePaise,
      );
      expect(yearlyApr.inflowsPaise).toBe(100_000);
      expect(yearlyApr.closingBalancePaise).toBe(775_000);

      // Annual Yearly Cashbook totals match Dec closing & sum of all member ledgers!
      expect(yearlyCashbook.annualSummary.openingBalancePaise).toBe(700_000);
      expect(yearlyCashbook.annualSummary.periodInflowsPaise).toBe(225_000);
      expect(yearlyCashbook.annualSummary.periodOutflowsPaise).toBe(150_000);
      expect(yearlyCashbook.annualSummary.closingBalancePaise).toBe(775_000);
      expect(yearlyCashbook.months[11]!.closingBalancePaise).toBe(
        yearlyCashbook.annualSummary.closingBalancePaise,
      );

      // Member Ledgers exact parity:
      // Member A: 75_000 (Vari Mar+Apr+May) + 100_000 (Zakat Apr) = 175_000
      // Member B: 0 (Voided receipt excluded)
      // Member C: 50_000 (Overpaid Vari Mar)
      // Sum = 225_000 == Annual Cashbook Inflows (₹0.00 variance!)
      expect(ledgerA).not.toBeNull();
      expect(ledgerB).not.toBeNull();
      expect(ledgerC).not.toBeNull();
      const memberLedgerInflowSum =
        ledgerA!.totals.totalPostedReceiptsPaise +
        ledgerB!.totals.totalPostedReceiptsPaise +
        ledgerC!.totals.totalPostedReceiptsPaise;
      expect(memberLedgerInflowSum).toBe(
        yearlyCashbook.annualSummary.periodInflowsPaise,
      );

      // Member A advance months (+2 months: Apr & May 2088) are visible in Member Ledger
      expect(ledgerA!.totals.totalAdvancePaidPaise).toBe(50_000);
      expect(
        ledgerA!.monthlyVariSchedule.some(
          (m) => m.year === TEST_YEAR && m.month === 4 && m.isAdvanceMonth,
        ),
      ).toBe(true);
      expect(
        ledgerA!.monthlyVariSchedule.some(
          (m) => m.year === TEST_YEAR && m.month === 5 && m.isAdvanceMonth,
        ),
      ).toBe(true);

      // Dues Register Zero-Masking Proof:
      // Member A: due 25_000, paid 25_000 -> pending 0
      // Member B: due 30_000, paid 0      -> pending 30_000
      // Member C: due 25_000, paid 50_000 -> pending 0 (overpaid 25_000)
      // Naive SUM(due) - SUM(paid) = 80_000 - 75_000 = 5_000 (WRONG!)
      // Correct per-member SUM(GREATEST(0, due - paid)) = 30_000 (EXACT!)
      expect(marchDues.totalDuePaise).toBe(80_000);
      expect(marchDues.totalPaidPaise).toBe(75_000);
      expect(marchDues.totalPendingPaise).toBe(30_000);
      expect(marchDues.totalOverpaidPaise).toBe(25_000);
      expect(marchDash.dues.totalPendingPaise).toBe(marchDues.totalPendingPaise);

      // Receipt export fetcher includes all 3 allocations + accurate bilingual words
      const receiptExport = await fetchReceiptForExport(
        receiptAId,
        new Date(`${TEST_YEAR}-03-20T06:30:00.000Z`),
      );
      expect(receiptExport).not.toBeNull();
      expect(receiptExport!.allocations).toHaveLength(3);
      expect(receiptExport!.totalAmountPaise).toBe(75_000);
      expect(receiptExport!.remainingVariBalancePaise).toBe(0);
    }, 30_000);

    it("proves EXPLAIN ANALYZE index scan support on idx_receipts_paid_date, idx_alloc_period, idx_expenses_date, and idx_members_name_en_trgm", async () => {
      const pool = createDbPool(testDbUrl);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL enable_seqscan = off");

        const planReceipts = await client.query<{ "QUERY PLAN": string }>(
          `EXPLAIN (ANALYZE, FORMAT TEXT)
           SELECT id, total_amount_paise
           FROM receipts
           WHERE status = 'POSTED'
             AND paid_date >= $1::date
             AND paid_date < $2::date`,
          [`${TEST_YEAR}-03-01`, `${TEST_YEAR}-04-01`],
        );
        const receiptPlanText = planReceipts.rows
          .map((r) => r["QUERY PLAN"])
          .join("\n");
        // PostgreSQL 18 B-Tree Skip Scan may select either partial posted-receipt index
        // (`idx_receipts_paid_date` or `idx_receipts_method_date`) at identical cost.
        expect(receiptPlanText).toMatch(
          /Index Scan using idx_receipts_(paid_date|method_date)/,
        );

        const planAlloc = await client.query<{ "QUERY PLAN": string }>(
          `EXPLAIN (ANALYZE, FORMAT TEXT)
           SELECT member_id, allocated_paise
           FROM receipt_allocations
           WHERE fund_category_id = $1
             AND billing_year = $2
             AND billing_month = $3`,
          [variFundId, TEST_YEAR, 3],
        );
        const allocPlanText = planAlloc.rows
          .map((r) => r["QUERY PLAN"])
          .join("\n");
        // PostgreSQL 18 B-Tree Skip Scan may select either composite allocation index
        // (`idx_alloc_period` or `idx_alloc_member_period`) at identical cost.
        expect(allocPlanText).toMatch(
          /Index Scan using idx_alloc_(period|member_period)/,
        );

        const planExpenses = await client.query<{ "QUERY PLAN": string }>(
          `EXPLAIN (ANALYZE, FORMAT TEXT)
           SELECT id, amount_paise
           FROM expenses
           WHERE status = 'POSTED'
             AND expense_date >= $1::date
             AND expense_date < $2::date`,
          [`${TEST_YEAR}-03-01`, `${TEST_YEAR}-04-01`],
        );
        const expensePlanText = planExpenses.rows
          .map((r) => r["QUERY PLAN"])
          .join("\n");
        // PostgreSQL 18 B-Tree Skip Scan may select either partial posted-expense index
        // (`idx_expenses_date` or `idx_expenses_method_date`) at identical cost.
        expect(expensePlanText).toMatch(
          /Index Scan using idx_expenses_(date|method_date)/,
        );

        const planTrgm = await client.query<{ "QUERY PLAN": string }>(
          `EXPLAIN (ANALYZE, FORMAT TEXT)
           SELECT id, name_en
           FROM members
           WHERE name_en ILIKE $1`,
          ["%Valiyaveettil%"],
        );
        expect(
          planTrgm.rows.map((r) => r["QUERY PLAN"]).join("\n"),
        ).toContain("idx_members_name_en_trgm");

        await client.query("ROLLBACK");
      } finally {
        client.release();
        await pool.end();
      }
    }, 30_000);

    it("enforces 401/403 RBAC across report actions and export routes, scopes Collector dashboard, and logs EXPORT_GENERATED to audit_logs", async () => {
      // 1. Unauthenticated -> 401 UNAUTHORIZED
      wireLiveSession(null, null);

      const unauthCashbook = await getCashbookReportAction({
        mode: "monthly",
        year: TEST_YEAR,
        month: 3,
      });
      expect(unauthCashbook.ok).toBe(false);
      if (!unauthCashbook.ok) {
        expect(unauthCashbook.error.code).toBe("UNAUTHORIZED");
      }

      const unauthAudit = await listAuditLogsAction({ page: 1, pageSize: 25 });
      expect(unauthAudit.ok).toBe(false);
      if (!unauthAudit.ok) {
        expect(unauthAudit.error.code).toBe("UNAUTHORIZED");
      }

      const unauthExcelRes = await getExcelExport(
        new NextRequest(
          `http://localhost:3000/api/exports/excel?type=cashbook&year=${TEST_YEAR}&month=3`,
        ),
      );
      expect(unauthExcelRes.status).toBe(401);

      const unauthPdfRes = await getPdfExport(
        new NextRequest(
          `http://localhost:3000/api/exports/pdf?type=receipt&receiptId=${receiptAId}`,
        ),
      );
      expect(unauthPdfRes.status).toBe(401);

      // 2. COLLECTOR -> 403 FORBIDDEN on cashbook, audit log, Excel & PDF exports;
      //    scoped Dashboard sees ONLY Collector's own collections (75_000), zero treasury balances!
      wireLiveSession(collectorId, colSessId);

      const colCashbook = await getCashbookReportAction({
        mode: "monthly",
        year: TEST_YEAR,
        month: 3,
      });
      expect(colCashbook.ok).toBe(false);
      if (!colCashbook.ok) expect(colCashbook.error.code).toBe("FORBIDDEN");

      const colAudit = await listAuditLogsAction({ page: 1, pageSize: 25 });
      expect(colAudit.ok).toBe(false);
      if (!colAudit.ok) expect(colAudit.error.code).toBe("FORBIDDEN");

      const colExcelRes = await getExcelExport(
        new NextRequest(
          `http://localhost:3000/api/exports/excel?type=cashbook&year=${TEST_YEAR}&month=3`,
        ),
      );
      expect(colExcelRes.status).toBe(403);

      const colPdfRes = await getPdfExport(
        new NextRequest(
          `http://localhost:3000/api/exports/pdf?type=receipt&receiptId=${receiptAId}`,
        ),
      );
      expect(colPdfRes.status).toBe(403);

      const colDues = await getDuesRegisterAction({
        year: TEST_YEAR,
        month: 3,
        wardNo: TEST_WARD,
      });
      expect(colDues.ok).toBe(true);

      const colDash = await getDashboardSummaryAction({
        year: TEST_YEAR,
        month: 3,
        wardNo: TEST_WARD,
      });
      expect(colDash.ok).toBe(true);
      if (colDash.ok) {
        expect(colDash.data.scope).toBe("COLLECTOR");
        expect(colDash.data.cashbook.openingBalancePaise).toBe(0);
        expect(colDash.data.cashbook.periodOutflowsPaise).toBe(0);
        // Only Member A's 75_000 receipt was collected by collectorId (NOT Member C's 50_000 by treasurerId!)
        expect(colDash.data.cashbook.periodInflowsPaise).toBe(75_000);
        expect(colDash.data.dues.totalPendingPaise).toBe(30_000);
      }

      // 3. SECRETARY -> 403 FORBIDDEN on listAuditLogsAction & audit Excel export
      wireLiveSession(secretaryId, secSessId);
      const secAudit = await listAuditLogsAction({ page: 1, pageSize: 25 });
      expect(secAudit.ok).toBe(false);
      if (!secAudit.ok) expect(secAudit.error.code).toBe("FORBIDDEN");

      const secAuditExcel = await getExcelExport(
        new NextRequest("http://localhost:3000/api/exports/excel?type=audit"),
      );
      expect(secAuditExcel.status).toBe(403);

      // 4. TREASURER -> 200 OK on Excel export + security headers + EXPORT_GENERATED audit row
      wireLiveSession(treasurerId, trSessId);
      const trExcelRes = await getExcelExport(
        new NextRequest(
          `http://localhost:3000/api/exports/excel?type=cashbook&year=${TEST_YEAR}&month=3`,
        ),
      );
      expect(trExcelRes.status).toBe(200);
      expect(trExcelRes.headers.get("content-disposition")).toMatch(
        /^attachment; filename="mahallu-cashbook-2088-03\.xlsx"$/,
      );
      expect(trExcelRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(trExcelRes.headers.get("cache-control")).toBe("no-store");
      const trExcelBytes = Buffer.from(await trExcelRes.arrayBuffer());
      expect(trExcelBytes.subarray(0, 4).toString("hex")).toBe("504b0304");

      // 5. AUDITOR -> 200 OK on Malayalam PDF export + EXPORT_GENERATED audit row + audit log listing
      wireLiveSession(auditorId, audSessId);
      const audPdfRes = await getPdfExport(
        new NextRequest(
          `http://localhost:3000/api/exports/pdf?type=receipt&receiptId=${midnightReceiptId}&lang=bilingual`,
        ),
      );
      expect(audPdfRes.status).toBe(200);
      expect(audPdfRes.headers.get("content-disposition")).toMatch(
        /^attachment; filename="mahallu-receipt-.*-bilingual\.pdf"$/,
      );
      expect(audPdfRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(audPdfRes.headers.get("cache-control")).toBe("no-store");
      const audPdfBytes = Buffer.from(await audPdfRes.arrayBuffer());
      expect(audPdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

      // Verify BOTH EXPORT_GENERATED entries persisted in live PG18 audit_logs
      const trAuditList = await listAuditLogsAction({
        action: "EXPORT_GENERATED",
        actorUserId: treasurerId,
        page: 1,
        pageSize: 25,
      });
      expect(trAuditList.ok).toBe(true);
      if (trAuditList.ok) {
        expect(trAuditList.data.items.length).toBeGreaterThanOrEqual(1);
        expect(trAuditList.data.items[0]!.action).toBe("EXPORT_GENERATED");
        expect(trAuditList.data.items[0]!.entityType).toBe("report");
      }

      const audAuditList = await listAuditLogsAction({
        action: "EXPORT_GENERATED",
        actorUserId: auditorId,
        page: 1,
        pageSize: 25,
      });
      expect(audAuditList.ok).toBe(true);
      if (audAuditList.ok) {
        expect(audAuditList.data.items.length).toBeGreaterThanOrEqual(1);
        expect(audAuditList.data.items[0]!.action).toBe("EXPORT_GENERATED");
      }
    }, 30_000);
  },
);
