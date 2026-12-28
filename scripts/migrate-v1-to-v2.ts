import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { createDbPool, isLocalHostUrl, type MahalluDb } from "@/db";
import * as schemaModule from "@/db/schema";
import {
  auditLogs,
  expenses,
  households,
  memberFeeSchedules,
  members,
  organizationSettings,
  receiptAllocations,
  receipts,
  users,
  type MemberStatus,
  type PaymentMethod,
} from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { getCurrentIstDateString, rupeesToPaise } from "@/lib/dates";
import { FatalSecurityError, assertSecureRuntimeEnv } from "@/lib/env";

// ============================================================================
// 1. HARD SAFETY GUARD (NEVER TOUCHES LIVE SUPABASE OR PRODUCTION)
// ============================================================================

const SUPABASE_HOST_PATTERN = /(?:^|\.)supabase\.(?:co|com)$/i;

/**
 * Permanently refuses to run the v1->v2 ETL against production or any remote /
 * Supabase PostgreSQL host. Only local loopback targets are permitted.
 */
export function assertSafeMigrationTarget(
  connectionString: string,
  env: Record<string, string | undefined> = process.env,
): void {
  assertSecureRuntimeEnv(env);

  if (env.NODE_ENV === "production") {
    throw new FatalSecurityError(
      "REFUSED TO MIGRATE: `migrate-v1-to-v2` is permanently prohibited when NODE_ENV=production.",
    );
  }

  const trimmed = connectionString.trim();
  if (!trimmed) {
    throw new Error(
      "Missing database URL. Set DATABASE_ADMIN_URL or DATABASE_URL in `.env.local`.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new FatalSecurityError(
      "REFUSED TO MIGRATE: Target database URL could not be parsed safely.",
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new FatalSecurityError(
      `REFUSED TO MIGRATE: Unsupported protocol "${parsed.protocol}".`,
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (SUPABASE_HOST_PATTERN.test(hostname) || hostname.includes("supabase")) {
    throw new FatalSecurityError(
      "REFUSED TO MIGRATE: Remote Supabase hosts are permanently blocked for ETL execution. Use an isolated local PostgreSQL instance.",
    );
  }

  if (!isLocalHostUrl(trimmed)) {
    throw new FatalSecurityError(
      `REFUSED TO MIGRATE: Target host "${hostname}" is not local loopback (localhost/127.0.0.1/::1).`,
    );
  }
}

// ============================================================================
// 2. AUDITED LEGACY v1 SNAPSHOT SCHEMA TYPES
// ============================================================================

export interface LegacyMember {
  id: number;
  name: string;
  houseName: string | null;
  phone: string | null;
  monthlyAmount: number;
  status: "ACTIVE" | "INACTIVE" | "MOVED" | string;
  createdAt: string;
  updatedAt?: string;
}

export interface LegacyPayment {
  id: number;
  memberId: number;
  month: number;
  year: number;
  amountDue: number;
  amountPaid: number | null;
  status: "PAID" | "PARTIAL" | "PENDING" | string;
  paidAt: string | null;
  remarks: string | null;
  collectedBy: string | null;
  isGpay: boolean;
  receiptNo: number | null;
}

export interface LegacyExpense {
  id: number;
  title: string;
  amount: number;
  date: string;
  category: string;
  description: string | null;
  createdAt?: string;
}

export interface LegacySnapshot {
  exportedAt: string;
  sourceLabel: string;
  members: LegacyMember[];
  payments: LegacyPayment[];
  expenses: LegacyExpense[];
}

export type MigrationExceptionCode =
  | "DIRTY_PHONE"
  | "NULL_PAID_AT"
  | "INVALID_PAID_AT"
  | "DUPLICATE_RECEIPT_NO"
  | "DUPLICATE_ALLOCATION_PERIOD"
  | "MIXED_METHOD_SPLIT"
  | "NULL_RECEIPT_NO"
  | "SKIPPED_PENDING_STUB"
  | "INVALID_PAYMENT_REJECTED"
  | "INVALID_EXPENSE_REJECTED"
  | "UNKNOWN_MEMBER_REJECTED"
  | "STATUS_MAPPED"
  | "FALLBACK_MONTHLY_FEE";

export interface MigrationExceptionEntry {
  entityType: "MEMBER" | "PAYMENT" | "EXPENSE";
  legacyId: number;
  memberId: number | null;
  code: MigrationExceptionCode;
  originalValue: string;
  resolution: string;
  amountPaise: string;
}

export interface MigrateLegacySnapshotOptions {
  systemActorUserId: string;
  exceptionsCsvPath?: string;
}

export interface MigrateLegacySnapshotResult {
  sourceLabel: string;
  householdsInserted: number;
  membersInserted: number;
  membersReused: number;
  feeSchedulesInserted: number;
  receiptsInserted: number;
  receiptsReused: number;
  allocationsInserted: number;
  expensesInserted: number;
  expensesReused: number;
  skippedPendingStubs: number;
  rejectedRows: number;
  maxLegacyReceiptNo: number;
  advancedReceiptSeqTo: number;
  advancedExpenseVoucherSeqTo: number;
  exceptionsCount: number;
  exceptionsCsvPath: string;
  exceptions: MigrationExceptionEntry[];
}

export interface MemberParityRow {
  legacyMemberId: number;
  memberName: string;
  sourcePaidPaise: bigint;
  v2ReceiptsPaise: bigint;
  v2AllocationsPaise: bigint;
  variancePaise: bigint;
  sourcePaymentRows: number;
  importedAllocationRows: number;
  skippedPendingStubs: number;
}

export interface MigrationParityReport {
  passed: boolean;
  sourcePaymentRows: number;
  importedAllocationRows: number;
  skippedPendingStubs: number;
  rejectedRows: number;
  rowCountBalanced: boolean;
  sourceGrandTotalPaise: bigint;
  v2ReceiptsGrandTotalPaise: bigint;
  v2AllocationsGrandTotalPaise: bigint;
  grandTotalVariancePaise: bigint;
  sourceCashTotalPaise: bigint;
  v2CashTotalPaise: bigint;
  cashTotalVariancePaise: bigint;
  sourceUpiTotalPaise: bigint;
  v2UpiTotalPaise: bigint;
  upiTotalVariancePaise: bigint;
  sourceExpenseTotalPaise: bigint;
  v2ExpenseTotalPaise: bigint;
  expenseTotalVariancePaise: bigint;
  perMemberParity: MemberParityRow[];
}

// ============================================================================
// 3. DETERMINISTIC HELPERS (ZERO FLOAT MATH + CWE-1236 SAFE CSV)
// ============================================================================

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_INDIAN_MOBILE_10_RE = /^[6-9][0-9]{9}$/;

/**
 * Derives a deterministic RFC-4122 v5-formatted UUID from SHA-256 of `input`.
 */
export function deriveLegacyUuid(input: string): string {
  const digest = createHash("sha256").update(input, "utf8").digest();
  const bytes = new Uint8Array(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Converts legacy rupee amounts strictly to integer `bigint` paise without float math.
 */
function rupeesAmountToPaise(amount: number, label: string): bigint {
  if (!Number.isFinite(amount)) {
    throw new RangeError(`${label} must be finite; received ${amount}.`);
  }
  if (Number.isInteger(amount)) {
    return BigInt(amount) * 100n;
  }
  return rupeesToPaise(amount);
}

/**
 * Normalizes dirty Indian phone strings to strict `+91[6-9][0-9]{9}`.
 * Returns `{ phoneE164, hadDirtyInvalid }` so invalid strings are safely nulled
 * and logged without dropping the member record.
 */
export function normalizeIndianPhone(raw: string | null | undefined): {
  phoneE164: string | null;
  hadDirtyInvalid: boolean;
} {
  if (raw === null || raw === undefined) {
    return { phoneE164: null, hadDirtyInvalid: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { phoneE164: null, hadDirtyInvalid: false };
  }

  let digits = trimmed.replace(/[\s\-()./]/g, "");
  if (digits.startsWith("+91")) {
    digits = digits.slice(3);
  } else if (digits.startsWith("91") && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (VALID_INDIAN_MOBILE_10_RE.test(digits)) {
    return { phoneE164: `+91${digits}`, hadDirtyInvalid: false };
  }

  return { phoneE164: null, hadDirtyInvalid: true };
}

function mapLegacyMemberStatus(rawStatus: string): {
  status: MemberStatus;
  mappedFromUnknown: boolean;
} {
  const upper = rawStatus.trim().toUpperCase();
  if (
    upper === "ACTIVE" ||
    upper === "INACTIVE" ||
    upper === "MOVED" ||
    upper === "DECEASED" ||
    upper === "ARCHIVED"
  ) {
    return { status: upper, mappedFromUnknown: false };
  }
  return { status: "INACTIVE", mappedFromUnknown: true };
}

function isValidCalendarDateString(value: string): boolean {
  const match = ISO_DATE_ONLY_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function toIstBusinessDate(
  raw: string | null | undefined,
  fallbackDate: string,
): { date: string; reason: "OK" | "NULL" | "INVALID" } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { date: fallbackDate, reason: "NULL" };
  }
  const trimmed = raw.trim();
  if (ISO_DATE_ONLY_RE.test(trimmed)) {
    if (isValidCalendarDateString(trimmed)) {
      return { date: trimmed, reason: "OK" };
    }
    return { date: fallbackDate, reason: "INVALID" };
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { date: fallbackDate, reason: "INVALID" };
  }
  const ist = getCurrentIstDateString(parsed);
  if (isValidCalendarDateString(ist)) {
    return { date: ist, reason: "OK" };
  }
  return { date: fallbackDate, reason: "INVALID" };
}

function monthStartIso(year: number, month: number): string {
  const safeYear = Math.min(2100, Math.max(2000, Math.trunc(year)));
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month)));
  return `${String(safeYear).padStart(4, "0")}-${String(safeMonth).padStart(2, "0")}-01`;
}

function toMonthStartOfDate(dateStr: string): string {
  const [y, m] = dateStr.split("-");
  return `${y}-${m}-01`;
}

function computeBookAndPage(
  receiptNo: number,
  bookSize: number,
): { bookNo: number; pageNo: number } {
  const safeBookSize = Math.max(10, Math.min(500, bookSize));
  const zeroBased = Math.max(0, receiptNo - 1);
  return {
    bookNo: Math.floor(zeroBased / safeBookSize) + 1,
    pageNo: (zeroBased % safeBookSize) + 1,
  };
}

function appendRemark(
  existing: string | null,
  addition: string,
): string {
  const base = existing?.trim() ?? "";
  return base ? `${base} | ${addition}` : addition;
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and applies RFC 4180 CSV quoting.
 */
export function neutralizeCsvCell(value: string | number | bigint | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_INJECTION_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function writeExceptionsCsv(
  csvPath: string,
  entries: readonly MigrationExceptionEntry[],
): void {
  const dir = path.dirname(csvPath);
  if (dir && dir !== ".") {
    mkdirSync(dir, { recursive: true });
  }
  const header = [
    "entity_type",
    "legacy_id",
    "member_id",
    "exception_code",
    "original_value",
    "resolution",
    "amount_paise",
  ].join(",");

  const lines = entries.map((e) =>
    [
      neutralizeCsvCell(e.entityType),
      neutralizeCsvCell(e.legacyId),
      neutralizeCsvCell(e.memberId),
      neutralizeCsvCell(e.code),
      neutralizeCsvCell(e.originalValue),
      neutralizeCsvCell(e.resolution),
      neutralizeCsvCell(e.amountPaise),
    ].join(","),
  );

  writeFileSync(csvPath, `${header}\n${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`, "utf8");
}

function isPendingZeroPaidStub(payment: LegacyPayment): boolean {
  const statusUpper = payment.status.trim().toUpperCase();
  const paidNum = payment.amountPaid ?? 0;
  return statusUpper === "PENDING" && paidNum === 0;
}

function buildLegacyExpenseIdempotencyKey(expenseId: number): string {
  return deriveLegacyUuid(`legacy-v1-expense:${expenseId}`);
}

function buildLegacyPaymentIdempotencyKey(
  memberId: number,
  groupKey: string,
): string {
  return deriveLegacyUuid(`legacy-v1-payment:${memberId}:${groupKey}`);
}

// ============================================================================
// 4. SYNTHETIC LOCAL FIXTURE (ALL REAL-WORLD ANOMALIES, 100% FAKE DATA)
// ============================================================================

export function buildSyntheticLegacyV1Fixture(): LegacySnapshot {
  return {
    exportedAt: "2026-03-20T06:30:00.000Z",
    sourceLabel: "synthetic-legacy-v1-fixture-2026",
    members: [
      {
        id: 990001,
        name: "Synthetic Legacy Member 01",
        houseName: "Coconut Shade Manzil (Legacy)",
        phone: "98765 43210", // Dirty whitespace -> +919876543210
        monthlyAmount: 250,
        status: "ACTIVE",
        createdAt: "2025-01-10T05:00:00.000Z",
      },
      {
        id: 990002,
        name: "Synthetic Legacy Member 02",
        houseName: "Breeze Villa (Legacy)",
        phone: "09876543211", // Dirty leading zero -> +919876543211
        monthlyAmount: 300,
        status: "ACTIVE",
        createdAt: "2025-01-12T05:00:00.000Z",
      },
      {
        id: 990003,
        name: "Synthetic Legacy Member 03",
        houseName: "Spice Garden House (Legacy)",
        phone: "invalid-phone", // Invalid -> null + DIRTY_PHONE exception
        monthlyAmount: 200,
        status: "ACTIVE",
        createdAt: "2025-02-01T05:00:00.000Z",
      },
      {
        id: 990004,
        name: "Synthetic Legacy Member 04",
        houseName: null, // Null house name -> synthetic fallback
        phone: "+91-98765 43212", // Dirty +91 with dash/space -> +919876543212
        monthlyAmount: 500,
        status: "MOVED",
        createdAt: "2025-01-15T05:00:00.000Z",
      },
      {
        id: 990005,
        name: "Synthetic Legacy Member 05",
        houseName: "Harbour View (Legacy)",
        phone: null, // Clean null phone
        monthlyAmount: 250,
        status: "INACTIVE",
        createdAt: "2025-03-01T05:00:00.000Z",
      },
      {
        id: 990006,
        name: "Synthetic Legacy Member 06",
        houseName: "Paddy Field House (Legacy)",
        phone: "12345", // Too short -> null + DIRTY_PHONE exception
        monthlyAmount: 200,
        status: "ACTIVE",
        createdAt: "2025-04-01T05:00:00.000Z",
      },
    ],
    payments: [
      // Anomaly 1: Multi-month PAID Cash rows sharing one receiptNo (4501)
      {
        id: 880001,
        memberId: 990001,
        month: 1,
        year: 2025,
        amountDue: 250,
        amountPaid: 250,
        status: "PAID",
        paidAt: "2025-02-05T08:30:00.000Z",
        remarks: "Jan-Feb combined cash",
        collectedBy: "legacy-col-1",
        isGpay: false,
        receiptNo: 4501,
      },
      {
        id: 880002,
        memberId: 990001,
        month: 2,
        year: 2025,
        amountDue: 250,
        amountPaid: 250,
        status: "PAID",
        paidAt: "2025-02-05T08:30:00.000Z",
        remarks: "Jan-Feb combined cash",
        collectedBy: "legacy-col-1",
        isGpay: false,
        receiptNo: 4501,
      },
      // Anomaly 1b: Partial PAID UPI row (isGpay: true)
      {
        id: 880003,
        memberId: 990001,
        month: 3,
        year: 2025,
        amountDue: 250,
        amountPaid: 150,
        status: "PARTIAL",
        paidAt: "2025-03-10T11:00:00.000Z",
        remarks: "Partial GPay installment",
        collectedBy: "legacy-col-1",
        isGpay: true,
        receiptNo: 4502,
      },
      // Anomaly 3: Duplicate receiptNo (4505) shared across TWO DIFFERENT members (990001 & 990002)
      {
        id: 880004,
        memberId: 990001,
        month: 4,
        year: 2025,
        amountDue: 250,
        amountPaid: 250,
        status: "PAID",
        paidAt: "2025-04-06T09:15:00.000Z",
        remarks: "First holder of #4505",
        collectedBy: "legacy-col-1",
        isGpay: false,
        receiptNo: 4505,
      },
      {
        id: 880005,
        memberId: 990002,
        month: 4,
        year: 2025,
        amountDue: 300,
        amountPaid: 300,
        status: "PAID",
        paidAt: "2025-04-07T10:00:00.000Z",
        remarks: "Colliding holder of #4505",
        collectedBy: "legacy-col-2",
        isGpay: true,
        receiptNo: 4505,
      },
      // Anomaly 2: PAID row with paidAt: null (fallback to YYYY-MM-01)
      {
        id: 880006,
        memberId: 990002,
        month: 5,
        year: 2025,
        amountDue: 300,
        amountPaid: 300,
        status: "PAID",
        paidAt: null,
        remarks: "Legacy missing paidAt timestamp",
        collectedBy: "legacy-col-2",
        isGpay: false,
        receiptNo: 4508,
      },
      // Anomaly 4: PAID row with receiptNo: null (legacy backfill)
      {
        id: 880007,
        memberId: 990003,
        month: 2,
        year: 2025,
        amountDue: 200,
        amountPaid: 200,
        status: "PAID",
        paidAt: "2025-02-18T14:20:00.000Z",
        remarks: "=SUM(A1) unnumbered backfill check",
        collectedBy: "legacy-col-1",
        isGpay: true,
        receiptNo: null,
      },
      // Anomaly 5: PENDING zero-paid stubs (must be skipped, NOT imported!)
      {
        id: 880008,
        memberId: 990003,
        month: 3,
        year: 2025,
        amountDue: 200,
        amountPaid: 0,
        status: "PENDING",
        paidAt: null,
        remarks: "Unpaid pending stub",
        collectedBy: null,
        isGpay: false,
        receiptNo: null,
      },
      {
        id: 880009,
        memberId: 990005,
        month: 4,
        year: 2025,
        amountDue: 250,
        amountPaid: null,
        status: "PENDING",
        paidAt: null,
        remarks: "Null amountPaid pending stub",
        collectedBy: null,
        isGpay: false,
        receiptNo: null,
      },
      // High receipt number (4512) to verify sequence advances strictly past 4512
      {
        id: 880010,
        memberId: 990004,
        month: 1,
        year: 2025,
        amountDue: 500,
        amountPaid: 500,
        status: "PAID",
        paidAt: "2025-01-20T07:00:00.000Z",
        remarks: "Settled before moving",
        collectedBy: "legacy-col-1",
        isGpay: false,
        receiptNo: 4512,
      },
      {
        id: 880011,
        memberId: 990006,
        month: 4,
        year: 2025,
        amountDue: 200,
        amountPaid: 200,
        status: "PAID",
        paidAt: "2025-04-28T18:45:00.000Z", // 2025-04-29 00:15 IST!
        remarks: "IST midnight boundary GPay",
        collectedBy: "legacy-col-2",
        isGpay: true,
        receiptNo: 4510,
      },
    ],
    expenses: [
      {
        id: 770001,
        title: "Synthetic Legacy Imam Honorarium",
        amount: 18000,
        date: "2025-02-01",
        category: "Salary",
        description: "Legacy Feb 2025 honorarium",
      },
      {
        id: 770002,
        title: "Synthetic Legacy Electricity Bill",
        amount: 3450,
        date: "2025-03-12",
        category: "Electricity/Water",
        description: "Legacy bi-monthly KSEB bill",
      },
      {
        id: 770003,
        title: "Synthetic Legacy Sound Repair",
        amount: 1200,
        date: "2025-04-15",
        category: "Maintenance",
        description: "Legacy mic cable replacement",
      },
    ],
  };
}

// ============================================================================
// 5. IDEMPOTENT ZERO-DATA-LOSS MIGRATION ENGINE
// ============================================================================

interface PlannedAllocation {
  legacyPaymentId: number;
  billingYear: number;
  billingMonth: number;
  amountDueSnapshotPaise: bigint | null;
  allocatedPaise: bigint;
}

interface PlannedReceiptGroup {
  idempotencyKey: string;
  legacyMemberId: number;
  receiptNo: number | null;
  paymentMethod: PaymentMethod;
  paidDate: string;
  remarks: string | null;
  allocations: PlannedAllocation[];
  totalAmountPaise: bigint;
}

export async function migrateLegacySnapshot(
  database: MahalluDb,
  snapshot: LegacySnapshot,
  options: MigrateLegacySnapshotOptions,
): Promise<MigrateLegacySnapshotResult> {
  const exceptionsCsvPath = path.resolve(
    options.exceptionsCsvPath || "migration_exceptions.csv",
  );
  const exceptions: MigrationExceptionEntry[] = [];

  // 1. Verify systemActorUserId exists before making any writes
  const actorRows = await database
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, options.systemActorUserId))
    .limit(1);

  const actor = actorRows[0];
  if (!actor) {
    throw new Error(
      `System actor user "${options.systemActorUserId}" does not exist in users table.`,
    );
  }

  // 2. Ensure core fund categories & organization settings exist
  const { fundCategoryByCode } = await seedCoreData(database);
  const variFundId = fundCategoryByCode.MONTHLY_VARI;
  const orgRows = await database
    .select({ receiptBookSize: organizationSettings.receiptBookSize })
    .from(organizationSettings)
    .where(eq(organizationSettings.id, 1))
    .limit(1);
  const bookSize = orgRows[0]?.receiptBookSize ?? 50;

  let householdsInserted = 0;
  let membersInserted = 0;
  let membersReused = 0;
  let feeSchedulesInserted = 0;
  let receiptsInserted = 0;
  let receiptsReused = 0;
  let allocationsInserted = 0;
  let expensesInserted = 0;
  let expensesReused = 0;
  let skippedPendingStubs = 0;
  let rejectedRows = 0;

  // Deterministic ordering by legacy id guarantees identical outcomes on re-runs
  const sortedMembers = [...snapshot.members].sort((a, b) => a.id - b.id);
  const sortedPayments = [...snapshot.payments].sort((a, b) => a.id - b.id);
  const sortedExpenses = [...snapshot.expenses].sort((a, b) => a.id - b.id);

  // Compute earliest payment month per member so fee schedule covers all historical months
  const earliestMonthByLegacyMember = new Map<number, string>();
  for (const p of sortedPayments) {
    if (isPendingZeroPaidStub(p)) {
      continue;
    }
    const ms = monthStartIso(p.year, p.month);
    const prev = earliestMonthByLegacyMember.get(p.memberId);
    if (!prev || ms < prev) {
      earliestMonthByLegacyMember.set(p.memberId, ms);
    }
  }

  // 3. Migrate Households, Members & Fee Schedules (Idempotent by legacy_member_id)
  const v2MemberIdByLegacyId = new Map<number, number>();
  const legacyMemberIdSet = new Set(sortedMembers.map((m) => m.id));

  for (const m of sortedMembers) {
    const existingMemberRows = await database
      .select({ id: members.id })
      .from(members)
      .where(eq(members.legacyMemberId, m.id))
      .limit(1);

    const { phoneE164, hadDirtyInvalid } = normalizeIndianPhone(m.phone);
    if (hadDirtyInvalid) {
      exceptions.push({
        entityType: "MEMBER",
        legacyId: m.id,
        memberId: m.id,
        code: "DIRTY_PHONE",
        originalValue: m.phone ?? "",
        resolution: "Set phone_e164 to NULL; member imported",
        amountPaise: "0",
      });
    }

    const { status, mappedFromUnknown } = mapLegacyMemberStatus(m.status);
    if (mappedFromUnknown) {
      exceptions.push({
        entityType: "MEMBER",
        legacyId: m.id,
        memberId: m.id,
        code: "STATUS_MAPPED",
        originalValue: m.status,
        resolution: `Mapped unknown status to ${status}`,
        amountPaise: "0",
      });
    }

    if (existingMemberRows[0]) {
      v2MemberIdByLegacyId.set(m.id, existingMemberRows[0].id);
      membersReused += 1;
      continue;
    }

    const createdDateResult = toIstBusinessDate(
      m.createdAt,
      earliestMonthByLegacyMember.get(m.id) ?? "2025-01-01",
    );
    const joinedDate = createdDateResult.date;
    const earliestPayMonth = earliestMonthByLegacyMember.get(m.id);
    const scheduleEffectiveFrom =
      earliestPayMonth && earliestPayMonth < toMonthStartOfDate(joinedDate)
        ? earliestPayMonth
        : toMonthStartOfDate(joinedDate);

    let monthlyPaise = rupeesAmountToPaise(
      m.monthlyAmount,
      `LegacyMember(${m.id}).monthlyAmount`,
    );
    if (monthlyPaise <= 0n) {
      exceptions.push({
        entityType: "MEMBER",
        legacyId: m.id,
        memberId: m.id,
        code: "FALLBACK_MONTHLY_FEE",
        originalValue: String(m.monthlyAmount),
        resolution: "Replaced non-positive monthlyAmount with ₹100 (10000 paise)",
        amountPaise: "10000",
      });
      monthlyPaise = 10_000n;
    }

    const houseNameEn =
      m.houseName?.trim() || `Legacy Household #${m.id}`;

    const [hh] = await database
      .insert(households)
      .values({
        wardNo: "LEGACY",
        houseNo: String(m.id),
        houseNameEn,
        address: `Migrated from ${snapshot.sourceLabel}`,
        createdBy: actor.id,
      })
      .returning({ id: households.id });
    householdsInserted += 1;

    const [insertedMember] = await database
      .insert(members)
      .values({
        householdId: hh.id,
        legacyMemberId: m.id,
        memberCode: `LEGACY-${m.id}`,
        nameEn: m.name.trim() || `Legacy Member #${m.id}`,
        phoneE164,
        isHeadOfHousehold: true,
        isAdultAttested: true,
        currentMonthlyPaise: monthlyPaise,
        status,
        joinedDate,
        createdBy: actor.id,
      })
      .returning({ id: members.id });

    v2MemberIdByLegacyId.set(m.id, insertedMember.id);
    membersInserted += 1;

    const schedInserted = await database
      .insert(memberFeeSchedules)
      .values({
        memberId: insertedMember.id,
        monthlyAmountPaise: monthlyPaise,
        effectiveFrom: scheduleEffectiveFrom,
        effectiveTo: null,
        createdBy: actor.id,
      })
      .onConflictDoNothing()
      .returning({ id: memberFeeSchedules.id });
    feeSchedulesInserted += schedInserted.length;
  }

  // 4. Plan Legacy Payments -> Receipts & Allocations (Handling ALL Anomalies)
  let maxLegacyReceiptNo = 0;
  const receiptNoOwnerMemberId = new Map<number, number>();
  const receiptGroupsByKey = new Map<string, PlannedReceiptGroup>();
  const usedPeriodsByGroupKey = new Map<string, Set<string>>();

  for (const p of sortedPayments) {
    if (isPendingZeroPaidStub(p)) {
      skippedPendingStubs += 1;
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "SKIPPED_PENDING_STUB",
        originalValue: `status=${p.status}, amountPaid=${String(p.amountPaid)}`,
        resolution: "Skipped unpaid PENDING stub (not imported as zero receipt)",
        amountPaise: "0",
      });
      continue;
    }

    if (!legacyMemberIdSet.has(p.memberId) || !v2MemberIdByLegacyId.has(p.memberId)) {
      rejectedRows += 1;
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "UNKNOWN_MEMBER_REJECTED",
        originalValue: `memberId=${p.memberId}`,
        resolution: "Rejected: referenced legacy member missing from snapshot",
        amountPaise: "0",
      });
      continue;
    }

    const paidPaise = rupeesAmountToPaise(
      p.amountPaid ?? 0,
      `LegacyPayment(${p.id}).amountPaid`,
    );
    if (paidPaise <= 0n || p.year < 2000 || p.year > 2100 || p.month < 1 || p.month > 12) {
      rejectedRows += 1;
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "INVALID_PAYMENT_REJECTED",
        originalValue: `paid=${String(p.amountPaid)}, year=${p.year}, month=${p.month}`,
        resolution: "Rejected: invalid amount or billing period",
        amountPaise: paidPaise.toString(),
      });
      continue;
    }

    const duePaiseRaw = rupeesAmountToPaise(
      p.amountDue,
      `LegacyPayment(${p.id}).amountDue`,
    );
    const amountDueSnapshotPaise = duePaiseRaw > 0n ? duePaiseRaw : null;

    const fallbackDate = monthStartIso(p.year, p.month);
    const dateResolved = toIstBusinessDate(p.paidAt, fallbackDate);
    if (dateResolved.reason === "NULL") {
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "NULL_PAID_AT",
        originalValue: "null",
        resolution: `Fallback paid_date to billing month start ${dateResolved.date}`,
        amountPaise: paidPaise.toString(),
      });
    } else if (dateResolved.reason === "INVALID") {
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "INVALID_PAID_AT",
        originalValue: p.paidAt ?? "",
        resolution: `Fallback paid_date to billing month start ${dateResolved.date}`,
        amountPaise: paidPaise.toString(),
      });
    }

    const paymentMethod: PaymentMethod = p.isGpay ? "UPI" : "CASH";
    let effectiveReceiptNo: number | null =
      p.receiptNo !== null && Number.isInteger(p.receiptNo) && p.receiptNo > 0
        ? p.receiptNo
        : null;

    if (effectiveReceiptNo !== null && effectiveReceiptNo > maxLegacyReceiptNo) {
      maxLegacyReceiptNo = effectiveReceiptNo;
    }

    let groupKey: string;
    let groupRemark = p.remarks?.trim() || null;

    if (effectiveReceiptNo === null) {
      exceptions.push({
        entityType: "PAYMENT",
        legacyId: p.id,
        memberId: p.memberId,
        code: "NULL_RECEIPT_NO",
        originalValue: "null",
        resolution: "Imported cleanly as legacy backfill receipt with receipt_no=NULL",
        amountPaise: paidPaise.toString(),
      });
      groupKey = `payment-${p.id}`;
      groupRemark = appendRemark(
        groupRemark,
        `Legacy v1 backfill payment #${p.id} (no receiptNo)`,
      );
    } else {
      const existingOwner = receiptNoOwnerMemberId.get(effectiveReceiptNo);
      if (existingOwner !== undefined && existingOwner !== p.memberId) {
        const collidingNo = effectiveReceiptNo;
        exceptions.push({
          entityType: "PAYMENT",
          legacyId: p.id,
          memberId: p.memberId,
          code: "DUPLICATE_RECEIPT_NO",
          originalValue: String(collidingNo),
          resolution: `Receipt #${collidingNo} already claimed by member #${existingOwner}; imported with receipt_no=NULL and remark`,
          amountPaise: paidPaise.toString(),
        });
        effectiveReceiptNo = null;
        groupKey = `dup-rcpt-${collidingNo}-payment-${p.id}`;
        groupRemark = appendRemark(
          groupRemark,
          `Legacy v1 duplicate receiptNo #${collidingNo} (claimed by member #${existingOwner})`,
        );
      } else {
        receiptNoOwnerMemberId.set(effectiveReceiptNo, p.memberId);
        const candidateKey = `rcpt-${effectiveReceiptNo}-${paymentMethod}`;
        const existingOtherMethodKey =
          paymentMethod === "CASH"
            ? `rcpt-${effectiveReceiptNo}-UPI`
            : `rcpt-${effectiveReceiptNo}-CASH`;

        if (receiptGroupsByKey.has(existingOtherMethodKey)) {
          const splitNo = effectiveReceiptNo;
          exceptions.push({
            entityType: "PAYMENT",
            legacyId: p.id,
            memberId: p.memberId,
            code: "MIXED_METHOD_SPLIT",
            originalValue: `receiptNo=${splitNo}, method=${paymentMethod}`,
            resolution: `Split mixed Cash/UPI rows on receipt #${splitNo}; secondary stored with receipt_no=NULL`,
            amountPaise: paidPaise.toString(),
          });
          effectiveReceiptNo = null;
          groupKey = `split-rcpt-${splitNo}-payment-${p.id}`;
          groupRemark = appendRemark(
            groupRemark,
            `Legacy v1 mixed-method split from receiptNo #${splitNo}`,
          );
        } else {
          const periodTag = `${p.year}-${String(p.month).padStart(2, "0")}`;
          const existingPeriods = usedPeriodsByGroupKey.get(candidateKey);
          if (existingPeriods && existingPeriods.has(periodTag)) {
            const dupPeriodNo = effectiveReceiptNo;
            exceptions.push({
              entityType: "PAYMENT",
              legacyId: p.id,
              memberId: p.memberId,
              code: "DUPLICATE_ALLOCATION_PERIOD",
              originalValue: `receiptNo=${dupPeriodNo}, period=${periodTag}`,
              resolution: `Split duplicate billing period inside receipt #${dupPeriodNo}; secondary stored with receipt_no=NULL`,
              amountPaise: paidPaise.toString(),
            });
            effectiveReceiptNo = null;
            groupKey = `dup-period-${dupPeriodNo}-payment-${p.id}`;
            groupRemark = appendRemark(
              groupRemark,
              `Legacy v1 duplicate period ${periodTag} from receiptNo #${dupPeriodNo}`,
            );
          } else {
            groupKey = candidateKey;
          }
        }
      }
    }

    const existingGroup = receiptGroupsByKey.get(groupKey);
    const alloc: PlannedAllocation = {
      legacyPaymentId: p.id,
      billingYear: p.year,
      billingMonth: p.month,
      amountDueSnapshotPaise,
      allocatedPaise: paidPaise,
    };

    if (existingGroup) {
      existingGroup.allocations.push(alloc);
      existingGroup.totalAmountPaise += paidPaise;
      if (dateResolved.date > existingGroup.paidDate) {
        existingGroup.paidDate = dateResolved.date;
      }
      const periods = usedPeriodsByGroupKey.get(groupKey)!;
      periods.add(`${p.year}-${String(p.month).padStart(2, "0")}`);
    } else {
      receiptGroupsByKey.set(groupKey, {
        idempotencyKey: buildLegacyPaymentIdempotencyKey(p.memberId, groupKey),
        legacyMemberId: p.memberId,
        receiptNo: effectiveReceiptNo,
        paymentMethod,
        paidDate: dateResolved.date,
        remarks: groupRemark,
        allocations: [alloc],
        totalAmountPaise: paidPaise,
      });
      usedPeriodsByGroupKey.set(
        groupKey,
        new Set([`${p.year}-${String(p.month).padStart(2, "0")}`]),
      );
    }
  }

  // 5. Insert Planned Receipts & Allocations (Idempotent by idempotency_key)
  for (const group of receiptGroupsByKey.values()) {
    const v2MemberId = v2MemberIdByLegacyId.get(group.legacyMemberId)!;

    const existingReceipt = await database
      .select({ id: receipts.id })
      .from(receipts)
      .where(eq(receipts.idempotencyKey, group.idempotencyKey))
      .limit(1);

    if (existingReceipt[0]) {
      receiptsReused += 1;
      continue;
    }

    const bp =
      group.receiptNo !== null
        ? computeBookAndPage(group.receiptNo, bookSize)
        : { bookNo: 1, pageNo: 1 };

    // Insert inside a transaction so header + allocations stay atomic
    const txStats = await database.transaction(async (tx) => {
      const [insertedRcpt] = await tx
        .insert(receipts)
        .values({
          receiptNo: group.receiptNo,
          bookNo: bp.bookNo,
          pageNo: bp.pageNo,
          idempotencyKey: group.idempotencyKey,
          memberId: v2MemberId,
          totalAmountPaise: group.totalAmountPaise,
          paymentMethod: group.paymentMethod,
          paidDate: group.paidDate,
          status: "POSTED",
          remarks: group.remarks,
          isLegacyBackfill: true,
          collectedBy: actor.id,
        })
        .onConflictDoNothing({ target: receipts.idempotencyKey })
        .returning({ id: receipts.id });

      if (!insertedRcpt) {
        return { insertedReceipt: 0, insertedAllocs: 0 };
      }

      const allocRows = await tx
        .insert(receiptAllocations)
        .values(
          group.allocations.map((alloc) => ({
            receiptId: insertedRcpt.id,
            memberId: v2MemberId,
            fundCategoryId: variFundId,
            billingYear: alloc.billingYear,
            billingMonth: alloc.billingMonth,
            amountDueSnapshotPaise: alloc.amountDueSnapshotPaise,
            allocatedPaise: alloc.allocatedPaise,
          })),
        )
        .returning({ id: receiptAllocations.id });

      return {
        insertedReceipt: 1,
        insertedAllocs: allocRows.length,
      };
    });

    if (txStats.insertedReceipt > 0) {
      receiptsInserted += txStats.insertedReceipt;
      allocationsInserted += txStats.insertedAllocs;
    } else {
      receiptsReused += 1;
    }
  }

  // 6. Migrate Legacy Expenses (Idempotent by deterministic idempotency_key)
  for (const exp of sortedExpenses) {
    const expPaise = rupeesAmountToPaise(
      exp.amount,
      `LegacyExpense(${exp.id}).amount`,
    );
    if (expPaise <= 0n) {
      rejectedRows += 1;
      exceptions.push({
        entityType: "EXPENSE",
        legacyId: exp.id,
        memberId: null,
        code: "INVALID_EXPENSE_REJECTED",
        originalValue: String(exp.amount),
        resolution: "Rejected: expense amount must be > 0",
        amountPaise: expPaise.toString(),
      });
      continue;
    }

    const idempotencyKey = buildLegacyExpenseIdempotencyKey(exp.id);
    const existingExp = await database
      .select({ id: expenses.id })
      .from(expenses)
      .where(eq(expenses.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existingExp[0]) {
      expensesReused += 1;
      continue;
    }

    const expDateResult = toIstBusinessDate(exp.date, "2025-01-01");
    const insertedExp = await database
      .insert(expenses)
      .values({
        idempotencyKey,
        title: exp.title.trim() || `Legacy Expense #${exp.id}`,
        category: exp.category.trim() || "Misc",
        fundCategoryId: null,
        amountPaise: expPaise,
        paymentMethod: "CASH",
        expenseDate: expDateResult.date,
        description: exp.description?.trim() || null,
        status: "POSTED",
        recordedBy: actor.id,
      })
      .onConflictDoNothing({ target: expenses.idempotencyKey })
      .returning({ id: expenses.id });

    if (insertedExp.length > 0) {
      expensesInserted += 1;
    } else {
      expensesReused += 1;
    }
  }

  // 7. Safely Advance PostgreSQL Sequences (`receipt_no_seq` & `expense_voucher_seq`)
  const seqStatsRes = await database.execute<{
    cur_receipt_val: string;
    max_db_receipt_no: string;
    cur_voucher_val: string;
    max_db_voucher_no: string;
  }>(sql`
    SELECT
      (SELECT last_value FROM receipt_no_seq)::text AS cur_receipt_val,
      COALESCE((SELECT MAX(receipt_no) FROM receipts), 0)::text AS max_db_receipt_no,
      (SELECT last_value FROM expense_voucher_seq)::text AS cur_voucher_val,
      COALESCE((SELECT MAX(voucher_no) FROM expenses), 0)::text AS max_db_voucher_no
  `);

  const seqRow = seqStatsRes.rows[0];
  const curReceiptVal = Number(seqRow?.cur_receipt_val ?? 0);
  const maxDbReceiptNo = Number(seqRow?.max_db_receipt_no ?? 0);
  const curVoucherVal = Number(seqRow?.cur_voucher_val ?? 0);
  const maxDbVoucherNo = Number(seqRow?.max_db_voucher_no ?? 0);

  const targetReceiptSeq = Math.max(
    curReceiptVal,
    maxLegacyReceiptNo,
    maxDbReceiptNo,
  );
  if (targetReceiptSeq > 0) {
    await database.execute(
      sql`SELECT setval('receipt_no_seq', ${targetReceiptSeq}::bigint, true)`,
    );
  }

  const targetVoucherSeq = Math.max(curVoucherVal, maxDbVoucherNo);
  if (targetVoucherSeq > 0) {
    await database.execute(
      sql`SELECT setval('expense_voucher_seq', ${targetVoucherSeq}::bigint, true)`,
    );
  }

  // 8. Append Summary Audit Log Entry (only when new records were imported)
  const totalNewRecords =
    householdsInserted +
    membersInserted +
    receiptsInserted +
    expensesInserted;

  if (totalNewRecords > 0) {
    await database.insert(auditLogs).values({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: "LEGACY_V1_MIGRATION_IMPORTED",
      entityType: "migration",
      entityId: snapshot.sourceLabel,
      beforeState: null,
      afterState: {
        sourceLabel: snapshot.sourceLabel,
        exportedAt: snapshot.exportedAt,
        householdsInserted,
        membersInserted,
        feeSchedulesInserted,
        receiptsInserted,
        allocationsInserted,
        expensesInserted,
        skippedPendingStubs,
        rejectedRows,
        exceptionsCount: exceptions.length,
        advancedReceiptSeqTo: targetReceiptSeq,
        advancedExpenseVoucherSeqTo: targetVoucherSeq,
      },
      requestId: deriveLegacyUuid(
        `legacy-v1-audit:${snapshot.sourceLabel}:${snapshot.exportedAt}:${Date.now()}`,
      ),
      ipHash: null,
    });
  }

  // 9. Write Formula-Safe Migration Exceptions CSV
  writeExceptionsCsv(exceptionsCsvPath, exceptions);

  return {
    sourceLabel: snapshot.sourceLabel,
    householdsInserted,
    membersInserted,
    membersReused,
    feeSchedulesInserted,
    receiptsInserted,
    receiptsReused,
    allocationsInserted,
    expensesInserted,
    expensesReused,
    skippedPendingStubs,
    rejectedRows,
    maxLegacyReceiptNo,
    advancedReceiptSeqTo: targetReceiptSeq,
    advancedExpenseVoucherSeqTo: targetVoucherSeq,
    exceptionsCount: exceptions.length,
    exceptionsCsvPath,
    exceptions,
  };
}

// ============================================================================
// 6. AUTOMATED 100% PAISA-LEVEL PARITY RECONCILIATION CHECKER
// ============================================================================

export async function reconcileMigrationParity(
  database: MahalluDb,
  snapshot: LegacySnapshot,
  migrationResult: Pick<
    MigrateLegacySnapshotResult,
    "skippedPendingStubs" | "rejectedRows"
  >,
): Promise<MigrationParityReport> {
  // Source aggregates (pure bigint paise)
  const sourceByMember = new Map<
    number,
    { paidPaise: bigint; paymentRows: number; skippedStubs: number }
  >();
  for (const m of snapshot.members) {
    sourceByMember.set(m.id, {
      paidPaise: 0n,
      paymentRows: 0,
      skippedStubs: 0,
    });
  }

  let sourceGrandTotalPaise = 0n;
  let sourceCashTotalPaise = 0n;
  let sourceUpiTotalPaise = 0n;

  for (const p of snapshot.payments) {
    const bucket = sourceByMember.get(p.memberId) ?? {
      paidPaise: 0n,
      paymentRows: 0,
      skippedStubs: 0,
    };
    sourceByMember.set(p.memberId, bucket);

    if (isPendingZeroPaidStub(p)) {
      bucket.skippedStubs += 1;
      continue;
    }

    const paidPaise = rupeesAmountToPaise(
      p.amountPaid ?? 0,
      `LegacyPayment(${p.id}).amountPaid`,
    );
    if (paidPaise <= 0n || !sourceByMember.has(p.memberId)) {
      continue;
    }

    bucket.paidPaise += paidPaise;
    bucket.paymentRows += 1;
    sourceGrandTotalPaise += paidPaise;

    if (p.isGpay) {
      sourceUpiTotalPaise += paidPaise;
    } else {
      sourceCashTotalPaise += paidPaise;
    }
  }

  let sourceExpenseTotalPaise = 0n;
  const legacyExpenseKeys: string[] = [];
  for (const exp of snapshot.expenses) {
    const expPaise = rupeesAmountToPaise(
      exp.amount,
      `LegacyExpense(${exp.id}).amount`,
    );
    if (expPaise > 0n) {
      sourceExpenseTotalPaise += expPaise;
      legacyExpenseKeys.push(buildLegacyExpenseIdempotencyKey(exp.id));
    }
  }

  // Live v2 DB aggregates scoped to snapshot's legacy_member_id values
  const legacyMemberIds = snapshot.members.map((m) => m.id);
  const v2ReceiptsByLegacyMember = new Map<number, bigint>();
  const v2AllocationsByLegacyMember = new Map<
    number,
    { totalPaise: bigint; count: number }
  >();

  let v2ReceiptsGrandTotalPaise = 0n;
  let v2AllocationsGrandTotalPaise = 0n;
  let v2CashTotalPaise = 0n;
  let v2UpiTotalPaise = 0n;
  let importedAllocationRows = 0;

  if (legacyMemberIds.length > 0) {
    const rcptRows = await database
      .select({
        legacyMemberId: members.legacyMemberId,
        paymentMethod: receipts.paymentMethod,
        totalPaise: sql<string>`COALESCE(SUM(${receipts.totalAmountPaise}), 0)::bigint::text`,
      })
      .from(receipts)
      .innerJoin(members, eq(receipts.memberId, members.id))
      .where(
        and(
          inArray(members.legacyMemberId, legacyMemberIds),
          eq(receipts.isLegacyBackfill, true),
          eq(receipts.status, "POSTED"),
        ),
      )
      .groupBy(members.legacyMemberId, receipts.paymentMethod);

    for (const row of rcptRows) {
      if (row.legacyMemberId === null) {
        continue;
      }
      const amt = BigInt(row.totalPaise);
      v2ReceiptsGrandTotalPaise += amt;
      v2ReceiptsByLegacyMember.set(
        row.legacyMemberId,
        (v2ReceiptsByLegacyMember.get(row.legacyMemberId) ?? 0n) + amt,
      );
      if (row.paymentMethod === "CASH") {
        v2CashTotalPaise += amt;
      } else if (row.paymentMethod === "UPI") {
        v2UpiTotalPaise += amt;
      }
    }

    const allocRows = await database
      .select({
        legacyMemberId: members.legacyMemberId,
        totalPaise: sql<string>`COALESCE(SUM(${receiptAllocations.allocatedPaise}), 0)::bigint::text`,
        rowCount: sql<number>`COUNT(*)::int`,
      })
      .from(receiptAllocations)
      .innerJoin(receipts, eq(receiptAllocations.receiptId, receipts.id))
      .innerJoin(members, eq(receipts.memberId, members.id))
      .where(
        and(
          inArray(members.legacyMemberId, legacyMemberIds),
          eq(receipts.isLegacyBackfill, true),
          eq(receipts.status, "POSTED"),
        ),
      )
      .groupBy(members.legacyMemberId);

    for (const row of allocRows) {
      if (row.legacyMemberId === null) {
        continue;
      }
      const amt = BigInt(row.totalPaise);
      const cnt = Number(row.rowCount);
      v2AllocationsGrandTotalPaise += amt;
      importedAllocationRows += cnt;
      v2AllocationsByLegacyMember.set(row.legacyMemberId, {
        totalPaise: amt,
        count: cnt,
      });
    }
  }

  let v2ExpenseTotalPaise = 0n;
  if (legacyExpenseKeys.length > 0) {
    const expRows = await database
      .select({
        totalPaise: sql<string>`COALESCE(SUM(${expenses.amountPaise}), 0)::bigint::text`,
      })
      .from(expenses)
      .where(
        and(
          inArray(expenses.idempotencyKey, legacyExpenseKeys),
          eq(expenses.status, "POSTED"),
        ),
      );
    v2ExpenseTotalPaise = BigInt(expRows[0]?.totalPaise ?? "0");
  }

  const perMemberParity: MemberParityRow[] = [...snapshot.members]
    .sort((a, b) => a.id - b.id)
    .map((m) => {
      const src = sourceByMember.get(m.id) ?? {
        paidPaise: 0n,
        paymentRows: 0,
        skippedStubs: 0,
      };
      const v2Rcpt = v2ReceiptsByLegacyMember.get(m.id) ?? 0n;
      const v2Alloc = v2AllocationsByLegacyMember.get(m.id) ?? {
        totalPaise: 0n,
        count: 0,
      };
      const variancePaise = v2Rcpt - src.paidPaise;
      const allocMismatch = v2Alloc.totalPaise !== v2Rcpt;

      return {
        legacyMemberId: m.id,
        memberName: m.name,
        sourcePaidPaise: src.paidPaise,
        v2ReceiptsPaise: v2Rcpt,
        v2AllocationsPaise: v2Alloc.totalPaise,
        variancePaise: allocMismatch ? v2Alloc.totalPaise - src.paidPaise : variancePaise,
        sourcePaymentRows: src.paymentRows,
        importedAllocationRows: v2Alloc.count,
        skippedPendingStubs: src.skippedStubs,
      };
    });

  const sourcePaymentRows = snapshot.payments.length;
  const rowCountBalanced =
    sourcePaymentRows ===
    importedAllocationRows +
      migrationResult.skippedPendingStubs +
      migrationResult.rejectedRows;

  const grandTotalVariancePaise =
    v2ReceiptsGrandTotalPaise - sourceGrandTotalPaise;
  const allocationsHeaderVariancePaise =
    v2AllocationsGrandTotalPaise - v2ReceiptsGrandTotalPaise;
  const cashTotalVariancePaise = v2CashTotalPaise - sourceCashTotalPaise;
  const upiTotalVariancePaise = v2UpiTotalPaise - sourceUpiTotalPaise;
  const expenseTotalVariancePaise =
    v2ExpenseTotalPaise - sourceExpenseTotalPaise;
  const allMembersZeroVariance = perMemberParity.every(
    (m) => m.variancePaise === 0n && m.v2AllocationsPaise === m.v2ReceiptsPaise,
  );

  const passed =
    rowCountBalanced &&
    migrationResult.rejectedRows === 0 &&
    grandTotalVariancePaise === 0n &&
    allocationsHeaderVariancePaise === 0n &&
    cashTotalVariancePaise === 0n &&
    upiTotalVariancePaise === 0n &&
    expenseTotalVariancePaise === 0n &&
    allMembersZeroVariance;

  return {
    passed,
    sourcePaymentRows,
    importedAllocationRows,
    skippedPendingStubs: migrationResult.skippedPendingStubs,
    rejectedRows: migrationResult.rejectedRows,
    rowCountBalanced,
    sourceGrandTotalPaise,
    v2ReceiptsGrandTotalPaise,
    v2AllocationsGrandTotalPaise,
    grandTotalVariancePaise,
    sourceCashTotalPaise,
    v2CashTotalPaise,
    cashTotalVariancePaise,
    sourceUpiTotalPaise,
    v2UpiTotalPaise,
    upiTotalVariancePaise,
    sourceExpenseTotalPaise,
    v2ExpenseTotalPaise,
    expenseTotalVariancePaise,
    perMemberParity,
  };
}

// ============================================================================
// 7. CLI ENTRYPOINT (DIRECT EXECUTION ONLY — `--fixture` OR `--input <file>`)
// ============================================================================

function parseCliArg(argv: readonly string[], flag: string): string | null {
  const idx = argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= argv.length) {
    return null;
  }
  return argv[idx + 1] ?? null;
}

async function runCli(): Promise<void> {
  loadEnv({ path: ".env.local" });

  const targetUrl =
    process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL || "";
  assertSafeMigrationTarget(targetUrl, process.env);

  const useFixture = process.argv.includes("--fixture");
  const inputFilePath = parseCliArg(process.argv, "--input");
  const exceptionsCsvPath =
    parseCliArg(process.argv, "--exceptions") ?? "migration_exceptions.csv";
  const actorUserId =
    parseCliArg(process.argv, "--actor") ?? "usr-seed-president";

  if (!useFixture && !inputFilePath) {
    throw new Error(
      "Usage: tsx scripts/migrate-v1-to-v2.ts --fixture | --input <local-snapshot.json> [--actor <userId>] [--exceptions <path>]",
    );
  }

  const snapshot: LegacySnapshot = useFixture
    ? buildSyntheticLegacyV1Fixture()
    : (JSON.parse(readFileSync(path.resolve(inputFilePath!), "utf8")) as LegacySnapshot);

  const pool = createDbPool(targetUrl);
  const database = drizzle(pool, { schema: schemaModule });

  try {
    const result = await migrateLegacySnapshot(database, snapshot, {
      systemActorUserId: actorUserId,
      exceptionsCsvPath,
    });
    const parity = await reconcileMigrationParity(database, snapshot, result);

    console.info("[migrate-v1-to-v2] Migration complete:", {
      sourceLabel: result.sourceLabel,
      householdsInserted: result.householdsInserted,
      membersInserted: result.membersInserted,
      membersReused: result.membersReused,
      receiptsInserted: result.receiptsInserted,
      receiptsReused: result.receiptsReused,
      allocationsInserted: result.allocationsInserted,
      expensesInserted: result.expensesInserted,
      expensesReused: result.expensesReused,
      skippedPendingStubs: result.skippedPendingStubs,
      rejectedRows: result.rejectedRows,
      exceptionsCount: result.exceptionsCount,
      advancedReceiptSeqTo: result.advancedReceiptSeqTo,
      parityPassed: parity.passed,
      grandTotalVariancePaise: parity.grandTotalVariancePaise.toString(),
    });

    if (!parity.passed) {
      throw new Error(
        `Migration parity reconciliation FAILED: grandTotalVariancePaise=${parity.grandTotalVariancePaise.toString()}`,
      );
    }
  } finally {
    await pool.end();
  }
}

const isMainModule =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli().catch((error: unknown) => {
    console.error("[migrate-v1-to-v2] Aborted:", error);
    process.exitCode = 1;
  });
}
