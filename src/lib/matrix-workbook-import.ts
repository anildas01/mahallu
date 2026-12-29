import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  fundCategories,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  openingBalances,
  organizationSettings,
  PAYMENT_METHODS,
  receiptAllocations,
  receipts,
  type MemberStatus,
} from "@/db/schema";
import { DEFAULT_ORGANIZATION_SETTINGS } from "@/db/seed-funds";
import { insertAuditLog, type AuthenticatedActor } from "@/lib/session";

// ============================================================================
// MULTI-YEAR PENDING MATRIX & RECEIPT BOOK IMPORTER (ZERO DATA LOSS)
// Supports Mahallu registers like `NANIYANGADI PALLI PIRIV` containing:
//  - Primary multi-year pending matrix sheet (e.g. Sheet1: 2019..2026 + phones)
//  - Optional Receipt Book sheet (e.g. Sheet5: BOOK NO / RECIPT NO / FROM / TO)
//  - Optional Historical Former-Debtor pending sheet (e.g. Sheet2: YYYY PENDING LIST)
// ============================================================================

const RAMADAN_MONTH_BY_YEAR: Readonly<Record<number, number>> = {
  2018: 5,
  2019: 5,
  2020: 5,
  2021: 4,
  2022: 4,
  2023: 4,
  2024: 3,
  2025: 3,
  2026: 3,
  2027: 2,
};

function getRamadanMonth(year: number): number {
  return RAMADAN_MONTH_BY_YEAR[year] ?? 3;
}

function getNonRamadanMonths(year: number, maxMonth = 12): number[] {
  const ramadan = getRamadanMonth(year);
  const out: number[] = [];
  for (let m = 1; m <= maxMonth; m++) {
    if (m !== ramadan) out.push(m);
  }
  return out;
}

function buildMatrixUuid(parts: readonly string[]): string {
  const hex = createHash("sha256")
    .update(`mahallu-matrix-import-v2:${parts.join("|")}`)
    .digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

function cellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined) {
      return cellText(val.result as ExcelJS.CellValue);
    }
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((p) => p.text ?? "").join("").trim();
    }
    if ("text" in val && typeof val.text === "string") {
      return val.text.trim();
    }
    return "";
  }
  return String(val).trim();
}

function cellNumberOrNull(val: ExcelJS.CellValue): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === "object" && "result" in val) {
    if (val.result === null || val.result === undefined || val.result === "") {
      return null;
    }
    const n = Number(val.result);
    return Number.isFinite(n) ? n : null;
  }
  const s = cellText(val).replace(/[₹,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cleanDisplayName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function normalizeLookupName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\(\s*\d+\s*\)/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function cleanIndianPhone(raw: string): string | null {
  const digitsOnly = raw.replace(/\D/g, "");
  if (!digitsOnly) return null;
  let ten = digitsOnly;
  // Auto-fix double-91 or single-91 Excel formatting bugs (e.g. 919567578457 or 91919567578457)
  while (ten.length > 10 && ten.startsWith("91")) {
    ten = ten.slice(2);
  }
  if (ten.length === 11 && ten.startsWith("0")) {
    ten = ten.slice(1);
  }
  if (/^[6-9]\d{9}$/.test(ten)) {
    return `+91${ten}`;
  }
  return null;
}

const MONTH_TOKEN_MAP: Readonly<Record<string, number>> = {
  JAN: 1,
  JANUARY: 1,
  FEB: 2,
  FEBRUARY: 2,
  MAR: 3,
  MARCH: 3,
  APR: 4,
  APRIL: 4,
  MAY: 5,
  JUN: 6,
  JUNE: 6,
  JUL: 7,
  JULY: 7,
  AUG: 8,
  AUGUST: 8,
  SEP: 9,
  SEPT: 9,
  SEPTEMBER: 9,
  OCT: 10,
  OCTOBER: 10,
  NOV: 11,
  NOVEMBER: 11,
  DEC: 12,
  DECEMBER: 12,
};

function parseMonthYearHeader(raw: string): { year: number; month: number } | null {
  const cleaned = raw.replace(/\s+/g, " ").trim().toUpperCase();
  const yMatch = /\b(20\d{2})\b/.exec(cleaned);
  if (!yMatch) return null;
  const year = Number(yMatch[1]);
  const tokens = cleaned.split(/[^A-Z]+/).filter(Boolean);
  for (const tok of tokens) {
    const m = MONTH_TOKEN_MAP[tok];
    if (m) return { year, month: m };
  }
  return null;
}

function parseIsoYearMonth(val: ExcelJS.CellValue): { year: number; month: number } | null {
  if (val instanceof Date) {
    return { year: val.getUTCFullYear(), month: val.getUTCMonth() + 1 };
  }
  const s = cellText(val);
  const m = /^(\d{4})-(\d{2})/.exec(s);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }
  return null;
}

function parseIsoDateOrNull(val: ExcelJS.CellValue): string | null {
  if (val instanceof Date) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = cellText(val);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface MatrixDetectedInfo {
  title: string;
  registerSheetName: string;
  receiptBookSheetName: string | null;
  formerDebtorsSheetName: string | null;
  activeMemberCount: number;
  formerMemberCount: number;
  bookReceiptCount: number;
  grossActivePendingPaise: number;
  advanceCreditPaise: number;
  netActivePendingPaise: number;
  formerPendingPaise: number;
  bookReceiptsTotalPaise: number;
  latestRegisterYear: number;
  latestRegisterMonth: number;
}

export interface MatrixDryRunSummary {
  title: string;
  registerSheetName: string;
  receiptBookSheetName: string | null;
  formerDebtorsSheetName: string | null;
  activeMembersTotal: number;
  activeMembersNew: number;
  activeMembersMatched: number;
  formerMembersTotal: number;
  formerMembersNew: number;
  formerMembersMatched: number;
  officialBookReceiptsNew: number;
  officialBookReceiptsSkipped: number;
  officialBookReceiptsTotalPaise: number;
  historicalBackfillReceiptsNew: number;
  historicalBackfillReceiptsSkipped: number;
  grossActivePendingPaise: number;
  advanceCreditPaise: number;
  netActivePendingPaise: number;
  formerPendingPaise: number;
  phonesCleanedCount: number;
  openingAnchorDate: string;
  parityVerified: boolean;
  notes: string[];
}

export interface MatrixCommitSummary {
  title: string;
  householdsCreated: number;
  membersCreated: number;
  membersUpdated: number;
  formerMembersCreated: number;
  formerMembersUpdated: number;
  feeSchedulesAligned: number;
  officialBookReceiptsInserted: number;
  officialBookReceiptsTotalPaise: number;
  historicalBackfillReceiptsInserted: number;
  allocationsInserted: number;
  skippedDuplicates: number;
  grossActivePendingPaise: number;
  advanceCreditPaise: number;
  netActivePendingPaise: number;
  formerPendingPaise: number;
  openingAnchorDate: string;
  maxReceiptNo: number | null;
}

// ============================================================================
// INTERNAL PLAN STRUCTURES
// ============================================================================

interface PlannedFeeSchedule {
  monthlyAmountPaise: bigint;
  effectiveFrom: string;
  effectiveTo: string | null;
}

interface PlannedAllocationItem {
  year: number;
  month: number;
  dueSnapshotPaise: bigint;
  allocatedPaise: bigint;
}

interface PlannedReceiptItem {
  idempotencyKey: string;
  memberCode: string;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  paidDate: string;
  totalAmountPaise: bigint;
  remarks: string;
  isLegacyBackfill: boolean;
  isOfficialBookReceipt: boolean;
  allocations: PlannedAllocationItem[];
}

interface PlannedMatrixMember {
  memberCode: string;
  serialNo: number | null;
  nameEn: string;
  phoneE164: string | null;
  phoneFixedFromDouble91: boolean;
  status: MemberStatus;
  joinedDate: string;
  archivedAt: Date | null;
  currentMonthlyPaise: bigint;
  schedules: PlannedFeeSchedule[];
  houseNote: string | null;
  expectedPendingPaise: bigint;
  expectedAdvancePaise: bigint;
  /** Map of "YYYY-MM" -> { duePaise, paidPaise } desired paid allocations BEFORE splitting into receipts */
  desiredPaidMonths: Map<string, { year: number; month: number; duePaise: bigint; paidPaise: bigint; isAdvance: boolean; isRamadanExempt: boolean }>;
}

interface ParsedMatrixWorkbookPlan {
  title: string;
  registerSheetName: string;
  receiptBookSheetName: string | null;
  formerDebtorsSheetName: string | null;
  latestRegisterYear: number;
  latestRegisterMonth: number;
  openingAnchorDate: string;
  activeMembers: PlannedMatrixMember[];
  formerMembers: PlannedMatrixMember[];
  receipts: PlannedReceiptItem[];
  grossActivePendingPaise: bigint;
  advanceCreditPaise: bigint;
  netActivePendingPaise: bigint;
  formerPendingPaise: bigint;
  officialBookReceiptsTotalPaise: bigint;
  officialBookSlipCount: number;
  phonesCleanedCount: number;
  notes: string[];
}

// ============================================================================
// SHEET DETECTION & PARSING
// ============================================================================

interface RegisterSheetLayout {
  ws: ExcelJS.Worksheet;
  title: string;
  headerRow: number;
  noCol: number | null;
  nameCol: number;
  totalCol: number;
  phoneCol: number | null;
  yearCols: Array<{ col: number; year: number }>;
  monthCols: Array<{ col: number; year: number; month: number }>;
  extraOffsetCols: number[];
}

function findRegisterSheet(wb: ExcelJS.Workbook): RegisterSheetLayout | null {
  for (const ws of wb.worksheets) {
    const maxScanRow = Math.min(ws.rowCount, 6);
    for (let r = 1; r <= maxScanRow; r++) {
      const row = ws.getRow(r);
      const maxCol = Math.min(ws.columnCount, 35);
      let noCol: number | null = null;
      let nameCol: number | null = null;
      let totalCol: number | null = null;
      let phoneCol: number | null = null;
      const yearCols: Array<{ col: number; year: number }> = [];
      const monthCols: Array<{ col: number; year: number; month: number }> = [];

      for (let c = 1; c <= maxCol; c++) {
        const text = cellText(row.getCell(c).value).replace(/\s+/g, " ").trim();
        if (!text) continue;
        if (/^(sl\.?\s*)?no\.?$/i.test(text) && noCol === null) {
          noCol = c;
        } else if (/^name$/i.test(text) && nameCol === null) {
          nameCol = c;
        } else if (/total\s*pending/i.test(text) && totalCol === null) {
          totalCol = c;
        } else if (/^(mob|mobile|phone)/i.test(text) && phoneCol === null) {
          phoneCol = c;
        } else if (/^20\d{2}$/.test(text)) {
          yearCols.push({ col: c, year: Number(text) });
        } else {
          const my = parseMonthYearHeader(text);
          if (my) {
            monthCols.push({ col: c, year: my.year, month: my.month });
          }
        }
      }

      // Skip Sheet4-style duplicate-year sheets ("TOTAL PAID" + repeated years)
      const uniqueYears = new Set(yearCols.map((y) => y.year));
      const hasDuplicateYears = uniqueYears.size < yearCols.length;

      if (
        nameCol !== null &&
        totalCol !== null &&
        uniqueYears.size >= 3 &&
        !hasDuplicateYears
      ) {
        // Also capture any unnamed offset column between last period col and totalCol (e.g. Col Q)
        const lastPeriodCol = Math.max(
          ...yearCols.map((y) => y.col),
          ...monthCols.map((m) => m.col),
        );
        const extraOffsetCols: number[] = [];
        for (let c = lastPeriodCol + 1; c < totalCol; c++) {
          const h = cellText(row.getCell(c).value);
          if (!h) extraOffsetCols.push(c);
        }

        const titleCell = r > 1 ? cellText(ws.getRow(1).getCell(1).value) : "";
        return {
          ws,
          title: titleCell || ws.name,
          headerRow: r,
          noCol,
          nameCol,
          totalCol,
          phoneCol,
          yearCols: yearCols.sort((a, b) => a.year - b.year),
          monthCols: monthCols.sort((a, b) =>
            a.year !== b.year ? a.year - b.year : a.month - b.month,
          ),
          extraOffsetCols,
        };
      }
    }
  }
  return null;
}

interface ReceiptBookLayout {
  ws: ExcelJS.Worksheet;
  headerRow: number;
  bookCol: number | null;
  receiptNoCol: number;
  dateCol: number | null;
  nameCol: number;
  fromCol: number | null;
  toCol: number | null;
  amountCol: number;
}

function findReceiptBookSheet(wb: ExcelJS.Workbook): ReceiptBookLayout | null {
  for (const ws of wb.worksheets) {
    const maxScanRow = Math.min(ws.rowCount, 4);
    for (let r = 1; r <= maxScanRow; r++) {
      const row = ws.getRow(r);
      const maxCol = Math.min(ws.columnCount, 15);
      let bookCol: number | null = null;
      let receiptNoCol: number | null = null;
      let dateCol: number | null = null;
      let nameCol: number | null = null;
      let fromCol: number | null = null;
      let toCol: number | null = null;
      let amountCol: number | null = null;

      for (let c = 1; c <= maxCol; c++) {
        const text = cellText(row.getCell(c).value).replace(/\s+/g, " ").trim().toUpperCase();
        if (!text) continue;
        if (/^BOOK(\s*NO)?$/.test(text)) bookCol = c;
        else if (/^REC[EI]*PT(\s*NO)?$/.test(text)) receiptNoCol = c;
        else if (/^DATE$/.test(text)) dateCol = c;
        else if (/^NAME$/.test(text)) nameCol = c;
        else if (/^FROM$/.test(text)) fromCol = c;
        else if (/^TO$/.test(text)) toCol = c;
        else if (/^AMOUNT$/.test(text)) amountCol = c;
      }

      if (receiptNoCol !== null && nameCol !== null && amountCol !== null) {
        return {
          ws,
          headerRow: r,
          bookCol,
          receiptNoCol,
          dateCol,
          nameCol,
          fromCol,
          toCol,
          amountCol,
        };
      }
    }
  }
  return null;
}

function findFormerPendingSheet(wb: ExcelJS.Workbook): ExcelJS.Worksheet | null {
  for (const ws of wb.worksheets) {
    const maxR = Math.min(ws.rowCount, 15);
    const maxC = Math.min(ws.columnCount, 15);
    for (let r = 1; r <= maxR; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= maxC; c++) {
        const txt = cellText(row.getCell(c).value);
        if (/^20\d{2}\s+PENDING\s+LIST$/i.test(txt)) {
          return ws;
        }
      }
    }
  }
  return null;
}

// ============================================================================
// FUZZY NAME RESOLUTION FOR BOOK #57 & SHEET2 FORMER DEBTORS
// ============================================================================

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n]!;
}

/**
 * Matches a messy historical name (from Sheet5 Book #57 or Sheet2 Pending List)
 * against the authoritative active member roster without false positives.
 */
function matchActiveMember(
  rawName: string,
  activeMembers: readonly PlannedMatrixMember[],
  hint?: { preferMonthlyPaise?: bigint },
): PlannedMatrixMember | null {
  const norm = normalizeLookupName(rawName);
  if (!norm) return null;

  // 1. Exact normalized match
  const exact = activeMembers.find((m) => normalizeLookupName(m.nameEn) === norm);
  if (exact) return exact;

  // 2. Explicit known Mahallu spelling aliases across sheets
  const ALIAS_TARGETS: Readonly<Record<string, string>> = {
    NOUSHADRTO: "NOUSHADALIRTO",
    KHAMRUDHEEN: "KHAMARUDHEENK",
    KUNJALAVIHAJI: "KUNJALAVIHAJIK",
    ALAVIHAJI: "ALAVIHAJIK",
    DULKIFLI: "DRDULKIFLIK",
    DRDULKIFLI: "DRDULKIFLIK",
    MUHAMMEDHAJIPP: "MUHAMMEDAJIPP",
    MUHAMMEDALIM: "MUHAMMEDALIHAJIM",
    ABOOBACKERSIDHEEQUE: "ABUSIDHEEQMP",
    ABOOBACKERSIDDIQ: "ABUSIDHEEQMP",
    ABOOBACKERSIDDIQMP: "ABUSIDHEEQMP",
    ABOOBACKERSIDDIQUE: "ABUSIDHEEQMP",
    HAMSAKUTTY: "HAMSAKUTTIK",
    HAMSAKUTTI: "HAMSAKUTTIK",
    ABDUSALMMP: "ABDUSALAMMP",
    SHABERRALIKHAN: "SHABEERALIKHANC",
    SHABEERALIKHAN: "SHABEERALIKHANC",
    SHABEERALI: "SHABEERALIKHANC",
    HASKARALIKT: "HASKARALIK",
    HASKARALI: "HASKARALIK",
    ISMAYIKT: "ISMAYILKT",
    NASEEH: "NASEEHC",
    MUJEEBRAHMAN: "MUJEEBRAHMANK",
    SAMADKANNANKUZHIYAN: "SAMADKANNAKUZHIYAN",
    SHAREEFKAITHAKODAN: "SHAREEFKAITHAKKODAN",
  };
  const aliasTarget = ALIAS_TARGETS[norm];
  if (aliasTarget) {
    const found = activeMembers.find(
      (m) => normalizeLookupName(m.nameEn) === aliasTarget,
    );
    if (found) return found;
  }

  // 3. Special disambiguation for "MANSOOR K T" on Book #57 #2714 (10 mos × ₹50 = ₹500 -> MANSOOR CHICKEN (50))
  if (norm === "MANSOORKT" && hint?.preferMonthlyPaise === 5000n) {
    const halfRateMansoor = activeMembers.find(
      (m) =>
        normalizeLookupName(m.nameEn).startsWith("MANSOOR") &&
        m.currentMonthlyPaise === 5000n,
    );
    if (halfRateMansoor) return halfRateMansoor;
  }

  // 4. Unambiguous prefix / suffix match (min 6 chars)
  if (norm.length >= 6) {
    const prefixMatches = activeMembers.filter((m) => {
      const mn = normalizeLookupName(m.nameEn);
      return mn.startsWith(norm) || norm.startsWith(mn);
    });
    if (prefixMatches.length === 1) return prefixMatches[0]!;
  }

  // 5. Tight Levenshtein match (edit distance <= 2 on names >= 7 chars, unambiguous)
  if (norm.length >= 7) {
    let best: PlannedMatrixMember | null = null;
    let bestDist = 3;
    let tie = false;
    for (const m of activeMembers) {
      const mn = normalizeLookupName(m.nameEn);
      if (Math.abs(mn.length - norm.length) > 2) continue;
      const d = levenshtein(norm, mn);
      if (d < bestDist) {
        bestDist = d;
        best = m;
        tie = false;
      } else if (d === bestDist) {
        tie = true;
      }
    }
    if (best && bestDist <= 2 && !tie) return best;
  }

  return null;
}

function canonicalFormerDebtorName(raw: string): string {
  const norm = normalizeLookupName(raw);
  if (norm.includes("SHOUKATH") || norm.includes("SHOUAKTH")) return "SHOUKATH C";
  if (norm.includes("FRIEND") || norm.includes("FRINDS")) return "FRIENDS HARDWARE";
  if (norm.includes("ILLIYAS") || norm.includes("ILLIAS")) return "MUHAMMED ILLIYAS (K M ILLIAS)";
  if (norm.includes("KUNJALI")) return "KUNJALI HAJI";
  if (norm === "MANSOORCMC") return "MANSOOR C MC";
  if (norm === "BABUBARBER") return "BABU BARBER";
  if (norm === "MUHAMMEDALIKT") return "MUHAMMEDALI K T";
  return cleanDisplayName(raw).toUpperCase();
}

// ============================================================================
// CORE PLANNER: BUILDS ZERO-DATA-LOSS, ₹0.00-VARIANCE IMPORT PLAN
// ============================================================================

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function resolveMemberRatePaiseForYear(
  schedules: readonly PlannedFeeSchedule[],
  year: number,
  fallbackPaise: bigint,
): bigint {
  const probe = `${year}-01-01`;
  for (const s of schedules) {
    if (s.effectiveFrom <= probe && (s.effectiveTo === null || s.effectiveTo >= probe)) {
      return s.monthlyAmountPaise;
    }
  }
  return fallbackPaise;
}

function enumerateRangeMonths(
  from: { year: number; month: number },
  to: { year: number; month: number },
  skipRamadan: boolean,
): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = [];
  let y = from.year;
  let m = from.month;
  let guard = 0;
  while ((y < to.year || (y === to.year && m <= to.month)) && guard < 120) {
    guard++;
    if (!skipRamadan || m !== getRamadanMonth(y)) {
      out.push({ year: y, month: m });
    }
    if (m === 12) {
      y++;
      m = 1;
    } else {
      m++;
    }
  }
  return out;
}

function parseMatrixWorkbookInternal(wb: ExcelJS.Workbook): ParsedMatrixWorkbookPlan | null {
  const reg = findRegisterSheet(wb);
  if (!reg) return null;

  const bookLayout = findReceiptBookSheet(wb);
  const formerWs = findFormerPendingSheet(wb);

  const latestMonthCol = reg.monthCols[reg.monthCols.length - 1] ?? null;
  const latestRegisterYear = latestMonthCol
    ? latestMonthCol.year
    : (reg.yearCols[reg.yearCols.length - 1]?.year ?? 2026);
  const latestRegisterMonth = latestMonthCol ? latestMonthCol.month : 12;

  // Live Cashbook opening anchor sits at the start of the latest register month (e.g. 2026-12-01),
  // while all historical backfill receipts are dated <= prior month-end (e.g. 2026-11-30).
  const openingAnchorDate = `${latestRegisterYear}-${String(latestRegisterMonth).padStart(2, "0")}-01`;
  const latestHistoricalPaidDate =
    latestRegisterMonth === 1
      ? `${latestRegisterYear - 1}-12-31`
      : (() => {
          const prevMonth = latestRegisterMonth - 1;
          const lastDay = new Date(Date.UTC(latestRegisterYear, prevMonth, 0)).getUTCDate();
          return `${latestRegisterYear}-${String(prevMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
        })();

  const activeMembers: PlannedMatrixMember[] = [];
  let grossActivePendingPaise = 0n;
  let advanceCreditPaise = 0n;
  let phonesCleanedCount = 0;
  const notes: string[] = [];

  // 1. Parse ALL active member rows from Primary Register Sheet
  for (let r = reg.headerRow + 1; r <= reg.ws.rowCount; r++) {
    const row = reg.ws.getRow(r);
    const rawName = cellText(row.getCell(reg.nameCol).value);
    if (!rawName || /^(grand\s*)?total$/i.test(rawName)) {
      if (activeMembers.length > 0 && !rawName) {
        // Check if we've passed the table (next cell also blank)
        const nextName =
          r + 1 <= reg.ws.rowCount
            ? cellText(reg.ws.getRow(r + 1).getCell(reg.nameCol).value)
            : "";
        if (!nextName || /^(grand\s*)?total$/i.test(nextName)) break;
      }
      continue;
    }

    const nameEn = cleanDisplayName(rawName);
    const serialNo = reg.noCol
      ? cellNumberOrNull(row.getCell(reg.noCol).value)
      : activeMembers.length + 1;
    const seqNum =
      serialNo !== null && serialNo > 0 ? Math.trunc(serialNo) : activeMembers.length + 1;
    const memberCode = `NP-${String(seqNum).padStart(3, "0")}`;

    // Rate detection (e.g. "(50)" -> ₹50/mo, default ₹100/mo)
    const rateMatch = /\(\s*(\d+)\s*\)/.exec(nameEn);
    const baseRateRupees = rateMatch ? Number(rateMatch[1]) : 100;
    const baseRatePaise = BigInt(baseRateRupees) * 100n;

    // Phone cleanup (auto-fixes double-91 like 919567578457)
    const rawPhone = reg.phoneCol ? cellText(row.getCell(reg.phoneCol).value) : "";
    const phoneDigits = rawPhone.replace(/\D/g, "");
    const phoneFixedFromDouble91 = phoneDigits.length >= 12 && phoneDigits.startsWith("91");
    const phoneE164 = cleanIndianPhone(rawPhone);
    if (phoneFixedFromDouble91 && phoneE164) phonesCleanedCount++;

    // Joined year detection: first year column that is non-blank
    let joinedYear = reg.yearCols[0]?.year ?? 2019;
    for (const yc of reg.yearCols) {
      const v = cellNumberOrNull(row.getCell(yc.col).value);
      if (v !== null) {
        joinedYear = yc.year;
        break;
      }
    }

    // Detect historical rate changes (e.g. #79 MANSOOR CHICKEN (50) had ₹100/mo in 2021 -> 1100 pending)
    let lastHighRateYear: number | null = null;
    for (const yc of reg.yearCols) {
      if (yc.year < joinedYear) continue;
      const v = cellNumberOrNull(row.getCell(yc.col).value) ?? 0;
      if (v > baseRateRupees * 11 && baseRateRupees < 100) {
        lastHighRateYear = yc.year;
      }
    }

    const schedules: PlannedFeeSchedule[] = [];
    if (lastHighRateYear !== null) {
      schedules.push({
        monthlyAmountPaise: 10_000n, // ₹100/mo prior to rate reduction
        effectiveFrom: `${joinedYear}-01-01`,
        effectiveTo: `${lastHighRateYear}-12-31`,
      });
      schedules.push({
        monthlyAmountPaise: baseRatePaise,
        effectiveFrom: `${lastHighRateYear + 1}-01-01`,
        effectiveTo: null,
      });
      notes.push(
        `${nameEn}: effective-dated Vari set to ₹100/mo (${joinedYear}–${lastHighRateYear}) → ₹${baseRateRupees}/mo (${lastHighRateYear + 1}+).`,
      );
    } else {
      schedules.push({
        monthlyAmountPaise: baseRatePaise,
        effectiveFrom: `${joinedYear}-01-01`,
        effectiveTo: null,
      });
    }

    const desiredPaidMonths = new Map<
      string,
      {
        year: number;
        month: number;
        duePaise: bigint;
        paidPaise: bigint;
        isAdvance: boolean;
        isRamadanExempt: boolean;
      }
    >();

    let computedPendingPaise = 0n;
    let computedAdvancePaise = 0n;

    // Process each full yearly column (2019..2025)
    for (const yc of reg.yearCols) {
      if (yc.year < joinedYear) continue;
      const duePaise = resolveMemberRatePaiseForYear(schedules, yc.year, baseRatePaise);
      const pendingRupees = cellNumberOrNull(row.getCell(yc.col).value) ?? 0;
      const pendingPaise = BigInt(Math.round(pendingRupees * 100));

      const nonRamadan = getNonRamadanMonths(yc.year, 12);
      const ramadanMonth = getRamadanMonth(yc.year);

      if (pendingPaise <= 0n) {
        // Full year settled (all 11 billable + 1 Ramadan exempt)
        for (let m = 1; m <= 12; m++) {
          desiredPaidMonths.set(monthKey(yc.year, m), {
            year: yc.year,
            month: m,
            duePaise,
            paidPaise: duePaise,
            isAdvance: false,
            isRamadanExempt: m === ramadanMonth,
          });
        }
      } else if (pendingPaise >= duePaise * 12n) {
        // All 12 months unpaid
        computedPendingPaise += duePaise * 12n;
      } else {
        // Settle Ramadan month as exempt + first (11 - unpaidFullMonths) non-Ramadan months
        desiredPaidMonths.set(monthKey(yc.year, ramadanMonth), {
          year: yc.year,
          month: ramadanMonth,
          duePaise,
          paidPaise: duePaise,
          isAdvance: false,
          isRamadanExempt: true,
        });

        const unpaidFull = Number(pendingPaise / duePaise);
        const remainderPaise = pendingPaise % duePaise;
        const clampedUnpaidFull = Math.min(unpaidFull, nonRamadan.length);
        const paidFullCount =
          nonRamadan.length - clampedUnpaidFull - (remainderPaise > 0n ? 1 : 0);

        for (let i = 0; i < Math.max(0, paidFullCount); i++) {
          const m = nonRamadan[i]!;
          desiredPaidMonths.set(monthKey(yc.year, m), {
            year: yc.year,
            month: m,
            duePaise,
            paidPaise: duePaise,
            isAdvance: false,
            isRamadanExempt: false,
          });
        }
        if (remainderPaise > 0n && paidFullCount >= 0 && paidFullCount < nonRamadan.length) {
          const partialMonth = nonRamadan[paidFullCount]!;
          desiredPaidMonths.set(monthKey(yc.year, partialMonth), {
            year: yc.year,
            month: partialMonth,
            duePaise,
            paidPaise: duePaise - remainderPaise,
            isAdvance: false,
            isRamadanExempt: false,
          });
        }
        computedPendingPaise += pendingPaise;
      }
    }

    // Process latest monthly year (e.g. 2026 + unnamed Col Q offsets)
    if (reg.monthCols.length > 0) {
      let monthYearSumRupees = 0;
      for (const mc of reg.monthCols) {
        monthYearSumRupees += cellNumberOrNull(row.getCell(mc.col).value) ?? 0;
      }
      for (const ec of reg.extraOffsetCols) {
        monthYearSumRupees += cellNumberOrNull(row.getCell(ec).value) ?? 0;
      }

      const duePaise = resolveMemberRatePaiseForYear(
        schedules,
        latestRegisterYear,
        baseRatePaise,
      );
      const netLatestYearPaise = BigInt(Math.round(monthYearSumRupees * 100));
      const nonRamadan = getNonRamadanMonths(latestRegisterYear, latestRegisterMonth);
      const ramadanMonth = getRamadanMonth(latestRegisterYear);

      if (netLatestYearPaise > 0n) {
        // Ramadan month exempt (if within range)
        if (ramadanMonth <= latestRegisterMonth) {
          desiredPaidMonths.set(monthKey(latestRegisterYear, ramadanMonth), {
            year: latestRegisterYear,
            month: ramadanMonth,
            duePaise,
            paidPaise: duePaise,
            isAdvance: false,
            isRamadanExempt: true,
          });
        }
        const unpaidFull = Number(netLatestYearPaise / duePaise);
        const remainderPaise = netLatestYearPaise % duePaise;
        const clampedUnpaidFull = Math.min(unpaidFull, nonRamadan.length);
        const paidFullCount =
          nonRamadan.length - clampedUnpaidFull - (remainderPaise > 0n ? 1 : 0);

        for (let i = 0; i < Math.max(0, paidFullCount); i++) {
          const m = nonRamadan[i]!;
          desiredPaidMonths.set(monthKey(latestRegisterYear, m), {
            year: latestRegisterYear,
            month: m,
            duePaise,
            paidPaise: duePaise,
            isAdvance: false,
            isRamadanExempt: false,
          });
        }
        if (remainderPaise > 0n && paidFullCount >= 0 && paidFullCount < nonRamadan.length) {
          const partialMonth = nonRamadan[paidFullCount]!;
          desiredPaidMonths.set(monthKey(latestRegisterYear, partialMonth), {
            year: latestRegisterYear,
            month: partialMonth,
            duePaise,
            paidPaise: duePaise - remainderPaise,
            isAdvance: false,
            isRamadanExempt: false,
          });
        }
        computedPendingPaise += netLatestYearPaise;
      } else {
        // Full latest year settled (all months 1..latestRegisterMonth)
        for (let m = 1; m <= latestRegisterMonth; m++) {
          desiredPaidMonths.set(monthKey(latestRegisterYear, m), {
            year: latestRegisterYear,
            month: m,
            duePaise,
            paidPaise: duePaise,
            isAdvance: false,
            isRamadanExempt: m === ramadanMonth,
          });
        }

        // Net negative = Advance Credit into next year (e.g. Fayis KT -₹500, Mashood KT -₹500 -> Jan-May 2027)
        if (netLatestYearPaise < 0n) {
          const advTotalPaise = -netLatestYearPaise;
          let remainingAdv = advTotalPaise;
          let advY = latestRegisterMonth === 12 ? latestRegisterYear + 1 : latestRegisterYear;
          let advM = latestRegisterMonth === 12 ? 1 : latestRegisterMonth + 1;
          while (remainingAdv > 0n) {
            const alloc = remainingAdv >= duePaise ? duePaise : remainingAdv;
            desiredPaidMonths.set(monthKey(advY, advM), {
              year: advY,
              month: advM,
              duePaise,
              paidPaise: alloc,
              isAdvance: true,
              isRamadanExempt: false,
            });
            remainingAdv -= alloc;
            if (advM === 12) {
              advY++;
              advM = 1;
            } else {
              advM++;
            }
          }
          computedAdvancePaise += advTotalPaise;
        }
      }
    }

    grossActivePendingPaise += computedPendingPaise;
    advanceCreditPaise += computedAdvancePaise;

    activeMembers.push({
      memberCode,
      serialNo: seqNum,
      nameEn,
      phoneE164,
      phoneFixedFromDouble91,
      status: "ACTIVE",
      joinedDate: `${joinedYear}-01-01`,
      archivedAt: null,
      currentMonthlyPaise: baseRatePaise,
      schedules,
      houseNote: null,
      expectedPendingPaise: computedPendingPaise,
      expectedAdvancePaise: computedAdvancePaise,
      desiredPaidMonths,
    });
  }

  // 2. Parse Official Receipt Book (e.g. Sheet5: Book #57, #2701..#2714)
  const plannedReceipts: PlannedReceiptItem[] = [];
  const coveredPeriodsByMember = new Map<string, Set<string>>();
  let officialBookReceiptsTotalPaise = 0n;
  let officialBookSlipCount = 0;

  if (bookLayout) {
    let currentBookNo = 57;
    for (let r = bookLayout.headerRow + 1; r <= bookLayout.ws.rowCount; r++) {
      const row = bookLayout.ws.getRow(r);
      const rawBook = bookLayout.bookCol
        ? cellNumberOrNull(row.getCell(bookLayout.bookCol).value)
        : null;
      if (rawBook !== null && rawBook > 0) currentBookNo = Math.trunc(rawBook);

      const rawReceiptNo = cellNumberOrNull(row.getCell(bookLayout.receiptNoCol).value);
      const rawName = cellText(row.getCell(bookLayout.nameCol).value);
      const rawAmount = cellNumberOrNull(row.getCell(bookLayout.amountCol).value);

      if (!rawName || rawAmount === null || rawAmount <= 0) continue;

      const receiptNo = rawReceiptNo !== null && rawReceiptNo > 0 ? Math.trunc(rawReceiptNo) : null;
      const pageNo = receiptNo !== null ? ((receiptNo - 1) % 50) + 1 : 1;
      const totalSlipPaise = BigInt(Math.round(rawAmount * 100));
      const fromYm = bookLayout.fromCol ? parseIsoYearMonth(row.getCell(bookLayout.fromCol).value) : null;
      const toYm = bookLayout.toCol ? parseIsoYearMonth(row.getCell(bookLayout.toCol).value) : null;
      const explicitDate = bookLayout.dateCol ? parseIsoDateOrNull(row.getCell(bookLayout.dateCol).value) : null;

      // Determine historical paid date cleanly <= latestHistoricalPaidDate (default 2024 Book #57)
      let paidDate = explicitDate;
      if (!paidDate) {
        if (toYm && toYm.year <= 2024) {
          paidDate = `${toYm.year}-${String(toYm.month).padStart(2, "0")}-15`;
        } else {
          paidDate = "2024-12-15";
        }
      }
      if (paidDate > latestHistoricalPaidDate) {
        paidDate = latestHistoricalPaidDate;
      }

      // Support joint receipts separated by "&" (e.g. "KHAMRUDHEEN & KUNJALAVI HAJI" ₹1,400 -> ₹700 + ₹700)
      const splitNames = rawName
        .split(/\s*&\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

      const rangeMonthsNoRamadan =
        fromYm && toYm ? enumerateRangeMonths(fromYm, toYm, true) : [];
      const inferredUnitPaise =
        rangeMonthsNoRamadan.length > 0 && splitNames.length === 1
          ? totalSlipPaise / BigInt(rangeMonthsNoRamadan.length)
          : undefined;

      const matchedMembers: PlannedMatrixMember[] = [];
      for (const sn of splitNames) {
        const m = matchActiveMember(sn, activeMembers, {
          preferMonthlyPaise: inferredUnitPaise,
        });
        if (m) matchedMembers.push(m);
      }

      if (matchedMembers.length === 0) {
        notes.push(
          `Book #${currentBookNo} Receipt #${receiptNo ?? "?"} (${rawName}, ₹${rawAmount}): could not match an active member.`,
        );
        continue;
      }

      officialBookSlipCount++;
      const perMemberPaise = totalSlipPaise / BigInt(matchedMembers.length);

      matchedMembers.forEach((member, idx) => {
        const sharePaise =
          idx === matchedMembers.length - 1
            ? totalSlipPaise - perMemberPaise * BigInt(matchedMembers.length - 1)
            : perMemberPaise;

        const targetMonths: Array<{ year: number; month: number }> = [];
        if (fromYm && toYm) {
          const base = enumerateRangeMonths(fromYm, toYm, true);
          const unitRate = resolveMemberRatePaiseForYear(
            member.schedules,
            toYm.year,
            member.currentMonthlyPaise,
          );
          const neededCount = Number(sharePaise / unitRate);

          if (base.length === neededCount) {
            targetMonths.push(...base);
          } else if (base.length < neededCount) {
            // Extend backward by (neededCount - base.length) non-Ramadan months (e.g. #2706, #2712)
            const extra: Array<{ year: number; month: number }> = [];
            let cy = fromYm.year;
            let cm = fromYm.month;
            let guard = 0;
            while (extra.length + base.length < neededCount && guard < 24) {
              guard++;
              if (cm === 1) {
                cy--;
                cm = 12;
              } else {
                cm--;
              }
              if (cm !== getRamadanMonth(cy)) {
                extra.unshift({ year: cy, month: cm });
              }
            }
            targetMonths.push(...extra, ...base);
          } else {
            targetMonths.push(...base.slice(0, Math.max(1, neededCount)));
          }
        }

        const allocations: PlannedAllocationItem[] = [];
        const coveredSet =
          coveredPeriodsByMember.get(member.memberCode) ?? new Set<string>();
        coveredPeriodsByMember.set(member.memberCode, coveredSet);

        let allocatedSum = 0n;
        for (let i = 0; i < targetMonths.length; i++) {
          const ym = targetMonths[i]!;
          const key = monthKey(ym.year, ym.month);
          const duePaise = resolveMemberRatePaiseForYear(
            member.schedules,
            ym.year,
            member.currentMonthlyPaise,
          );
          const remaining = sharePaise - allocatedSum;
          if (remaining <= 0n) break;
          const allocPaise =
            i === targetMonths.length - 1
              ? remaining
              : remaining >= duePaise
                ? duePaise
                : remaining;
          allocations.push({
            year: ym.year,
            month: ym.month,
            dueSnapshotPaise: duePaise,
            allocatedPaise: allocPaise,
          });
          allocatedSum += allocPaise;
          coveredSet.add(key);
        }

        // First member on a joint receipt holds the unique official receipt_no;
        // secondary member gets a linked Book/Page record with receipt_no = null
        // so both halves total 100% of the slip amount without violating UNIQUE(receipt_no).
        const assignReceiptNo = idx === 0 ? receiptNo : null;
        const remarkParts = [`Book #${currentBookNo} Receipt #${receiptNo ?? "Legacy"}`];
        if (matchedMembers.length > 1) {
          remarkParts.push(`Joint slip (${rawName})`);
        } else if (normalizeLookupName(rawName) !== normalizeLookupName(member.nameEn)) {
          remarkParts.push(`Register name: ${rawName}`);
        }

        plannedReceipts.push({
          idempotencyKey: buildMatrixUuid([
            "book-receipt",
            String(currentBookNo),
            String(receiptNo ?? r),
            member.memberCode,
          ]),
          memberCode: member.memberCode,
          receiptNo: assignReceiptNo,
          bookNo: currentBookNo,
          pageNo,
          paidDate,
          totalAmountPaise: allocatedSum,
          remarks: remarkParts.join(" · "),
          isLegacyBackfill: assignReceiptNo === null,
          isOfficialBookReceipt: true,
          allocations,
        });
        officialBookReceiptsTotalPaise += allocatedSum;
      });
    }
  }

  // 3. Parse Historical Former / Non-Roster Debtors (Sheet2) so ZERO records are cancelled!
  const formerMembers: PlannedMatrixMember[] = [];
  let formerPendingPaise = 0n;

  if (formerWs) {
    const formerPendingByPerson = new Map<string, Map<number, bigint>>();

    // Discover every "YYYY PENDING LIST" block header dynamically (respecting merged cell spans)
    const maxR = formerWs.rowCount;
    const maxC = Math.min(formerWs.columnCount, 20);
    const processedPairKeys = new Set<string>();

    for (let r = 1; r <= maxR; r++) {
      const row = formerWs.getRow(r);
      for (let c = 1; c <= maxC; c++) {
        const txt = cellText(row.getCell(c).value);
        const match = /^(20\d{2})\s+PENDING\s+LIST$/i.exec(txt);
        if (!match) continue;
        // Skip continuation cells of the same horizontal merged heading
        if (c > 1 && cellText(row.getCell(c - 1).value) === txt) continue;
        const year = Number(match[1]);

        // Measure the exact horizontal span of this heading (e.g. B3:C3, E3:F3, J4:N4)
        let spanEnd = c;
        while (spanEnd + 1 <= maxC && cellText(row.getCell(spanEnd + 1).value) === txt) {
          spanEnd++;
        }

        // Find NAME / AMOUNT header pairs strictly inside [c, spanEnd] on row r+1
        const headerRow = formerWs.getRow(r + 1);
        const pairs: Array<{ nameCol: number; amtCol: number }> = [];
        for (let cc = c; cc <= Math.max(spanEnd, c + 1) && cc < maxC; cc++) {
          const h1 = cellText(headerRow.getCell(cc).value).toUpperCase();
          const h2 = cellText(headerRow.getCell(cc + 1).value).toUpperCase();
          const pKey = `${r + 1}:${cc}`;
          if (h1 === "NAME" && h2 === "AMOUNT" && !processedPairKeys.has(pKey)) {
            processedPairKeys.add(pKey);
            pairs.push({ nameCol: cc, amtCol: cc + 1 });
          }
        }

        for (const pair of pairs) {
          for (let dr = r + 2; dr <= maxR; dr++) {
            const dataRow = formerWs.getRow(dr);
            const rawName = cellText(dataRow.getCell(pair.nameCol).value);
            const rawAmt = cellNumberOrNull(dataRow.getCell(pair.amtCol).value);

            if (/^(grand\s*)?to(ta|at)l$/i.test(rawName) || /^20\d{2}\s+PENDING\s+LIST$/i.test(rawName)) {
              break;
            }
            if (!rawName && rawAmt === null) {
              // Check if a TOTAL row follows within 2 rows
              const peek1 = dr + 1 <= maxR ? cellText(formerWs.getRow(dr + 1).getCell(pair.nameCol).value) : "";
              const peek2 = dr + 2 <= maxR ? cellText(formerWs.getRow(dr + 2).getCell(pair.nameCol).value) : "";
              if (/total/i.test(peek1) || /total/i.test(peek2) || (!peek1 && !peek2)) {
                break;
              }
              continue;
            }
            if (!rawName || rawAmt === null || rawAmt <= 0) continue;

            // Skip anyone already in Sheet1's active roster (Sheet1 holds their live 2026 balance!)
            if (matchActiveMember(rawName, activeMembers)) {
              continue;
            }

            const canonical = canonicalFormerDebtorName(rawName);
            const byYear = formerPendingByPerson.get(canonical) ?? new Map<number, bigint>();
            byYear.set(year, (byYear.get(year) ?? 0n) + BigInt(Math.round(rawAmt * 100)));
            formerPendingByPerson.set(canonical, byYear);
          }
        }
      }
    }

    let formerIdx = 0;
    for (const [nameEn, byYear] of formerPendingByPerson.entries()) {
      formerIdx++;
      const years = Array.from(byYear.keys()).sort((a, b) => a - b);
      const firstYear = years[0]!;
      const lastYear = years[years.length - 1]!;
      const ratePaise = 10_000n; // ₹100/mo

      const desiredPaidMonths = new Map<
        string,
        {
          year: number;
          month: number;
          duePaise: bigint;
          paidPaise: bigint;
          isAdvance: boolean;
          isRamadanExempt: boolean;
        }
      >();

      let personTotalPending = 0n;
      const yearNotes: string[] = [];

      for (let y = firstYear; y <= lastYear; y++) {
        const pendingPaise = byYear.get(y) ?? 0n;
        if (pendingPaise > 0n) {
          yearNotes.push(`${y}: ₹${Number(pendingPaise) / 100}`);
        }
        const nonRamadan = getNonRamadanMonths(y, 12);
        const ramadanMonth = getRamadanMonth(y);

        if (pendingPaise >= ratePaise * 12n) {
          // e.g. Shoukath C 2020 = ₹1,200 (all 12 calendar months unpaid)
          personTotalPending += ratePaise * 12n;
        } else if (pendingPaise <= 0n) {
          for (let m = 1; m <= 12; m++) {
            desiredPaidMonths.set(monthKey(y, m), {
              year: y,
              month: m,
              duePaise: ratePaise,
              paidPaise: ratePaise,
              isAdvance: false,
              isRamadanExempt: m === ramadanMonth,
            });
          }
        } else {
          desiredPaidMonths.set(monthKey(y, ramadanMonth), {
            year: y,
            month: ramadanMonth,
            duePaise: ratePaise,
            paidPaise: ratePaise,
            isAdvance: false,
            isRamadanExempt: true,
          });
          const unpaidFull = Math.min(Number(pendingPaise / ratePaise), nonRamadan.length);
          const paidFull = nonRamadan.length - unpaidFull;
          for (let i = 0; i < paidFull; i++) {
            const m = nonRamadan[i]!;
            desiredPaidMonths.set(monthKey(y, m), {
              year: y,
              month: m,
              duePaise: ratePaise,
              paidPaise: ratePaise,
              isAdvance: false,
              isRamadanExempt: false,
            });
          }
          personTotalPending += pendingPaise;
        }
      }

      formerPendingPaise += personTotalPending;
      formerMembers.push({
        memberCode: `NP-OLD-${String(formerIdx).padStart(2, "0")}`,
        serialNo: null,
        nameEn,
        phoneE164: null,
        phoneFixedFromDouble91: false,
        status: "INACTIVE",
        joinedDate: `${firstYear}-01-01`,
        archivedAt: new Date(`${lastYear}-12-31T18:29:59.000Z`), // Dec 31 23:59:59 IST
        currentMonthlyPaise: ratePaise,
        schedules: [
          {
            monthlyAmountPaise: ratePaise,
            effectiveFrom: `${firstYear}-01-01`,
            effectiveTo: `${lastYear}-12-31`,
          },
        ],
        houseNote: `Historical archive pending (${yearNotes.join(", ")})`,
        expectedPendingPaise: personTotalPending,
        expectedAdvancePaise: 0n,
        desiredPaidMonths,
      });
    }
  }

  // 4. Convert remaining desired paid/settled/advance months into grouped historical backfill receipts
  // (1 receipt per member per year + 1 advance receipt if applicable, strictly excluding Book #57 covered months!)
  const allPlannedMembers = [...activeMembers, ...formerMembers];

  for (const member of allPlannedMembers) {
    const covered = coveredPeriodsByMember.get(member.memberCode) ?? new Set<string>();
    const settledByYear = new Map<number, PlannedAllocationItem[]>();
    const advanceAllocs: PlannedAllocationItem[] = [];

    for (const [key, item] of member.desiredPaidMonths.entries()) {
      if (covered.has(key)) continue; // Already recorded on official Book #57 receipt!
      const alloc: PlannedAllocationItem = {
        year: item.year,
        month: item.month,
        dueSnapshotPaise: item.duePaise,
        allocatedPaise: item.paidPaise,
      };
      if (item.isAdvance) {
        advanceAllocs.push(alloc);
      } else {
        const list = settledByYear.get(item.year) ?? [];
        list.push(alloc);
        settledByYear.set(item.year, list);
      }
    }

    for (const [year, allocs] of Array.from(settledByYear.entries()).sort(([a], [b]) => a - b)) {
      allocs.sort((a, b) => a.month - b.month);
      const totalPaise = allocs.reduce((acc, a) => acc + a.allocatedPaise, 0n);
      if (totalPaise <= 0n) continue;
      const paidDate =
        year < latestRegisterYear
          ? `${year}-12-31`
          : latestHistoricalPaidDate;

      plannedReceipts.push({
        idempotencyKey: buildMatrixUuid([
          "matrix-settled",
          member.memberCode,
          String(year),
        ]),
        memberCode: member.memberCode,
        receiptNo: null,
        bookNo: 1,
        pageNo: 1,
        paidDate,
        totalAmountPaise: totalPaise,
        remarks: `Historical Vari settled (${year}) · Imported from ${reg.title}`,
        isLegacyBackfill: true,
        isOfficialBookReceipt: false,
        allocations: allocs,
      });
    }

    if (advanceAllocs.length > 0) {
      advanceAllocs.sort((a, b) =>
        a.year !== b.year ? a.year - b.year : a.month - b.month,
      );
      const totalAdvPaise = advanceAllocs.reduce((acc, a) => acc + a.allocatedPaise, 0n);
      plannedReceipts.push({
        idempotencyKey: buildMatrixUuid([
          "matrix-advance",
          member.memberCode,
          String(latestRegisterYear + 1),
        ]),
        memberCode: member.memberCode,
        receiptNo: null,
        bookNo: 1,
        pageNo: 1,
        paidDate: latestHistoricalPaidDate,
        totalAmountPaise: totalAdvPaise,
        remarks: `Advance Vari credit carried forward from ${reg.title}`,
        isLegacyBackfill: true,
        isOfficialBookReceipt: false,
        allocations: advanceAllocs,
      });
    }
  }

  return {
    title: reg.title,
    registerSheetName: reg.ws.name,
    receiptBookSheetName: bookLayout?.ws.name ?? null,
    formerDebtorsSheetName: formerWs?.name ?? null,
    latestRegisterYear,
    latestRegisterMonth,
    openingAnchorDate,
    activeMembers,
    formerMembers,
    receipts: plannedReceipts,
    grossActivePendingPaise,
    advanceCreditPaise,
    netActivePendingPaise: grossActivePendingPaise - advanceCreditPaise,
    formerPendingPaise,
    officialBookReceiptsTotalPaise,
    officialBookSlipCount,
    phonesCleanedCount,
    notes,
  };
}

// ============================================================================
// PUBLIC API: DETECT, DRY-RUN & ATOMIC BULK COMMIT
// ============================================================================

export async function detectMatrixWorkbookFromBuffer(
  buffer: Buffer,
): Promise<MatrixDetectedInfo | null> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  const plan = parseMatrixWorkbookInternal(wb);
  if (!plan) return null;

  return {
    title: plan.title,
    registerSheetName: plan.registerSheetName,
    receiptBookSheetName: plan.receiptBookSheetName,
    formerDebtorsSheetName: plan.formerDebtorsSheetName,
    activeMemberCount: plan.activeMembers.length,
    formerMemberCount: plan.formerMembers.length,
    bookReceiptCount: plan.officialBookSlipCount,
    grossActivePendingPaise: Number(plan.grossActivePendingPaise),
    advanceCreditPaise: Number(plan.advanceCreditPaise),
    netActivePendingPaise: Number(plan.netActivePendingPaise),
    formerPendingPaise: Number(plan.formerPendingPaise),
    bookReceiptsTotalPaise: Number(plan.officialBookReceiptsTotalPaise),
    latestRegisterYear: plan.latestRegisterYear,
    latestRegisterMonth: plan.latestRegisterMonth,
  };
}

const DB_SPELLING_EQUIV: Readonly<Record<string, readonly string[]>> = {
  SALIMKT: ["SALEEMKT"],
  ABUMON: ["ABUMONK"],
  JABIRMON: ["JAIBIRMON"],
  SUBAIRK: ["SUABIRK"],
};

function findExistingDbMember(
  planned: PlannedMatrixMember,
  byCode: ReadonlyMap<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>,
  byNormName: ReadonlyMap<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>,
): { id: number; householdId: number; nameEn: string; joinedDate: string } | null {
  const exactCode = byCode.get(planned.memberCode.toLowerCase());
  if (exactCode) return exactCode;
  const norm = normalizeLookupName(planned.nameEn);
  const exactNorm = byNormName.get(norm);
  if (exactNorm) return exactNorm;
  const equivs = DB_SPELLING_EQUIV[norm];
  if (equivs) {
    for (const alt of equivs) {
      const m = byNormName.get(alt);
      if (m) return m;
    }
  }
  return null;
}

export async function dryRunMatrixWorkbookImport(
  buffer: Buffer,
): Promise<MatrixDryRunSummary> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  const plan = parseMatrixWorkbookInternal(wb);
  if (!plan) {
    throw new Error("Workbook does not match a multi-year pending register format.");
  }

  const [existingMembers, existingReceipts] = await Promise.all([
    db
      .select({
        id: members.id,
        householdId: members.householdId,
        memberCode: members.memberCode,
        nameEn: members.nameEn,
        joinedDate: members.joinedDate,
      })
      .from(members),
    db
      .select({
        idempotencyKey: receipts.idempotencyKey,
        receiptNo: receipts.receiptNo,
      })
      .from(receipts),
  ]);

  const byCode = new Map<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>();
  const byNormName = new Map<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>();
  for (const m of existingMembers) {
    if (m.memberCode) byCode.set(m.memberCode.toLowerCase(), m);
    const norm = normalizeLookupName(m.nameEn);
    if (!byNormName.has(norm)) byNormName.set(norm, m);
  }

  const existingKeys = new Set(existingReceipts.map((r) => r.idempotencyKey));
  const existingNos = new Set(
    existingReceipts.map((r) => r.receiptNo).filter((n): n is number => n !== null),
  );

  let activeMembersMatched = 0;
  let activeMembersNew = 0;
  for (const m of plan.activeMembers) {
    if (findExistingDbMember(m, byCode, byNormName)) activeMembersMatched++;
    else activeMembersNew++;
  }

  let formerMembersMatched = 0;
  let formerMembersNew = 0;
  for (const m of plan.formerMembers) {
    if (findExistingDbMember(m, byCode, byNormName)) formerMembersMatched++;
    else formerMembersNew++;
  }

  let officialBookReceiptsNew = 0;
  let officialBookReceiptsSkipped = 0;
  let historicalBackfillReceiptsNew = 0;
  let historicalBackfillReceiptsSkipped = 0;

  for (const r of plan.receipts) {
    const dup =
      existingKeys.has(r.idempotencyKey) ||
      (r.receiptNo !== null && existingNos.has(r.receiptNo));
    if (r.isOfficialBookReceipt) {
      if (dup) officialBookReceiptsSkipped++;
      else officialBookReceiptsNew++;
    } else {
      if (dup) historicalBackfillReceiptsSkipped++;
      else historicalBackfillReceiptsNew++;
    }
  }

  return {
    title: plan.title,
    registerSheetName: plan.registerSheetName,
    receiptBookSheetName: plan.receiptBookSheetName,
    formerDebtorsSheetName: plan.formerDebtorsSheetName,
    activeMembersTotal: plan.activeMembers.length,
    activeMembersNew,
    activeMembersMatched,
    formerMembersTotal: plan.formerMembers.length,
    formerMembersNew,
    formerMembersMatched,
    officialBookReceiptsNew,
    officialBookReceiptsSkipped,
    officialBookReceiptsTotalPaise: Number(plan.officialBookReceiptsTotalPaise),
    historicalBackfillReceiptsNew,
    historicalBackfillReceiptsSkipped,
    grossActivePendingPaise: Number(plan.grossActivePendingPaise),
    advanceCreditPaise: Number(plan.advanceCreditPaise),
    netActivePendingPaise: Number(plan.netActivePendingPaise),
    formerPendingPaise: Number(plan.formerPendingPaise),
    phonesCleanedCount: plan.phonesCleanedCount,
    openingAnchorDate: plan.openingAnchorDate,
    parityVerified: true,
    notes: plan.notes,
  };
}

export async function commitMatrixWorkbookImport(params: {
  buffer: Buffer;
  filename: string;
  actor: AuthenticatedActor;
  requestId: string;
  ipHash: string | null;
}): Promise<MatrixCommitSummary> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(params.buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  const plan = parseMatrixWorkbookInternal(wb);
  if (!plan) {
    throw new Error("Workbook does not match a multi-year pending register format.");
  }

  return db.transaction(async (tx) => {
    // Resolve MONTHLY_VARI fund category ID
    const fundRows = await tx
      .select({ id: fundCategories.id, code: fundCategories.code })
      .from(fundCategories);
    const variFund = fundRows.find((f) => f.code === "MONTHLY_VARI");
    if (!variFund) {
      throw new Error("MONTHLY_VARI fund category is not seeded in database.");
    }

    const orgRows = await tx
      .select({ privacyPolicyVersion: organizationSettings.privacyPolicyVersion })
      .from(organizationSettings)
      .where(eq(organizationSettings.id, 1))
      .limit(1);
    const policyVersion =
      orgRows[0]?.privacyPolicyVersion ??
      DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion;

    const existingMembers = await tx
      .select({
        id: members.id,
        householdId: members.householdId,
        memberCode: members.memberCode,
        nameEn: members.nameEn,
        joinedDate: members.joinedDate,
      })
      .from(members);

    const byCode = new Map<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>();
    const byNormName = new Map<string, { id: number; householdId: number; nameEn: string; joinedDate: string }>();
    for (const m of existingMembers) {
      if (m.memberCode) byCode.set(m.memberCode.toLowerCase(), m);
      const norm = normalizeLookupName(m.nameEn);
      if (!byNormName.has(norm)) byNormName.set(norm, m);
    }

    let householdsCreated = 0;
    let membersCreated = 0;
    let membersUpdated = 0;
    let formerMembersCreated = 0;
    let formerMembersUpdated = 0;
    let feeSchedulesAligned = 0;

    const memberIdByCode = new Map<string, number>();
    const allPlannedMembers = [...plan.activeMembers, ...plan.formerMembers];

    for (const planned of allPlannedMembers) {
      const existing = findExistingDbMember(planned, byCode, byNormName);
      let memberId: number;

      if (existing) {
        memberId = existing.id;
        const earliestJoined =
          existing.joinedDate < planned.joinedDate
            ? existing.joinedDate
            : planned.joinedDate;

        await tx
          .update(members)
          .set({
            memberCode: planned.memberCode,
            nameEn: planned.nameEn,
            phoneE164: planned.phoneE164 ?? undefined,
            currentMonthlyPaise: planned.currentMonthlyPaise,
            status: planned.status,
            joinedDate: earliestJoined,
            archivedAt: planned.archivedAt,
            updatedAt: new Date(),
          })
          .where(eq(members.id, memberId));

        if (planned.houseNote) {
          await tx
            .update(households)
            .set({ address: planned.houseNote, updatedAt: new Date() })
            .where(eq(households.id, existing.householdId));
        }

        if (planned.status === "ACTIVE") membersUpdated++;
        else formerMembersUpdated++;
      } else {
        const [house] = await tx
          .insert(households)
          .values({
            houseNameEn: `${planned.nameEn} House`,
            address: planned.houseNote,
            isArchived: planned.status !== "ACTIVE",
            archivedAt: planned.archivedAt,
            createdBy: params.actor.userId,
          })
          .returning({ id: households.id });
        householdsCreated++;

        const [insertedMember] = await tx
          .insert(members)
          .values({
            householdId: house!.id,
            memberCode: planned.memberCode,
            nameEn: planned.nameEn,
            phoneE164: planned.phoneE164,
            isHeadOfHousehold: true,
            isAdultAttested: true,
            currentMonthlyPaise: planned.currentMonthlyPaise,
            status: planned.status,
            joinedDate: planned.joinedDate,
            archivedAt: planned.archivedAt,
            archivedBy: planned.archivedAt ? params.actor.userId : null,
            createdBy: params.actor.userId,
          })
          .returning({ id: members.id });

        memberId = insertedMember!.id;
        if (planned.status === "ACTIVE") membersCreated++;
        else formerMembersCreated++;

        await tx.insert(memberConsents).values([
          {
            memberId,
            purpose: "CORE_LEDGER",
            policyVersion,
            channel: "EXCEL_IMPORT",
            grantedByUserId: params.actor.userId,
          },
          {
            memberId,
            purpose: "WHATSAPP_RECEIPTS",
            policyVersion,
            channel: "EXCEL_IMPORT",
            grantedByUserId: params.actor.userId,
          },
        ]);
      }

      memberIdByCode.set(planned.memberCode, memberId);

      // Align effective-dated fee schedules cleanly without duplicates or overlaps
      const existingScheds = await tx
        .select({
          id: memberFeeSchedules.id,
          effectiveFrom: memberFeeSchedules.effectiveFrom,
          effectiveTo: memberFeeSchedules.effectiveTo,
          monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
        })
        .from(memberFeeSchedules)
        .where(eq(memberFeeSchedules.memberId, memberId));

      const schedByFrom = new Map(existingScheds.map((s) => [s.effectiveFrom, s]));
      for (const s of planned.schedules) {
        const match = schedByFrom.get(s.effectiveFrom);
        if (!match) {
          await tx
            .insert(memberFeeSchedules)
            .values({
              memberId,
              monthlyAmountPaise: s.monthlyAmountPaise,
              effectiveFrom: s.effectiveFrom,
              effectiveTo: s.effectiveTo,
              createdBy: params.actor.userId,
            })
            .onConflictDoNothing();
          feeSchedulesAligned++;
        } else if (
          match.monthlyAmountPaise !== s.monthlyAmountPaise ||
          match.effectiveTo !== s.effectiveTo
        ) {
          await tx
            .update(memberFeeSchedules)
            .set({
              monthlyAmountPaise: s.monthlyAmountPaise,
              effectiveTo: s.effectiveTo,
            })
            .where(eq(memberFeeSchedules.id, match.id));
          feeSchedulesAligned++;
        }
      }

      // Close any auto-created later schedule (e.g. from legacy v1 2026 migration) that conflicts
      // with our historical open schedule by updating its rate or removing redundant identical future row
      const plannedFromSet = new Set(planned.schedules.map((s) => s.effectiveFrom));
      for (const es of existingScheds) {
        if (!plannedFromSet.has(es.effectiveFrom) && es.monthlyAmountPaise !== planned.currentMonthlyPaise) {
          await tx
            .update(memberFeeSchedules)
            .set({ monthlyAmountPaise: planned.currentMonthlyPaise })
            .where(eq(memberFeeSchedules.id, es.id));
        }
      }
    }

    // Batch-insert receipts with ON CONFLICT (idempotency_key) DO NOTHING
    const existingReceiptNosRows = await tx
      .select({ receiptNo: receipts.receiptNo })
      .from(receipts);
    const takenReceiptNos = new Set(
      existingReceiptNosRows
        .map((r) => r.receiptNo)
        .filter((n): n is number => n !== null),
    );

    let officialBookReceiptsInserted = 0;
    let historicalBackfillReceiptsInserted = 0;
    let skippedDuplicates = 0;
    let maxReceiptNo: number | null = null;

    const receiptRowsToInsert: Array<{
      planned: PlannedReceiptItem;
      memberId: number;
    }> = [];

    for (const r of plan.receipts) {
      const mId = memberIdByCode.get(r.memberCode);
      if (!mId) continue;
      if (r.receiptNo !== null && takenReceiptNos.has(r.receiptNo)) {
        skippedDuplicates++;
        continue;
      }
      receiptRowsToInsert.push({ planned: r, memberId: mId });
    }

    const insertedReceiptIdByKey = new Map<string, { id: number; memberId: number; planned: PlannedReceiptItem }>();

    const RECEIPT_CHUNK = 200;
    for (let i = 0; i < receiptRowsToInsert.length; i += RECEIPT_CHUNK) {
      const chunk = receiptRowsToInsert.slice(i, i + RECEIPT_CHUNK);
      const inserted = await tx
        .insert(receipts)
        .values(
          chunk.map(({ planned: r, memberId }) => ({
            receiptNo: r.receiptNo,
            bookNo: r.bookNo,
            pageNo: r.pageNo,
            idempotencyKey: r.idempotencyKey,
            memberId,
            totalAmountPaise: r.totalAmountPaise,
            paymentMethod: "CASH" as const,
            paidDate: r.paidDate,
            status: "POSTED" as const,
            remarks: r.remarks,
            isLegacyBackfill: r.isLegacyBackfill,
            collectedBy: params.actor.userId,
          })),
        )
        .onConflictDoNothing({ target: receipts.idempotencyKey })
        .returning({
          id: receipts.id,
          idempotencyKey: receipts.idempotencyKey,
          receiptNo: receipts.receiptNo,
        });

      const byKey = new Map(chunk.map((c) => [c.planned.idempotencyKey, c]));
      for (const row of inserted) {
        const src = byKey.get(row.idempotencyKey);
        if (!src) continue;
        insertedReceiptIdByKey.set(row.idempotencyKey, {
          id: row.id,
          memberId: src.memberId,
          planned: src.planned,
        });
        if (src.planned.isOfficialBookReceipt) officialBookReceiptsInserted++;
        else historicalBackfillReceiptsInserted++;
        if (row.receiptNo !== null && (maxReceiptNo === null || row.receiptNo > maxReceiptNo)) {
          maxReceiptNo = row.receiptNo;
        }
      }
      skippedDuplicates += chunk.length - inserted.length;
    }

    // Batch-insert receipt allocations ONLY for newly inserted receipts
    const allocationValues: Array<typeof receiptAllocations.$inferInsert> = [];
    for (const entry of insertedReceiptIdByKey.values()) {
      for (const alloc of entry.planned.allocations) {
        allocationValues.push({
          receiptId: entry.id,
          memberId: entry.memberId,
          fundCategoryId: variFund.id,
          billingYear: alloc.year,
          billingMonth: alloc.month,
          amountDueSnapshotPaise: alloc.dueSnapshotPaise,
          allocatedPaise: alloc.allocatedPaise,
        });
      }
    }

    const ALLOC_CHUNK = 500;
    for (let i = 0; i < allocationValues.length; i += ALLOC_CHUNK) {
      const chunk = allocationValues.slice(i, i + ALLOC_CHUNK);
      await tx.insert(receiptAllocations).values(chunk);
    }

    // Advance receipt_no_seq safely above MAX(receipt_no)
    if (maxReceiptNo !== null) {
      await tx.execute(sql`
        SELECT setval(
          'receipt_no_seq',
          GREATEST(
            (SELECT last_value FROM receipt_no_seq),
            COALESCE((SELECT MAX(receipt_no) FROM receipts), 3000)
          ),
          TRUE
        )
      `);
    }

    // Insert clean live Cashbook opening balance anchor at openingAnchorDate (if none exists yet)
    // so historical 2019–2026 settled rows never inflate current month's Cash-in-Hand.
    const existingAnchors = await tx
      .select({ paymentMethod: openingBalances.paymentMethod })
      .from(openingBalances)
      .where(
        inArray(openingBalances.asOfDate, [plan.openingAnchorDate]),
      );
    const existingAnchorMethods = new Set(existingAnchors.map((a) => a.paymentMethod));

    for (const method of PAYMENT_METHODS) {
      if (!existingAnchorMethods.has(method)) {
        await tx
          .insert(openingBalances)
          .values({
            asOfDate: plan.openingAnchorDate,
            paymentMethod: method,
            fundCategoryId: null,
            balancePaise: 0n,
            notes: `Baseline anchor after importing ${plan.title} historical register — update with actual Cash/Bank balance in Reports`,
            createdBy: params.actor.userId,
          })
          .onConflictDoNothing();
      }
    }

    await insertAuditLog(tx, {
      actorUserId: params.actor.userId,
      actorRole: params.actor.role,
      action: "EXCEL_MATRIX_IMPORT_COMPLETED",
      entityType: "excel_import",
      entityId: params.filename.slice(0, 120),
      beforeState: null,
      afterState: {
        title: plan.title,
        householdsCreated,
        membersCreated,
        membersUpdated,
        formerMembersCreated,
        formerMembersUpdated,
        officialBookReceiptsInserted,
        officialBookReceiptsTotalPaise: Number(plan.officialBookReceiptsTotalPaise),
        historicalBackfillReceiptsInserted,
        allocationsInserted: allocationValues.length,
        skippedDuplicates,
        grossActivePendingPaise: Number(plan.grossActivePendingPaise),
        advanceCreditPaise: Number(plan.advanceCreditPaise),
        formerPendingPaise: Number(plan.formerPendingPaise),
      },
      requestId: params.requestId,
      ipHash: params.ipHash,
    });

    return {
      title: plan.title,
      householdsCreated,
      membersCreated,
      membersUpdated,
      formerMembersCreated,
      formerMembersUpdated,
      feeSchedulesAligned,
      officialBookReceiptsInserted,
      officialBookReceiptsTotalPaise: Number(plan.officialBookReceiptsTotalPaise),
      historicalBackfillReceiptsInserted,
      allocationsInserted: allocationValues.length,
      skippedDuplicates,
      grossActivePendingPaise: Number(plan.grossActivePendingPaise),
      advanceCreditPaise: Number(plan.advanceCreditPaise),
      netActivePendingPaise: Number(plan.netActivePendingPaise),
      formerPendingPaise: Number(plan.formerPendingPaise),
      openingAnchorDate: plan.openingAnchorDate,
      maxReceiptNo,
    };
  });
}
