import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  fundCategories,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  organizationSettings,
  receiptAllocations,
  receipts,
  type PaymentMethod,
} from "@/db/schema";
import { DEFAULT_ORGANIZATION_SETTINGS } from "@/db/seed-funds";
import {
  getCurrentIstDateString,
  getCurrentIstYearMonth,
  rupeesToPaise,
} from "@/lib/dates";
import {
  detectMatrixWorkbookFromBuffer,
  type MatrixDetectedInfo,
} from "@/lib/matrix-workbook-import";
import { normalizeIndianPhoneE164 } from "@/lib/member-validation";
import { insertAuditLog, type AuthenticatedActor } from "@/lib/session";

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 5_000;

export class ImportUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportUserError";
  }
}

export const IMPORT_TARGET_FIELDS = [
  "wardNo",
  "houseNo",
  "houseNameEn",
  "memberNameEn",
  "memberNameMl",
  "memberCode",
  "phone",
  "monthlyVariRupees",
  "joinedDate",
  "fundCategory",
  "billingYear",
  "billingMonth",
  "paidAmountRupees",
  "paymentMethod",
  "receiptNo",
  "utrReference",
  "paidDate",
  "remarks",
] as const;

export type ImportTargetField = (typeof IMPORT_TARGET_FIELDS)[number];
export type ColumnMapping = Partial<Record<ImportTargetField, string>>;

export const columnMappingSchema = z
  .partialRecord(z.enum(IMPORT_TARGET_FIELDS), z.string().trim().max(120))
  .default({});

export interface ParsedSheetPreview {
  name: string;
  headers: string[];
  rowCount: number;
  sampleRows: Record<string, string>[];
  suggestedMapping: ColumnMapping;
}

export interface ParsedWorkbookSummary {
  filename: string;
  fileType: "xlsx" | "csv";
  sheets: ParsedSheetPreview[];
  matrixDetected?: MatrixDetectedInfo | null;
}

export interface ImportValidationErrorRow {
  rowNumber: number;
  field: string;
  message: string;
  rawValue: string;
}

export interface ImportDryRunSummary {
  totalRows: number;
  validRows: number;
  newHouseholds: number;
  newMembers: number;
  existingMembersMatched: number;
  historicalReceipts: number;
  totalAmountPaise: number;
  duplicatesToSkip: number;
  errorCount: number;
  errors: ImportValidationErrorRow[];
  errorsCsv: string;
}

export interface ImportCommitSummary {
  importedHouseholds: number;
  importedMembers: number;
  importedReceipts: number;
  skippedDuplicates: number;
  errorCount: number;
  totalImportedPaise: number;
  maxImportedReceiptNo: number | null;
  errors: ImportValidationErrorRow[];
  errorsCsv: string;
}

interface NormalizedImportRow {
  rowNumber: number;
  wardNo: string | null;
  houseNo: string | null;
  houseNameEn: string;
  memberNameEn: string;
  memberNameMl: string | null;
  memberCode: string | null;
  phoneE164: string | null;
  monthlyVariPaise: number;
  joinedDate: string;
  receipt: {
    idempotencyKey: string;
    fundCategoryCode: string;
    billingYear: number | null;
    billingMonth: number | null;
    paidAmountPaise: number;
    paymentMethod: PaymentMethod;
    receiptNo: number | null;
    utrReference: string | null;
    paidDate: string;
    remarks: string | null;
  } | null;
}

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and RFC-4180 escapes CSV cells.
 */
export function sanitizeCsvCell(raw: string): string {
  const safe = FORMULA_TRIGGER_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildErrorsCsv(errors: ImportValidationErrorRow[]): string {
  const header = "Row Number,Field,Error Message,Raw Value";
  const lines = errors.map((e) =>
    [
      String(e.rowNumber),
      sanitizeCsvCell(e.field),
      sanitizeCsvCell(e.message),
      sanitizeCsvCell(e.rawValue),
    ].join(","),
  );
  return [header, ...lines].join("\r\n");
}

/**
 * Deterministic RFC-4122-shaped UUID derived from SHA-256 so re-uploading
 * the exact same Excel file produces identical idempotency keys and zero duplicates.
 */
export function buildDeterministicRowUuid(parts: readonly string[]): string {
  const hex = createHash("sha256")
    .update(`mahallu-excel-import-v2:${parts.join("|")}`)
    .digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

function cellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    // Format as YYYY-MM-DD in UTC (Excel date cells have no timezone offset)
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined) {
      return cellValueToString(val.result as ExcelJS.CellValue);
    }
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text ?? "").join("").trim();
    }
    if ("text" in val && typeof val.text === "string") {
      return val.text.trim();
    }
    if ("hyperlink" in val && typeof val.hyperlink === "string") {
      return ("text" in val && typeof val.text === "string"
        ? val.text
        : val.hyperlink
      ).trim();
    }
    return "";
  }
  return String(val).trim();
}

function parseCsvText(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") i++;
      row.push(field.trim());
      field = "";
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

const HEADER_ALIASES: Record<ImportTargetField, readonly RegExp[]> = {
  wardNo: [/^ward(\s*no\.?|\s*number|\s*#)?$/i, /^w\.?\s*no$/i],
  houseNo: [/^house(\s*no\.?|\s*number|\s*#)$/i, /^h\.?\s*no$/i, /^door\s*no/i],
  houseNameEn: [
    /^house(\s*name)?$/i,
    /^veedu$/i,
    /^household(\s*name)?$/i,
    /^family(\s*name)?$/i,
  ],
  memberNameEn: [
    /^member(\s*name)?$/i,
    /^name(\s*\(en\))?$/i,
    /^full\s*name$/i,
    /^head(\s*of\s*family)?$/i,
  ],
  memberNameMl: [
    /malayalam/i,
    /^name\s*\(?ml\)?$/i,
    /^member\s*name\s*\(?ml\)?$/i,
  ],
  memberCode: [/^member\s*(code|id)$/i, /^reg\s*no$/i, /^code$/i],
  phone: [/^(phone|mobile|whatsapp|contact)(\s*no\.?|\s*number)?$/i],
  monthlyVariRupees: [
    /^monthly\s*(vari|fee|amount|rate|subscription)/i,
    /^vari(\s*rate|\s*amount|\s*\(₹\))?$/i,
    /^monthly(\s*\(₹\))?$/i,
  ],
  joinedDate: [/^joined(\s*date)?$/i, /^join\s*date$/i, /^start\s*date$/i],
  fundCategory: [/^fund(\s*category|\s*head|\s*type|\s*code)?$/i, /^category$/i],
  billingYear: [/^(billing\s*)?year$/i],
  billingMonth: [/^(billing\s*)?(month|period)$/i],
  paidAmountRupees: [
    /^paid(\s*amount)?/i,
    /^amount(\s*paid|\s*\(₹\))?$/i,
    /^received(\s*amount)?/i,
    /^collection(\s*amount)?/i,
  ],
  paymentMethod: [
    /^payment\s*(mode|method|type)$/i,
    /^(mode|method)$/i,
    /^cash\s*\/\s*upi$/i,
  ],
  receiptNo: [/^receipt(\s*no\.?|\s*number|\s*#)?$/i, /^r\.?\s*no$/i],
  utrReference: [/^(utr|ref|reference|txn|transaction)(\s*no\.?|\s*id)?$/i],
  paidDate: [
    /^(paid|payment|receipt|collection)\s*date$/i,
    /^date$/i,
  ],
  remarks: [/^(remarks?|notes?|narration|comment)$/i],
};

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const usedHeaders = new Set<string>();

  for (const field of IMPORT_TARGET_FIELDS) {
    const patterns = HEADER_ALIASES[field];
    const match = headers.find(
      (h) => !usedHeaders.has(h) && patterns.some((re) => re.test(h.trim())),
    );
    if (match) {
      mapping[field] = match;
      usedHeaders.add(match);
    }
  }
  return mapping;
}

function extractSheetRowsFromRawGrid(grid: string[][]): {
  headers: string[];
  records: Array<{ rowNumber: number; values: Record<string, string> }>;
} {
  if (grid.length === 0) {
    return { headers: [], records: [] };
  }

  const rawHeaders = grid[0] ?? [];
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h, idx) => {
    const base = h.trim() || `Column ${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });

  const records: Array<{ rowNumber: number; values: Record<string, string> }> =
    [];
  for (let i = 1; i < grid.length; i++) {
    const cells = grid[i] ?? [];
    if (!cells.some((c) => c.trim().length > 0)) continue;
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]!] = (cells[c] ?? "").trim();
    }
    records.push({ rowNumber: i + 1, values });
  }

  return { headers, records };
}

export async function readWorkbookRawSheets(
  buffer: Buffer,
  filename: string,
): Promise<{
  fileType: "xlsx" | "csv";
  sheets: Array<{
    name: string;
    headers: string[];
    records: Array<{ rowNumber: number; values: Record<string, string> }>;
  }>;
}> {
  const lower = filename.toLowerCase();
  const isZipMagic =
    buffer.byteLength >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;

  if (lower.endsWith(".csv") && !isZipMagic) {
    const grid = parseCsvText(buffer.toString("utf8"));
    const parsed = extractSheetRowsFromRawGrid(grid);
    return {
      fileType: "csv",
      sheets: [{ name: "CSV", ...parsed }],
    };
  }

  if (!isZipMagic) {
    throw new ImportUserError(
      "Unsupported file format. Please upload a valid .xlsx Excel workbook or .csv file.",
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);

  const sheets: Array<{
    name: string;
    headers: string[];
    records: Array<{ rowNumber: number; values: Record<string, string> }>;
  }> = [];

  workbook.eachSheet((ws) => {
    const grid: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: string[] = [];
      const maxCol = Math.max(row.cellCount, row.actualCellCount);
      for (let c = 1; c <= maxCol; c++) {
        vals.push(cellValueToString(row.getCell(c).value));
      }
      if (vals.some((v) => v.length > 0)) {
        grid.push(vals);
      }
    });
    const parsed = extractSheetRowsFromRawGrid(grid);
    if (parsed.headers.length > 0) {
      sheets.push({ name: ws.name, ...parsed });
    }
  });

  if (sheets.length === 0) {
    throw new ImportUserError("The uploaded Excel workbook has no readable rows.");
  }

  return { fileType: "xlsx", sheets };
}

export async function parseWorkbookForPreview(
  buffer: Buffer,
  filename: string,
): Promise<ParsedWorkbookSummary> {
  const { fileType, sheets } = await readWorkbookRawSheets(buffer, filename);
  const matrixDetected =
    fileType === "xlsx" ? await detectMatrixWorkbookFromBuffer(buffer) : null;
  return {
    filename,
    fileType,
    sheets: sheets.map((s) => ({
      name: s.name,
      headers: s.headers,
      rowCount: s.records.length,
      sampleRows: s.records.slice(0, 5).map((r) => r.values),
      suggestedMapping: autoDetectColumnMapping(s.headers),
    })),
    matrixDetected,
  };
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function parseFlexibleDateIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in India)
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  // Excel serial number (e.g., 45658)
  if (/^\d{5}$/.test(trimmed)) {
    const serial = Number(trimmed);
    const epoch = Date.UTC(1899, 11, 30);
    const dt = new Date(epoch + serial * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (y >= 2000 && y <= 2100) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}

function parseRupeesAmountToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const paise = Number(rupeesToPaise(cleaned));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

function parsePaymentMethod(raw: string): PaymentMethod {
  const norm = raw.trim().toLowerCase();
  if (!norm || norm === "cash") return "CASH";
  if (
    norm.includes("upi") ||
    norm.includes("gpay") ||
    norm.includes("google") ||
    norm.includes("phonepe") ||
    norm.includes("paytm")
  ) {
    return "UPI";
  }
  if (
    norm.includes("bank") ||
    norm.includes("neft") ||
    norm.includes("imps") ||
    norm.includes("rtgs") ||
    norm.includes("transfer")
  ) {
    return "BANK_TRANSFER";
  }
  if (norm.includes("cheque") || norm.includes("check") || norm.includes("chq")) {
    return "CHEQUE";
  }
  return "CASH";
}

function normalizeFundCategoryCode(
  raw: string,
  validCodes: Set<string>,
): string | null {
  const norm = raw.trim().toUpperCase().replace(/[\s/-]+/g, "_");
  if (!norm) return "MONTHLY_VARI";
  if (validCodes.has(norm)) return norm;

  const lower = raw.trim().toLowerCase();
  if (lower.includes("vari") || lower.includes("monthly") || lower.includes("subscription")) {
    return "MONTHLY_VARI";
  }
  if (lower.includes("zakat") || lower.includes("zakath")) return "ZAKAT";
  if (lower.includes("sadaq") || lower.includes("donation") || lower.includes("general")) {
    return "SADAQAH";
  }
  if (lower.includes("ramad") || lower.includes("eid") || lower.includes("perunnal")) {
    return "RAMADAN_EID";
  }
  if (lower.includes("masjid") || lower.includes("madrasa") || lower.includes("maint")) {
    return "MASJID_MAINTENANCE";
  }
  if (lower.includes("nikah") || lower.includes("burial") || lower.includes("qabar")) {
    return "NIKAH_BURIAL";
  }
  return null;
}

function parseBillingPeriod(
  rawYear: string,
  rawMonth: string,
  fallbackDateIso: string,
): { year: number; month: number } | null {
  const mTrim = rawMonth.trim();
  const yTrim = rawYear.trim();

  // Support combined "YYYY-MM" in billingMonth column
  const combinedMatch = /^(\d{4})[-/](\d{1,2})$/.exec(mTrim);
  if (combinedMatch) {
    const y = Number(combinedMatch[1]);
    const m = Number(combinedMatch[2]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      return { year: y, month: m };
    }
    return null;
  }

  let monthNum: number | null = null;
  if (!mTrim) {
    monthNum = Number(fallbackDateIso.slice(5, 7));
  } else if (/^\d{1,2}$/.test(mTrim)) {
    const n = Number(mTrim);
    if (n >= 1 && n <= 12) monthNum = n;
  } else {
    monthNum = MONTH_NAME_MAP[mTrim.toLowerCase()] ?? null;
  }

  let yearNum: number | null = null;
  if (!yTrim) {
    yearNum = Number(fallbackDateIso.slice(0, 4));
  } else if (/^\d{4}$/.test(yTrim)) {
    const n = Number(yTrim);
    if (n >= 2000 && n <= 2100) yearNum = n;
  }

  if (monthNum && yearNum) {
    return { year: yearNum, month: monthNum };
  }
  return null;
}

function householdKey(wardNo: string | null, houseNameEn: string): string {
  return `${(wardNo ?? "").trim().toLowerCase()}::${houseNameEn.trim().toLowerCase()}`;
}

function memberKey(hKey: string, memberNameEn: string): string {
  return `${hKey}::${memberNameEn.trim().toLowerCase()}`;
}

/**
 * Runs dry-run validation & planning against live PostgreSQL (ZERO writes).
 */
export async function validateAndPlanExcelImport(params: {
  buffer: Buffer;
  filename: string;
  sheetName: string;
  mapping: ColumnMapping;
  defaultJoinedDate?: string;
}): Promise<{
  summary: ImportDryRunSummary;
  plannedRows: NormalizedImportRow[];
  existingReceiptKeys: Set<string>;
  existingReceiptNos: Set<number>;
  fundCategoryIdByCode: Map<string, number>;
}> {
  const { sheets } = await readWorkbookRawSheets(params.buffer, params.filename);
  const sheet =
    sheets.find((s) => s.name === params.sheetName) ?? sheets[0];

  if (!sheet) {
    throw new ImportUserError("Selected worksheet was not found in the workbook.");
  }

  if (sheet.records.length > MAX_IMPORT_ROWS) {
    throw new ImportUserError(
      `Workbook contains ${sheet.records.length} rows, exceeding the maximum of ${MAX_IMPORT_ROWS} rows per import.`,
    );
  }

  if (!params.mapping.memberNameEn) {
    throw new ImportUserError("Please map the Member Name column before continuing.");
  }

  const [existingFunds, existingHouseholds, existingMembers, existingReceipts] =
    await Promise.all([
      db.select().from(fundCategories),
      db
        .select({
          id: households.id,
          wardNo: households.wardNo,
          houseNameEn: households.houseNameEn,
        })
        .from(households)
        .where(eq(households.isArchived, false)),
      db
        .select({
          id: members.id,
          householdId: members.householdId,
          memberCode: members.memberCode,
          nameEn: members.nameEn,
        })
        .from(members),
      db
        .select({
          idempotencyKey: receipts.idempotencyKey,
          receiptNo: receipts.receiptNo,
        })
        .from(receipts),
    ]);

  const fundCategoryIdByCode = new Map<string, number>();
  const validFundCodes = new Set<string>();
  const requiresPeriodCodes = new Set<string>();
  for (const f of existingFunds) {
    fundCategoryIdByCode.set(f.code, f.id);
    validFundCodes.add(f.code);
    if (f.requiresBillingPeriod) {
      requiresPeriodCodes.add(f.code);
    }
  }

  const existingHouseMap = new Map<string, number>();
  const houseKeyById = new Map<number, string>();
  for (const h of existingHouseholds) {
    const k = householdKey(h.wardNo, h.houseNameEn);
    existingHouseMap.set(k, h.id);
    houseKeyById.set(h.id, k);
  }

  const existingMemberCodeSet = new Set<string>();
  const existingMemberKeySet = new Set<string>();
  for (const m of existingMembers) {
    if (m.memberCode) {
      existingMemberCodeSet.add(m.memberCode.trim().toLowerCase());
    }
    const hKey = houseKeyById.get(m.householdId);
    if (hKey) {
      existingMemberKeySet.add(memberKey(hKey, m.nameEn));
    }
  }

  const existingReceiptKeys = new Set<string>(
    existingReceipts.map((r) => r.idempotencyKey),
  );
  const existingReceiptNos = new Set<number>(
    existingReceipts
      .map((r) => r.receiptNo)
      .filter((n): n is number => n !== null),
  );

  const todayIst = getCurrentIstDateString();
  const fallbackJoinedDate =
    params.defaultJoinedDate && parseFlexibleDateIso(params.defaultJoinedDate)
      ? parseFlexibleDateIso(params.defaultJoinedDate)!
      : todayIst;

  const errors: ImportValidationErrorRow[] = [];
  const plannedRows: NormalizedImportRow[] = [];
  const seenHouseKeys = new Set<string>(existingHouseMap.keys());
  const seenMemberKeys = new Set<string>(existingMemberKeySet);
  const seenMemberCodes = new Set<string>(existingMemberCodeSet);
  const seenReceiptKeys = new Set<string>(existingReceiptKeys);
  const seenReceiptNos = new Set<number>(existingReceiptNos);

  let newHouseholds = 0;
  let newMembers = 0;
  let existingMembersMatched = 0;
  let historicalReceipts = 0;
  let totalAmountPaise = 0;
  let duplicatesToSkip = 0;

  const getVal = (
    values: Record<string, string>,
    field: ImportTargetField,
  ): string => {
    const col = params.mapping[field];
    return col ? (values[col] ?? "").trim() : "";
  };

  for (const rec of sheet.records) {
    const { rowNumber, values } = rec;
    const memberNameEn = getVal(values, "memberNameEn");
    if (!memberNameEn) {
      errors.push({
        rowNumber,
        field: "Member Name",
        message: "Member Name is required.",
        rawValue: "",
      });
      continue;
    }

    const wardNo = getVal(values, "wardNo") || null;
    const houseNo = getVal(values, "houseNo") || null;
    const rawHouseName = getVal(values, "houseNameEn");
    const houseNameEn = rawHouseName || `${memberNameEn} House`;
    const memberNameMl = getVal(values, "memberNameMl") || null;
    const memberCode = getVal(values, "memberCode") || null;

    // Phone normalization (optional; invalid phone raises clean row error)
    const rawPhone = getVal(values, "phone");
    let phoneE164: string | null = null;
    if (rawPhone) {
      try {
        phoneE164 = normalizeIndianPhoneE164(rawPhone);
      } catch {
        errors.push({
          rowNumber,
          field: "Phone",
          message: "Invalid Indian mobile number (expected 10 digits starting with 6–9).",
          rawValue: rawPhone,
        });
        continue;
      }
    }

    // Monthly Vari Rate (defaults to ₹100 if blank on historical receipt rows)
    const rawMonthly = getVal(values, "monthlyVariRupees");
    let monthlyVariPaise = 10_000; // ₹100 default fallback if column unmapped/blank
    if (rawMonthly) {
      const parsedVari = parseRupeesAmountToPaise(rawMonthly);
      if (parsedVari === null) {
        errors.push({
          rowNumber,
          field: "Monthly Vari (₹)",
          message: "Monthly Vari must be a positive rupee amount.",
          rawValue: rawMonthly,
        });
        continue;
      }
      monthlyVariPaise = parsedVari;
    }

    // Joined Date
    const rawJoined = getVal(values, "joinedDate");
    let joinedDate = fallbackJoinedDate;
    if (rawJoined) {
      const parsedJoined = parseFlexibleDateIso(rawJoined);
      if (!parsedJoined) {
        errors.push({
          rowNumber,
          field: "Joined Date",
          message: "Invalid date format (use YYYY-MM-DD or DD/MM/YYYY).",
          rawValue: rawJoined,
        });
        continue;
      }
      joinedDate = parsedJoined;
    }

    // Optional Receipt / Payment data on this row
    const rawPaidAmount = getVal(values, "paidAmountRupees");
    let receiptData: NormalizedImportRow["receipt"] = null;

    if (rawPaidAmount) {
      const paidPaise = parseRupeesAmountToPaise(rawPaidAmount);
      if (paidPaise === null) {
        errors.push({
          rowNumber,
          field: "Paid Amount (₹)",
          message: "Paid Amount must be a positive rupee number.",
          rawValue: rawPaidAmount,
        });
        continue;
      }

      const rawFund = getVal(values, "fundCategory");
      const fundCode = normalizeFundCategoryCode(rawFund, validFundCodes);
      if (!fundCode) {
        errors.push({
          rowNumber,
          field: "Fund Category",
          message: `Unknown fund category "${rawFund}".`,
          rawValue: rawFund,
        });
        continue;
      }

      const rawPaidDate = getVal(values, "paidDate");
      let paidDate = todayIst;
      if (rawPaidDate) {
        const parsedPaid = parseFlexibleDateIso(rawPaidDate);
        if (!parsedPaid) {
          errors.push({
            rowNumber,
            field: "Paid Date",
            message: "Invalid Paid Date (use YYYY-MM-DD or DD/MM/YYYY).",
            rawValue: rawPaidDate,
          });
          continue;
        }
        paidDate = parsedPaid;
      }

      let billingYear: number | null = null;
      let billingMonth: number | null = null;
      const rawYear = getVal(values, "billingYear");
      const rawMonth = getVal(values, "billingMonth");
      if (requiresPeriodCodes.has(fundCode) || rawYear || rawMonth) {
        const period = parseBillingPeriod(rawYear, rawMonth, paidDate);
        if (!period) {
          errors.push({
            rowNumber,
            field: "Billing Month/Year",
            message: "Invalid billing month or year.",
            rawValue: `${rawYear} ${rawMonth}`.trim(),
          });
          continue;
        }
        billingYear = period.year;
        billingMonth = period.month;
      }

      const rawReceiptNo = getVal(values, "receiptNo");
      let receiptNo: number | null = null;
      if (rawReceiptNo) {
        const digitsOnly = rawReceiptNo.replace(/^#/, "").trim();
        if (!/^\d+$/.test(digitsOnly) || Number(digitsOnly) <= 0) {
          errors.push({
            rowNumber,
            field: "Receipt No",
            message: "Receipt No must be a positive whole number.",
            rawValue: rawReceiptNo,
          });
          continue;
        }
        receiptNo = Number(digitsOnly);
      }

      const paymentMethod = parsePaymentMethod(getVal(values, "paymentMethod"));
      const utrReference = getVal(values, "utrReference") || null;
      const remarks = getVal(values, "remarks") || null;

      const hKey = householdKey(wardNo, houseNameEn);
      const mKey = memberCode
        ? `code::${memberCode.toLowerCase()}`
        : memberKey(hKey, memberNameEn);

      const idempotencyKey = buildDeterministicRowUuid([
        mKey,
        fundCode,
        String(billingYear ?? 0),
        String(billingMonth ?? 0),
        String(paidPaise),
        paidDate,
        String(receiptNo ?? "LEGACY"),
      ]);

      const isDupReceipt =
        seenReceiptKeys.has(idempotencyKey) ||
        (receiptNo !== null && seenReceiptNos.has(receiptNo));

      if (isDupReceipt) {
        duplicatesToSkip++;
        // Still allow counting member check below, skip receipt creation
        receiptData = null;
      } else {
        seenReceiptKeys.add(idempotencyKey);
        if (receiptNo !== null) seenReceiptNos.add(receiptNo);
        historicalReceipts++;
        totalAmountPaise += paidPaise;
        receiptData = {
          idempotencyKey,
          fundCategoryCode: fundCode,
          billingYear,
          billingMonth,
          paidAmountPaise: paidPaise,
          paymentMethod,
          receiptNo,
          utrReference,
          paidDate,
          remarks,
        };
      }
    }

    const hKey = householdKey(wardNo, houseNameEn);
    const mKey = memberKey(hKey, memberNameEn);
    const codeKey = memberCode?.toLowerCase();

    const isExistingMember =
      seenMemberKeys.has(mKey) ||
      (codeKey ? seenMemberCodes.has(codeKey) : false);

    if (!seenHouseKeys.has(hKey)) {
      seenHouseKeys.add(hKey);
      newHouseholds++;
    }

    if (isExistingMember) {
      if (!receiptData && !rawPaidAmount) {
        duplicatesToSkip++;
        continue;
      }
      existingMembersMatched++;
    } else {
      seenMemberKeys.add(mKey);
      if (codeKey) seenMemberCodes.add(codeKey);
      newMembers++;
    }

    plannedRows.push({
      rowNumber,
      wardNo,
      houseNo,
      houseNameEn,
      memberNameEn,
      memberNameMl,
      memberCode,
      phoneE164,
      monthlyVariPaise,
      joinedDate,
      receipt: receiptData,
    });
  }

  return {
    summary: {
      totalRows: sheet.records.length,
      validRows: plannedRows.length,
      newHouseholds,
      newMembers,
      existingMembersMatched,
      historicalReceipts,
      totalAmountPaise,
      duplicatesToSkip,
      errorCount: errors.length,
      errors,
      errorsCsv: buildErrorsCsv(errors),
    },
    plannedRows,
    existingReceiptKeys,
    existingReceiptNos,
    fundCategoryIdByCode,
  };
}

/**
 * Executes an atomic, idempotent Excel import inside a single PostgreSQL transaction,
 * advancing `receipt_no_seq` safely above `MAX(receipt_no)` and logging an audit trail.
 */
export async function commitExcelImport(params: {
  buffer: Buffer;
  filename: string;
  sheetName: string;
  mapping: ColumnMapping;
  defaultJoinedDate?: string;
  actor: AuthenticatedActor;
  requestId: string;
  ipHash: string | null;
}): Promise<ImportCommitSummary> {
  const plan = await validateAndPlanExcelImport({
    buffer: params.buffer,
    filename: params.filename,
    sheetName: params.sheetName,
    mapping: params.mapping,
    defaultJoinedDate: params.defaultJoinedDate,
  });

  return db.transaction(async (tx) => {
    const orgRows = await tx
      .select({ receiptBookSize: organizationSettings.receiptBookSize })
      .from(organizationSettings)
      .where(eq(organizationSettings.id, 1))
      .limit(1);
    const receiptBookSize =
      orgRows[0]?.receiptBookSize ??
      DEFAULT_ORGANIZATION_SETTINGS.receiptBookSize;

    const existingHouseRows = await tx
      .select({
        id: households.id,
        wardNo: households.wardNo,
        houseNameEn: households.houseNameEn,
      })
      .from(households)
      .where(eq(households.isArchived, false));

    const houseIdByKey = new Map<string, number>();
    const houseKeyById = new Map<number, string>();
    for (const h of existingHouseRows) {
      const k = householdKey(h.wardNo, h.houseNameEn);
      houseIdByKey.set(k, h.id);
      houseKeyById.set(h.id, k);
    }

    const existingMemberRows = await tx
      .select({
        id: members.id,
        householdId: members.householdId,
        memberCode: members.memberCode,
        nameEn: members.nameEn,
      })
      .from(members);

    const memberIdByKey = new Map<string, number>();
    const memberIdByCode = new Map<string, number>();
    for (const m of existingMemberRows) {
      if (m.memberCode) {
        memberIdByCode.set(m.memberCode.trim().toLowerCase(), m.id);
      }
      const hk = houseKeyById.get(m.householdId);
      if (hk) {
        memberIdByKey.set(memberKey(hk, m.nameEn), m.id);
      }
    }

    let importedHouseholds = 0;
    let importedMembers = 0;
    let importedReceipts = 0;
    let skippedDuplicates = plan.summary.duplicatesToSkip;
    let totalImportedPaise = 0;
    let maxImportedReceiptNo: number | null = null;

    for (const row of plan.plannedRows) {
      const hk = householdKey(row.wardNo, row.houseNameEn);
      let hId = houseIdByKey.get(hk);
      let isHead = false;

      if (!hId) {
        const [insertedHouse] = await tx
          .insert(households)
          .values({
            wardNo: row.wardNo,
            houseNo: row.houseNo,
            houseNameEn: row.houseNameEn,
            createdBy: params.actor.userId,
          })
          .returning({ id: households.id });
        hId = insertedHouse!.id;
        houseIdByKey.set(hk, hId);
        houseKeyById.set(hId, hk);
        importedHouseholds++;
        isHead = true;
      }

      const mk = memberKey(hk, row.memberNameEn);
      const codeKey = row.memberCode?.toLowerCase();
      let mId =
        (codeKey ? memberIdByCode.get(codeKey) : undefined) ??
        memberIdByKey.get(mk);

      if (!mId) {
        const safeCode =
          row.memberCode && !memberIdByCode.has(row.memberCode.toLowerCase())
            ? row.memberCode
            : null;

        const [insertedMember] = await tx
          .insert(members)
          .values({
            householdId: hId,
            memberCode: safeCode,
            nameEn: row.memberNameEn,
            nameMl: row.memberNameMl,
            phoneE164: row.phoneE164,
            isHeadOfHousehold: isHead,
            isAdultAttested: true,
            currentMonthlyPaise: BigInt(row.monthlyVariPaise),
            status: "ACTIVE",
            joinedDate: row.joinedDate,
            createdBy: params.actor.userId,
          })
          .returning({ id: members.id });

        mId = insertedMember!.id;
        memberIdByKey.set(mk, mId);
        if (safeCode) {
          memberIdByCode.set(safeCode.toLowerCase(), mId);
        }
        importedMembers++;

        const effectiveFrom = `${row.joinedDate.slice(0, 7)}-01`;
        await tx
          .insert(memberFeeSchedules)
          .values({
            memberId: mId,
            monthlyAmountPaise: BigInt(row.monthlyVariPaise),
            effectiveFrom,
            createdBy: params.actor.userId,
          })
          .onConflictDoNothing();

        await tx.insert(memberConsents).values([
          {
            memberId: mId,
            purpose: "CORE_LEDGER",
            policyVersion: DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
            channel: "EXCEL_IMPORT",
            grantedByUserId: params.actor.userId,
          },
          {
            memberId: mId,
            purpose: "WHATSAPP_RECEIPTS",
            policyVersion: DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
            channel: "EXCEL_IMPORT",
            grantedByUserId: params.actor.userId,
          },
        ]);
      }

      if (row.receipt) {
        const r = row.receipt;
        const fundId = plan.fundCategoryIdByCode.get(r.fundCategoryCode);
        if (!fundId) continue;

        const isLegacyBackfill = r.receiptNo === null;
        const bookNo =
          r.receiptNo !== null
            ? Math.floor((r.receiptNo - 1) / receiptBookSize) + 1
            : 1;
        const pageNo =
          r.receiptNo !== null
            ? ((r.receiptNo - 1) % receiptBookSize) + 1
            : 1;

        const insertedReceipts = await tx
          .insert(receipts)
          .values({
            receiptNo: r.receiptNo,
            bookNo,
            pageNo,
            idempotencyKey: r.idempotencyKey,
            memberId: mId,
            totalAmountPaise: BigInt(r.paidAmountPaise),
            paymentMethod: r.paymentMethod,
            utrReference: r.utrReference,
            paidDate: r.paidDate,
            status: "POSTED",
            remarks: r.remarks,
            isLegacyBackfill,
            collectedBy: params.actor.userId,
          })
          .onConflictDoNothing({ target: receipts.idempotencyKey })
          .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

        const createdReceipt = insertedReceipts[0];
        if (!createdReceipt) {
          skippedDuplicates++;
          continue;
        }

        await tx.insert(receiptAllocations).values({
          receiptId: createdReceipt.id,
          memberId: mId,
          fundCategoryId: fundId,
          billingYear: r.billingYear,
          billingMonth: r.billingMonth,
          amountDueSnapshotPaise:
            r.fundCategoryCode === "MONTHLY_VARI"
              ? BigInt(row.monthlyVariPaise)
              : null,
          allocatedPaise: BigInt(r.paidAmountPaise),
        });

        importedReceipts++;
        totalImportedPaise += r.paidAmountPaise;
        if (
          r.receiptNo !== null &&
          (maxImportedReceiptNo === null || r.receiptNo > maxImportedReceiptNo)
        ) {
          maxImportedReceiptNo = r.receiptNo;
        }
      }
    }

    // Safely advance `receipt_no_seq` above MAX(receipt_no) so future receipts never collide
    if (maxImportedReceiptNo !== null) {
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

    await insertAuditLog(tx, {
      actorUserId: params.actor.userId,
      actorRole: params.actor.role,
      action: "EXCEL_IMPORT_COMPLETED",
      entityType: "excel_import",
      entityId: params.filename.slice(0, 120),
      beforeState: null,
      afterState: {
        filename: params.filename,
        sheetName: params.sheetName,
        importedHouseholds,
        importedMembers,
        importedReceipts,
        skippedDuplicates,
        errorCount: plan.summary.errorCount,
        totalImportedPaise,
        maxImportedReceiptNo,
      },
      requestId: params.requestId,
      ipHash: params.ipHash,
    });

    return {
      importedHouseholds,
      importedMembers,
      importedReceipts,
      skippedDuplicates,
      errorCount: plan.summary.errorCount,
      totalImportedPaise,
      maxImportedReceiptNo,
      errors: plan.summary.errors,
      errorsCsv: plan.summary.errorsCsv,
    };
  });
}

/**
 * Generates a crisp sample `.xlsx` template workbook strictly with `exceljs`.
 */
export async function buildSampleExcelTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Mahallu Fund";
  wb.created = new Date();

  const currentYm = getCurrentIstYearMonth();
  const todayIst = getCurrentIstDateString();

  const ws = wb.addWorksheet("Records");
  ws.columns = [
    { header: "Ward", key: "ward", width: 10 },
    { header: "House No", key: "houseNo", width: 12 },
    { header: "House Name", key: "houseName", width: 22 },
    { header: "Member Name", key: "memberName", width: 24 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Monthly Vari (₹)", key: "monthlyVari", width: 16 },
    { header: "Joined Date", key: "joinedDate", width: 14 },
    { header: "Fund Category", key: "fund", width: 20 },
    { header: "Billing Year", key: "year", width: 12 },
    { header: "Billing Month", key: "month", width: 14 },
    { header: "Paid Amount (₹)", key: "paidAmount", width: 16 },
    { header: "Payment Mode", key: "mode", width: 16 },
    { header: "Receipt No", key: "receiptNo", width: 13 },
    { header: "Paid Date", key: "paidDate", width: 14 },
    { header: "Remarks", key: "remarks", width: 24 },
  ];

  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF047857" },
  };

  ws.addRows([
    {
      ward: "1",
      houseNo: "101",
      houseName: "Puthenveedu",
      memberName: "Abdul Kareem",
      phone: "9847012345",
      monthlyVari: 200,
      joinedDate: `${currentYm.year}-01-01`,
      fund: "MONTHLY_VARI",
      year: currentYm.year,
      month: currentYm.month,
      paidAmount: 200,
      mode: "CASH",
      receiptNo: 3101,
      paidDate: todayIst,
      remarks: "Sample monthly vari row",
    },
    {
      ward: "1",
      houseNo: "102",
      houseName: "Kunnath House",
      memberName: "Muhammed Ashraf",
      phone: "+919847098765",
      monthlyVari: 300,
      joinedDate: `${currentYm.year}-01-01`,
      fund: "ZAKAT",
      year: "",
      month: "",
      paidAmount: 2500,
      mode: "UPI",
      receiptNo: 3102,
      paidDate: todayIst,
      remarks: "Sample Zakat donation row",
    },
    {
      ward: "2",
      houseNo: "205",
      houseName: "Thayyil House",
      memberName: "Faisal Rahman",
      phone: "9447123456",
      monthlyVari: 150,
      joinedDate: `${currentYm.year}-01-01`,
      fund: "",
      year: "",
      month: "",
      paidAmount: "",
      mode: "",
      receiptNo: "",
      paidDate: "",
      remarks: "Member-only row (no payment yet)",
    },
  ]);

  const guide = wb.addWorksheet("Instructions");
  guide.columns = [
    { header: "Field", key: "field", width: 24 },
    { header: "Accepted Values & Notes", key: "notes", width: 72 },
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    {
      field: "Member Name",
      notes: "Required on every row. Existing members with matching house + name are reused automatically.",
    },
    {
      field: "Fund Category",
      notes: "MONTHLY_VARI, ZAKAT, SADAQAH, RAMADAN_EID, MASJID_MAINTENANCE, NIKAH_BURIAL (leave Paid Amount blank for member-only import).",
    },
    {
      field: "Payment Mode",
      notes: "CASH, UPI, BANK_TRANSFER, CHEQUE (also recognizes GPay, PhonePe, NEFT).",
    },
    {
      field: "Dates",
      notes: "YYYY-MM-DD (e.g. 2026-01-15) or DD/MM/YYYY (e.g. 15/01/2026) in IST.",
    },
    {
      field: "Receipt No",
      notes: "Optional positive integer. Leave blank for legacy unnumbered records; receipt_no_seq advances safely above MAX imported receipt number.",
    },
    {
      field: "Duplicate Safety",
      notes: "Re-uploading the exact same workbook safely skips duplicate rows without double-creating members or receipts.",
    },
  ]);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
