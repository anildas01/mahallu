import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  auditLogs,
  fundCategories,
  households,
  memberFeeSchedules,
  members,
  organizationSettings,
  PAYMENT_METHODS,
  receiptAllocations,
  receipts,
  users,
  type MemberStatus,
  type PaymentMethod,
} from "@/db/schema";
import { DEFAULT_ORGANIZATION_SETTINGS } from "@/db/seed-funds";
import { paiseToEnglishWords, paiseToMalayalamWords } from "@/lib/amount-words";
import {
  getCurrentIstYearMonth,
  getMonthHalfOpenBounds,
} from "@/lib/dates";
import type { Role } from "@/lib/rbac";
import type { AuthenticatedActor } from "@/lib/session";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const MONTH_LABELS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const MONTH_LABELS_ML = [
  "ജനുവരി",
  "ഫെബ്രുവരി",
  "മാർച്ച്",
  "ഏപ്രിൽ",
  "മേയ്",
  "ജൂൺ",
  "ജൂലൈ",
  "ഓഗസ്റ്റ്",
  "സെപ്റ്റംബർ",
  "ഒക്ടോബർ",
  "നവംബർ",
  "ഡിസംബർ",
] as const;

export const PAYMENT_METHOD_LABELS: Record<
  PaymentMethod,
  { en: string; ml: string }
> = {
  CASH: { en: "Cash", ml: "ക്യാഷ്" },
  UPI: { en: "UPI / GPay", ml: "യുപിഐ" },
  BANK_TRANSFER: { en: "Bank Transfer", ml: "ബാങ്ക് ട്രാൻസ്ഫർ" },
  CHEQUE: { en: "Cheque", ml: "ചെക്ക്" },
};

function toBigInt(value: unknown): bigint {
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "number") {
    return BigInt(Math.trunc(value));
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return 0n;
    }
    return BigInt(trimmed);
  }
  return 0n;
}

function toSafePaise(value: bigint): number {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError(
      `Paise total ${value.toString()} exceeds JavaScript safe integer bounds.`,
    );
  }
  return Number(value);
}

function assertIsoDate(value: string, label: string): void {
  if (!ISO_DATE_RE.test(value)) {
    throw new RangeError(`Invalid ${label} date "${value}". Expected YYYY-MM-DD.`);
  }
}

export function formatBillingPeriod(
  year: number | null,
  month: number | null,
): { en: string; ml: string } {
  if (!year || !month || month < 1 || month > 12) {
    return { en: "—", ml: "—" };
  }
  const shortEn = MONTH_LABELS_EN[month - 1].slice(0, 3);
  const ml = MONTH_LABELS_ML[month - 1];
  return {
    en: `${shortEn} ${year}`,
    ml: `${ml} ${year}`,
  };
}

// ============================================================================
// SHARED DTO TYPES (Safe integer paise numbers for JSON / RSC transport)
// ============================================================================

export interface OrganizationSettingsDto {
  mahalluNameEn: string;
  mahalluNameMl: string;
  addressEn: string;
  addressMl: string;
  registrationNo: string | null;
  receiptBookSize: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
  grievanceOfficerName: string;
  grievanceOfficerContact: string;
  privacyPolicyVersion: string;
  presidentSignatureDataUrl: string | null;
  presidentSignatoryName: string | null;
  presidentSignatoryTitle: string;
  presidentSignatureUpdatedAt: string | null;
}

export interface CashbookMethodBreakdown {
  paymentMethod: PaymentMethod;
  openingBalancePaise: number;
  inflowsPaise: number;
  outflowsPaise: number;
  netMovementPaise: number;
  closingBalancePaise: number;
  receiptCount: number;
  expenseCount: number;
}

export interface CashbookFundBreakdown {
  fundCategoryId: number;
  code: string;
  nameEn: string;
  nameMl: string;
  inflowsPaise: number;
  outflowsPaise: number;
  netPaise: number;
  receiptCount: number;
  expenseCount: number;
}

export interface CashbookSummary {
  startDate: string;
  endDate: string;
  openingBalancePaise: number;
  periodInflowsPaise: number;
  periodOutflowsPaise: number;
  netMovementPaise: number;
  closingBalancePaise: number;
  receiptCount: number;
  expenseCount: number;
  unallocatedOutflowsPaise: number;
  byPaymentMethod: Record<PaymentMethod, CashbookMethodBreakdown>;
  byFundCategory: CashbookFundBreakdown[];
}

export interface CashbookEntryRow {
  entryType: "RECEIPT" | "EXPENSE";
  id: number;
  referenceNumber: string;
  date: string;
  partyOrTitle: string;
  partyOrTitleMl: string | null;
  categorySummaryEn: string;
  categorySummaryMl: string | null;
  paymentMethod: PaymentMethod;
  utrOrRef: string | null;
  inflowPaise: number;
  outflowPaise: number;
  remarks: string | null;
  recordedByName: string;
}

export interface YearlyCashbookMonthRow {
  month: number;
  labelEn: string;
  labelMl: string;
  startDate: string;
  endDate: string;
  openingBalancePaise: number;
  inflowsPaise: number;
  outflowsPaise: number;
  netMovementPaise: number;
  closingBalancePaise: number;
  receiptCount: number;
  expenseCount: number;
  cashInflowsPaise: number;
  upiInflowsPaise: number;
  bankInflowsPaise: number;
  chequeInflowsPaise: number;
}

export interface YearlyCashbookReport {
  year: number;
  startDate: string;
  endDate: string;
  months: YearlyCashbookMonthRow[];
  annualSummary: CashbookSummary;
}

export type DuesPaymentStatus = "PAID" | "PARTIAL" | "UNPAID" | "OVERPAID";

export interface DuesRegisterMemberRow {
  memberId: number;
  memberCode: string | null;
  nameEn: string;
  nameMl: string | null;
  memberStatus: MemberStatus;
  joinedDate: string;
  householdId: number;
  wardNo: string | null;
  houseNo: string | null;
  houseNameEn: string;
  houseNameMl: string | null;
  duePaise: number;
  paidPaise: number;
  pendingPaise: number;
  overpaidPaise: number;
  receiptCount: number;
  paymentStatus: DuesPaymentStatus;
}

export interface DuesWardSummary {
  wardNo: string;
  memberCount: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  totalDuePaise: number;
  totalPaidPaise: number;
  totalPendingPaise: number;
}

export interface DuesRegisterReport {
  year: number;
  month: number;
  monthStart: string;
  nextMonthStart: string;
  wardNo: string | null;
  totalDuePaise: number;
  totalPaidPaise: number;
  totalPendingPaise: number;
  totalOverpaidPaise: number;
  memberCount: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  wardBreakdown: DuesWardSummary[];
  rows: DuesRegisterMemberRow[];
}

export interface DashboardSummaryReport {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  scope: "TREASURY" | "COLLECTOR";
  wardNo: string | null;
  cashbook: CashbookSummary;
  dues: {
    totalDuePaise: number;
    totalPaidPaise: number;
    totalPendingPaise: number;
    memberCount: number;
    paidCount: number;
    partialCount: number;
    unpaidCount: number;
    wardBreakdown: DuesWardSummary[];
  };
  recentStream: CashbookEntryRow[];
  availableWards: string[];
  organization: OrganizationSettingsDto;
}

export interface ReceiptExportAllocation {
  id: number;
  fundCategoryId: number;
  fundCode: string;
  fundNameEn: string;
  fundNameMl: string;
  billingYear: number | null;
  billingMonth: number | null;
  periodLabelEn: string;
  periodLabelMl: string;
  amountDueSnapshotPaise: number | null;
  allocatedPaise: number;
}

export interface ReceiptExportData {
  id: number;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  paidDate: string;
  status: "POSTED" | "VOIDED";
  paymentMethod: PaymentMethod;
  utrReference: string | null;
  remarks: string | null;
  totalAmountPaise: number;
  amountWordsEn: string;
  amountWordsMl: string;
  voidedAt: string | null;
  voidReason: string | null;
  voidedByName: string | null;
  createdAt: string;
  collectorId?: string;
  member: {
    id: number;
    memberCode: string | null;
    nameEn: string;
    nameMl: string | null;
    houseNameEn: string;
    houseNameMl: string | null;
    wardNo: string | null;
    houseNo: string | null;
    address: string | null;
  };
  collector: {
    id: string;
    name: string;
    collectorCode: string | null;
  };
  allocations: ReceiptExportAllocation[];
  remainingVariBalancePaise: number;
  organization: OrganizationSettingsDto;
}

export interface MemberLedgerMonthRow {
  year: number;
  month: number;
  periodLabelEn: string;
  periodLabelMl: string;
  monthStart: string;
  duePaise: number;
  paidPaise: number;
  pendingPaise: number;
  isAdvanceMonth: boolean;
  status: "PAID" | "PARTIAL" | "UNPAID" | "ADVANCE_PAID";
}

export interface MemberLedgerReceiptRow {
  id: number;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  paidDate: string;
  status: "POSTED" | "VOIDED";
  paymentMethod: PaymentMethod;
  utrReference: string | null;
  totalAmountPaise: number;
  remarks: string | null;
  collectorName: string;
  allocations: ReceiptExportAllocation[];
}

export interface MemberLedgerExportData {
  member: {
    id: number;
    memberCode: string | null;
    nameEn: string;
    nameMl: string | null;
    status: MemberStatus;
    joinedDate: string;
    currentMonthlyPaise: number;
    houseNameEn: string;
    houseNameMl: string | null;
    wardNo: string | null;
    houseNo: string | null;
    address: string | null;
  };
  monthlyVariSchedule: MemberLedgerMonthRow[];
  receipts: MemberLedgerReceiptRow[];
  totals: {
    totalPostedReceiptsPaise: number;
    totalVariPaidPaise: number;
    totalOtherFundsPaidPaise: number;
    totalDueToDatePaise: number;
    totalPendingToDatePaise: number;
    totalAdvancePaidPaise: number;
    postedReceiptCount: number;
    voidedReceiptCount: number;
  };
  asOfYearMonth: { year: number; month: number };
  organization: OrganizationSettingsDto;
}

export interface AuditLogItem {
  id: number;
  actorUserId: string | null;
  actorName: string | null;
  actorUsername: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  requestId: string;
  ipHash: string | null;
  createdAt: string;
}

export interface AuditLogListResult {
  items: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

export async function fetchOrganizationSettings(): Promise<OrganizationSettingsDto> {
  const rows = await db
    .select()
    .from(organizationSettings)
    .where(eq(organizationSettings.id, 1))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
      mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
      addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
      addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
      registrationNo: null,
      receiptBookSize: DEFAULT_ORGANIZATION_SETTINGS.receiptBookSize,
      upiVpa: null,
      upiPayeeName: null,
      grievanceOfficerName: DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
      grievanceOfficerContact:
        DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
      privacyPolicyVersion: DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
      presidentSignatureDataUrl: null,
      presidentSignatoryName: null,
      presidentSignatoryTitle: "President",
      presidentSignatureUpdatedAt: null,
    };
  }

  return {
    mahalluNameEn: row.mahalluNameEn,
    mahalluNameMl: row.mahalluNameMl,
    addressEn: row.addressEn,
    addressMl: row.addressMl,
    registrationNo: row.registrationNo ?? null,
    receiptBookSize: row.receiptBookSize,
    upiVpa: row.upiVpa ?? null,
    upiPayeeName: row.upiPayeeName ?? null,
    grievanceOfficerName: row.grievanceOfficerName,
    grievanceOfficerContact: row.grievanceOfficerContact,
    privacyPolicyVersion: row.privacyPolicyVersion,
    presidentSignatureDataUrl: row.presidentSignatureDataUrl ?? null,
    presidentSignatoryName: row.presidentSignatoryName ?? null,
    presidentSignatoryTitle: row.presidentSignatoryTitle ?? "President",
    presidentSignatureUpdatedAt: row.presidentSignatureUpdatedAt
      ? row.presidentSignatureUpdatedAt.toISOString()
      : null,
  };
}

async function resolveFundCategoryId(code?: string): Promise<number | null> {
  if (!code) {
    return null;
  }
  const rows = await db
    .select({ id: fundCategories.id })
    .from(fundCategories)
    .where(eq(fundCategories.code, code))
    .limit(1);
  return rows[0]?.id ?? -1;
}

function createEmptyMethodMap(): Record<PaymentMethod, CashbookMethodBreakdown> {
  const map = {} as Record<PaymentMethod, CashbookMethodBreakdown>;
  for (const method of PAYMENT_METHODS) {
    map[method] = {
      paymentMethod: method,
      openingBalancePaise: 0,
      inflowsPaise: 0,
      outflowsPaise: 0,
      netMovementPaise: 0,
      closingBalancePaise: 0,
      receiptCount: 0,
      expenseCount: 0,
    };
  }
  return map;
}

// ============================================================================
// 1. UNIFIED CASHBOOK SUMMARY ENGINE (Single Source of Truth)
// ============================================================================

export interface ComputeCashbookSummaryInput {
  startDate: string;
  endDate: string;
  paymentMethod?: PaymentMethod;
  fundCategoryCode?: string;
  collectorUserId?: string;
}

export async function computeCashbookSummary(
  input: ComputeCashbookSummaryInput,
): Promise<CashbookSummary> {
  assertIsoDate(input.startDate, "startDate");
  assertIsoDate(input.endDate, "endDate");
  if (input.startDate >= input.endDate) {
    throw new RangeError("startDate must be strictly earlier than endDate.");
  }

  const targetFundId = await resolveFundCategoryId(input.fundCategoryCode);
  const byPaymentMethod = createEmptyMethodMap();

  if (targetFundId === -1) {
    return {
      startDate: input.startDate,
      endDate: input.endDate,
      openingBalancePaise: 0,
      periodInflowsPaise: 0,
      periodOutflowsPaise: 0,
      netMovementPaise: 0,
      closingBalancePaise: 0,
      receiptCount: 0,
      expenseCount: 0,
      unallocatedOutflowsPaise: 0,
      byPaymentMethod,
      byFundCategory: [],
    };
  }

  interface MethodRow extends Record<string, unknown> {
    payment_method: PaymentMethod;
    opening_balance_paise: string | number | bigint;
    inflows_paise: string | number | bigint;
    outflows_paise: string | number | bigint;
    receipt_count: number | string;
    expense_count: number | string;
  }

  interface FundRow extends Record<string, unknown> {
    fund_category_id: number | string;
    code: string;
    name_en: string;
    name_ml: string;
    inflows_paise: string | number | bigint;
    outflows_paise: string | number | bigint;
    receipt_count: number | string;
    expense_count: number | string;
  }

  const methodFilterReceipt = input.paymentMethod
    ? sql`AND r.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;
  const methodFilterExpense = input.paymentMethod
    ? sql`AND e.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;
  const methodListFilter = input.paymentMethod
    ? sql`WHERE payment_method = ${input.paymentMethod}::payment_method`
    : sql``;

  let methodQueryResult: { rows: MethodRow[] };

  if (input.collectorUserId) {
    // Collector scope: strictly own POSTED collections in [startDate, endDate).
    // Never exposes full treasury opening balances or committee expenses.
    if (targetFundId !== null) {
      methodQueryResult = await db.execute<MethodRow>(sql`
        SELECT
          r.payment_method,
          0::bigint AS opening_balance_paise,
          COALESCE(SUM(ra.allocated_paise), 0)::bigint AS inflows_paise,
          0::bigint AS outflows_paise,
          COUNT(DISTINCT r.id)::int AS receipt_count,
          0::int AS expense_count
        FROM receipt_allocations ra
        INNER JOIN receipts r ON r.id = ra.receipt_id
        WHERE r.status = 'POSTED'
          AND r.collected_by = ${input.collectorUserId}
          AND ra.fund_category_id = ${targetFundId}
          AND r.paid_date >= ${input.startDate}::date
          AND r.paid_date < ${input.endDate}::date
          ${methodFilterReceipt}
        GROUP BY r.payment_method
      `);
    } else {
      methodQueryResult = await db.execute<MethodRow>(sql`
        SELECT
          r.payment_method,
          0::bigint AS opening_balance_paise,
          COALESCE(SUM(r.total_amount_paise), 0)::bigint AS inflows_paise,
          0::bigint AS outflows_paise,
          COUNT(r.id)::int AS receipt_count,
          0::int AS expense_count
        FROM receipts r
        WHERE r.status = 'POSTED'
          AND r.collected_by = ${input.collectorUserId}
          AND r.paid_date >= ${input.startDate}::date
          AND r.paid_date < ${input.endDate}::date
          ${methodFilterReceipt}
        GROUP BY r.payment_method
      `);
    }
  } else if (targetFundId !== null) {
    // Fund-scoped treasury cashbook CTE
    methodQueryResult = await db.execute<MethodRow>(sql`
      WITH methods(payment_method) AS (
        VALUES
          ('CASH'::payment_method),
          ('UPI'::payment_method),
          ('BANK_TRANSFER'::payment_method),
          ('CHEQUE'::payment_method)
      ),
      filtered_methods AS (
        SELECT payment_method FROM methods ${methodListFilter}
      ),
      fund_anchors AS (
        SELECT DISTINCT ON (ob.payment_method)
          ob.payment_method,
          ob.as_of_date,
          ob.balance_paise::bigint AS anchor_paise
        FROM opening_balances ob
        WHERE ob.fund_category_id = ${targetFundId}
          AND ob.as_of_date <= ${input.startDate}::date
        ORDER BY ob.payment_method, ob.as_of_date DESC
      ),
      effective_anchors AS (
        SELECT
          fm.payment_method,
          COALESCE(fa.as_of_date, DATE '1900-01-01') AS anchor_date,
          COALESCE(fa.anchor_paise, 0::bigint) AS anchor_paise
        FROM filtered_methods fm
        LEFT JOIN fund_anchors fa ON fa.payment_method = fm.payment_method
      ),
      prior_inflows AS (
        SELECT
          r.payment_method,
          COALESCE(SUM(ra.allocated_paise), 0)::bigint AS total_paise
        FROM receipt_allocations ra
        INNER JOIN receipts r ON r.id = ra.receipt_id
        INNER JOIN effective_anchors ea ON ea.payment_method = r.payment_method
        WHERE r.status = 'POSTED'
          AND ra.fund_category_id = ${targetFundId}
          AND r.paid_date >= ea.anchor_date
          AND r.paid_date < ${input.startDate}::date
        GROUP BY r.payment_method
      ),
      prior_outflows AS (
        SELECT
          e.payment_method,
          COALESCE(SUM(e.amount_paise), 0)::bigint AS total_paise
        FROM expenses e
        INNER JOIN effective_anchors ea ON ea.payment_method = e.payment_method
        WHERE e.status = 'POSTED'
          AND e.fund_category_id = ${targetFundId}
          AND e.expense_date >= ea.anchor_date
          AND e.expense_date < ${input.startDate}::date
        GROUP BY e.payment_method
      ),
      period_inflows AS (
        SELECT
          r.payment_method,
          COALESCE(SUM(ra.allocated_paise), 0)::bigint AS total_paise,
          COUNT(DISTINCT r.id)::int AS receipt_count
        FROM receipt_allocations ra
        INNER JOIN receipts r ON r.id = ra.receipt_id
        WHERE r.status = 'POSTED'
          AND ra.fund_category_id = ${targetFundId}
          AND r.paid_date >= ${input.startDate}::date
          AND r.paid_date < ${input.endDate}::date
          ${methodFilterReceipt}
        GROUP BY r.payment_method
      ),
      period_outflows AS (
        SELECT
          e.payment_method,
          COALESCE(SUM(e.amount_paise), 0)::bigint AS total_paise,
          COUNT(e.id)::int AS expense_count
        FROM expenses e
        WHERE e.status = 'POSTED'
          AND e.fund_category_id = ${targetFundId}
          AND e.expense_date >= ${input.startDate}::date
          AND e.expense_date < ${input.endDate}::date
          ${methodFilterExpense}
        GROUP BY e.payment_method
      )
      SELECT
        ea.payment_method,
        (ea.anchor_paise + COALESCE(pi.total_paise, 0::bigint) - COALESCE(po.total_paise, 0::bigint))::bigint AS opening_balance_paise,
        COALESCE(ci.total_paise, 0::bigint)::bigint AS inflows_paise,
        COALESCE(co.total_paise, 0::bigint)::bigint AS outflows_paise,
        COALESCE(ci.receipt_count, 0)::int AS receipt_count,
        COALESCE(co.expense_count, 0)::int AS expense_count
      FROM effective_anchors ea
      LEFT JOIN prior_inflows pi ON pi.payment_method = ea.payment_method
      LEFT JOIN prior_outflows po ON po.payment_method = ea.payment_method
      LEFT JOIN period_inflows ci ON ci.payment_method = ea.payment_method
      LEFT JOIN period_outflows co ON co.payment_method = ea.payment_method
    `);
  } else {
    // Full treasury cashbook CTE (sargable half-open DATE predicates on partial POSTED indexes)
    methodQueryResult = await db.execute<MethodRow>(sql`
      WITH methods(payment_method) AS (
        VALUES
          ('CASH'::payment_method),
          ('UPI'::payment_method),
          ('BANK_TRANSFER'::payment_method),
          ('CHEQUE'::payment_method)
      ),
      filtered_methods AS (
        SELECT payment_method FROM methods ${methodListFilter}
      ),
      global_anchors AS (
        SELECT DISTINCT ON (ob.payment_method)
          ob.payment_method,
          ob.as_of_date,
          ob.balance_paise::bigint AS anchor_paise
        FROM opening_balances ob
        WHERE ob.fund_category_id IS NULL
          AND ob.as_of_date <= ${input.startDate}::date
        ORDER BY ob.payment_method, ob.as_of_date DESC
      ),
      fund_anchor_dates AS (
        SELECT
          ob.payment_method,
          MAX(ob.as_of_date) AS max_date
        FROM opening_balances ob
        WHERE ob.fund_category_id IS NOT NULL
          AND ob.as_of_date <= ${input.startDate}::date
        GROUP BY ob.payment_method
      ),
      fund_anchors AS (
        SELECT
          ob.payment_method,
          fad.max_date AS as_of_date,
          COALESCE(SUM(ob.balance_paise), 0)::bigint AS anchor_paise
        FROM opening_balances ob
        INNER JOIN fund_anchor_dates fad
          ON fad.payment_method = ob.payment_method
         AND ob.as_of_date = fad.max_date
        WHERE ob.fund_category_id IS NOT NULL
        GROUP BY ob.payment_method, fad.max_date
      ),
      effective_anchors AS (
        SELECT
          fm.payment_method,
          COALESCE(ga.as_of_date, fa.as_of_date, DATE '1900-01-01') AS anchor_date,
          COALESCE(ga.anchor_paise, fa.anchor_paise, 0::bigint) AS anchor_paise
        FROM filtered_methods fm
        LEFT JOIN global_anchors ga ON ga.payment_method = fm.payment_method
        LEFT JOIN fund_anchors fa ON fa.payment_method = fm.payment_method
      ),
      prior_inflows AS (
        SELECT
          r.payment_method,
          COALESCE(SUM(r.total_amount_paise), 0)::bigint AS total_paise
        FROM receipts r
        INNER JOIN effective_anchors ea ON ea.payment_method = r.payment_method
        WHERE r.status = 'POSTED'
          AND r.paid_date >= ea.anchor_date
          AND r.paid_date < ${input.startDate}::date
        GROUP BY r.payment_method
      ),
      prior_outflows AS (
        SELECT
          e.payment_method,
          COALESCE(SUM(e.amount_paise), 0)::bigint AS total_paise
        FROM expenses e
        INNER JOIN effective_anchors ea ON ea.payment_method = e.payment_method
        WHERE e.status = 'POSTED'
          AND e.expense_date >= ea.anchor_date
          AND e.expense_date < ${input.startDate}::date
        GROUP BY e.payment_method
      ),
      period_inflows AS (
        SELECT
          r.payment_method,
          COALESCE(SUM(r.total_amount_paise), 0)::bigint AS total_paise,
          COUNT(r.id)::int AS receipt_count
        FROM receipts r
        WHERE r.status = 'POSTED'
          AND r.paid_date >= ${input.startDate}::date
          AND r.paid_date < ${input.endDate}::date
          ${methodFilterReceipt}
        GROUP BY r.payment_method
      ),
      period_outflows AS (
        SELECT
          e.payment_method,
          COALESCE(SUM(e.amount_paise), 0)::bigint AS total_paise,
          COUNT(e.id)::int AS expense_count
        FROM expenses e
        WHERE e.status = 'POSTED'
          AND e.expense_date >= ${input.startDate}::date
          AND e.expense_date < ${input.endDate}::date
          ${methodFilterExpense}
        GROUP BY e.payment_method
      )
      SELECT
        ea.payment_method,
        (ea.anchor_paise + COALESCE(pi.total_paise, 0::bigint) - COALESCE(po.total_paise, 0::bigint))::bigint AS opening_balance_paise,
        COALESCE(ci.total_paise, 0::bigint)::bigint AS inflows_paise,
        COALESCE(co.total_paise, 0::bigint)::bigint AS outflows_paise,
        COALESCE(ci.receipt_count, 0)::int AS receipt_count,
        COALESCE(co.expense_count, 0)::int AS expense_count
      FROM effective_anchors ea
      LEFT JOIN prior_inflows pi ON pi.payment_method = ea.payment_method
      LEFT JOIN prior_outflows po ON po.payment_method = ea.payment_method
      LEFT JOIN period_inflows ci ON ci.payment_method = ea.payment_method
      LEFT JOIN period_outflows co ON co.payment_method = ea.payment_method
    `);
  }

  // Fund category breakdown across all V1 fund_categories
  const collectorFilterReceipt = input.collectorUserId
    ? sql`AND r.collected_by = ${input.collectorUserId}`
    : sql``;
  const fundWhere =
    targetFundId !== null ? sql`WHERE fc.id = ${targetFundId}` : sql``;

  const fundQueryResult = await db.execute<FundRow>(sql`
    WITH fund_inflows AS (
      SELECT
        ra.fund_category_id,
        COALESCE(SUM(ra.allocated_paise), 0)::bigint AS inflows_paise,
        COUNT(DISTINCT r.id)::int AS receipt_count
      FROM receipt_allocations ra
      INNER JOIN receipts r ON r.id = ra.receipt_id
      WHERE r.status = 'POSTED'
        AND r.paid_date >= ${input.startDate}::date
        AND r.paid_date < ${input.endDate}::date
        ${methodFilterReceipt}
        ${collectorFilterReceipt}
      GROUP BY ra.fund_category_id
    ),
    fund_outflows AS (
      SELECT
        e.fund_category_id,
        COALESCE(SUM(e.amount_paise), 0)::bigint AS outflows_paise,
        COUNT(e.id)::int AS expense_count
      FROM expenses e
      WHERE ${input.collectorUserId ? sql`FALSE` : sql`e.status = 'POSTED'`}
        AND e.expense_date >= ${input.startDate}::date
        AND e.expense_date < ${input.endDate}::date
        ${methodFilterExpense}
      GROUP BY e.fund_category_id
    )
    SELECT
      fc.id AS fund_category_id,
      fc.code,
      fc.name_en,
      fc.name_ml,
      COALESCE(fi.inflows_paise, 0::bigint)::bigint AS inflows_paise,
      COALESCE(fo.outflows_paise, 0::bigint)::bigint AS outflows_paise,
      COALESCE(fi.receipt_count, 0)::int AS receipt_count,
      COALESCE(fo.expense_count, 0)::int AS expense_count
    FROM fund_categories fc
    LEFT JOIN fund_inflows fi ON fi.fund_category_id = fc.id
    LEFT JOIN fund_outflows fo ON fo.fund_category_id = fc.id
    ${fundWhere}
    ORDER BY fc.sort_order ASC, fc.id ASC
  `);

  let totalOpening = 0n;
  let totalInflows = 0n;
  let totalOutflows = 0n;
  let totalReceipts = 0;
  let totalExpenses = 0;

  for (const row of methodQueryResult.rows) {
    const method = row.payment_method;
    const opening = toBigInt(row.opening_balance_paise);
    const inflows = toBigInt(row.inflows_paise);
    const outflows = toBigInt(row.outflows_paise);
    const net = inflows - outflows;
    const closing = opening + net;
    const rCount = Number(row.receipt_count ?? 0);
    const eCount = Number(row.expense_count ?? 0);

    byPaymentMethod[method] = {
      paymentMethod: method,
      openingBalancePaise: toSafePaise(opening),
      inflowsPaise: toSafePaise(inflows),
      outflowsPaise: toSafePaise(outflows),
      netMovementPaise: toSafePaise(net),
      closingBalancePaise: toSafePaise(closing),
      receiptCount: rCount,
      expenseCount: eCount,
    };

    totalOpening += opening;
    totalInflows += inflows;
    totalOutflows += outflows;
    totalReceipts += rCount;
    totalExpenses += eCount;
  }

  let fundOutflowsSum = 0n;
  const byFundCategory: CashbookFundBreakdown[] = fundQueryResult.rows.map(
    (row) => {
      const inflows = toBigInt(row.inflows_paise);
      const outflows = toBigInt(row.outflows_paise);
      fundOutflowsSum += outflows;
      return {
        fundCategoryId: Number(row.fund_category_id),
        code: String(row.code),
        nameEn: String(row.name_en),
        nameMl: String(row.name_ml),
        inflowsPaise: toSafePaise(inflows),
        outflowsPaise: toSafePaise(outflows),
        netPaise: toSafePaise(inflows - outflows),
        receiptCount: Number(row.receipt_count ?? 0),
        expenseCount: Number(row.expense_count ?? 0),
      };
    },
  );

  const netMovement = totalInflows - totalOutflows;
  const closingBalance = totalOpening + netMovement;
  const unallocatedOutflows = totalOutflows - fundOutflowsSum;

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    openingBalancePaise: toSafePaise(totalOpening),
    periodInflowsPaise: toSafePaise(totalInflows),
    periodOutflowsPaise: toSafePaise(totalOutflows),
    netMovementPaise: toSafePaise(netMovement),
    closingBalancePaise: toSafePaise(closingBalance),
    receiptCount: totalReceipts,
    expenseCount: totalExpenses,
    unallocatedOutflowsPaise: toSafePaise(
      unallocatedOutflows > 0n ? unallocatedOutflows : 0n,
    ),
    byPaymentMethod,
    byFundCategory,
  };
}

// ============================================================================
// 2. CHRONOLOGICAL CASHBOOK ENTRIES STREAM
// ============================================================================

export interface FetchCashbookEntriesInput {
  startDate: string;
  endDate: string;
  paymentMethod?: PaymentMethod;
  fundCategoryCode?: string;
  collectorUserId?: string;
  limit?: number;
}

export async function fetchCashbookEntries(
  input: FetchCashbookEntriesInput,
): Promise<CashbookEntryRow[]> {
  assertIsoDate(input.startDate, "startDate");
  assertIsoDate(input.endDate, "endDate");

  const targetFundId = await resolveFundCategoryId(input.fundCategoryCode);
  if (targetFundId === -1) {
    return [];
  }

  const limit = Math.min(Math.max(input.limit ?? 500, 1), 2000);
  const methodFilterReceipt = input.paymentMethod
    ? sql`AND r.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;
  const methodFilterExpense = input.paymentMethod
    ? sql`AND e.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;
  const collectorFilterReceipt = input.collectorUserId
    ? sql`AND r.collected_by = ${input.collectorUserId}`
    : sql``;
  const fundFilterReceipt =
    targetFundId !== null
      ? sql`AND ra.fund_category_id = ${targetFundId}`
      : sql``;
  const fundFilterExpense =
    targetFundId !== null
      ? sql`AND e.fund_category_id = ${targetFundId}`
      : sql``;

  interface EntryRawRow extends Record<string, unknown> {
    entry_type: "RECEIPT" | "EXPENSE";
    id: number | string;
    reference_number: string;
    tx_date: string;
    party_or_title: string;
    party_or_title_ml: string | null;
    category_summary_en: string;
    category_summary_ml: string | null;
    payment_method: PaymentMethod;
    utr_or_ref: string | null;
    inflow_paise: string | number | bigint;
    outflow_paise: string | number | bigint;
    remarks: string | null;
    recorded_by_name: string;
  }

  const result = await db.execute<EntryRawRow>(sql`
    WITH receipt_lines AS (
      SELECT
        'RECEIPT'::text AS entry_type,
        r.id,
        COALESCE('RCPT #' || r.receipt_no::text, 'LEGACY #' || r.id::text) AS reference_number,
        r.paid_date::text AS tx_date,
        m.name_en AS party_or_title,
        m.name_ml AS party_or_title_ml,
        COALESCE(STRING_AGG(DISTINCT fc.name_en, ', ' ORDER BY fc.name_en), 'General') AS category_summary_en,
        STRING_AGG(DISTINCT fc.name_ml, ', ' ORDER BY fc.name_ml) AS category_summary_ml,
        r.payment_method,
        r.utr_reference AS utr_or_ref,
        ${targetFundId !== null ? sql`COALESCE(SUM(ra.allocated_paise), 0)::bigint` : sql`r.total_amount_paise::bigint`} AS inflow_paise,
        0::bigint AS outflow_paise,
        r.remarks,
        u.name AS recorded_by_name,
        r.created_at
      FROM receipts r
      INNER JOIN members m ON m.id = r.member_id
      INNER JOIN users u ON u.id = r.collected_by
      ${targetFundId !== null ? sql`INNER JOIN` : sql`LEFT JOIN`} receipt_allocations ra ON ra.receipt_id = r.id
      ${targetFundId !== null ? sql`INNER JOIN` : sql`LEFT JOIN`} fund_categories fc ON fc.id = ra.fund_category_id
      WHERE r.status = 'POSTED'
        AND r.paid_date >= ${input.startDate}::date
        AND r.paid_date < ${input.endDate}::date
        ${methodFilterReceipt}
        ${collectorFilterReceipt}
        ${fundFilterReceipt}
      GROUP BY r.id, m.name_en, m.name_ml, u.name
    ),
    expense_lines AS (
      SELECT
        'EXPENSE'::text AS entry_type,
        e.id,
        'VCH #' || e.voucher_no::text AS reference_number,
        e.expense_date::text AS tx_date,
        e.title AS party_or_title,
        NULL::text AS party_or_title_ml,
        COALESCE(fc.name_en, e.category) AS category_summary_en,
        fc.name_ml AS category_summary_ml,
        e.payment_method,
        e.reference_no AS utr_or_ref,
        0::bigint AS inflow_paise,
        e.amount_paise::bigint AS outflow_paise,
        e.description AS remarks,
        u.name AS recorded_by_name,
        e.created_at
      FROM expenses e
      INNER JOIN users u ON u.id = e.recorded_by
      LEFT JOIN fund_categories fc ON fc.id = e.fund_category_id
      WHERE ${input.collectorUserId ? sql`FALSE` : sql`e.status = 'POSTED'`}
        AND e.expense_date >= ${input.startDate}::date
        AND e.expense_date < ${input.endDate}::date
        ${methodFilterExpense}
        ${fundFilterExpense}
    ),
    combined AS (
      SELECT * FROM receipt_lines
      UNION ALL
      SELECT * FROM expense_lines
    )
    SELECT
      entry_type,
      id,
      reference_number,
      tx_date,
      party_or_title,
      party_or_title_ml,
      category_summary_en,
      category_summary_ml,
      payment_method,
      utr_or_ref,
      inflow_paise,
      outflow_paise,
      remarks,
      recorded_by_name
    FROM combined
    ORDER BY tx_date DESC, created_at DESC, id DESC
    LIMIT ${limit}
  `);

  return result.rows.map((row) => ({
    entryType: row.entry_type,
    id: Number(row.id),
    referenceNumber: String(row.reference_number),
    date: String(row.tx_date),
    partyOrTitle: String(row.party_or_title),
    partyOrTitleMl: row.party_or_title_ml ? String(row.party_or_title_ml) : null,
    categorySummaryEn: String(row.category_summary_en),
    categorySummaryMl: row.category_summary_ml
      ? String(row.category_summary_ml)
      : null,
    paymentMethod: row.payment_method,
    utrOrRef: row.utr_or_ref ? String(row.utr_or_ref) : null,
    inflowPaise: toSafePaise(toBigInt(row.inflow_paise)),
    outflowPaise: toSafePaise(toBigInt(row.outflow_paise)),
    remarks: row.remarks ? String(row.remarks) : null,
    recordedByName: String(row.recorded_by_name),
  }));
}

// ============================================================================
// 3. YEARLY 12-MONTH CASHBOOK ENGINE (Closing(M) == Opening(M+1) Guaranteed)
// ============================================================================

export interface ComputeYearlyCashbookInput {
  year: number;
  paymentMethod?: PaymentMethod;
  fundCategoryCode?: string;
}

export async function computeYearlyCashbook(
  input: ComputeYearlyCashbookInput,
): Promise<YearlyCashbookReport> {
  if (!Number.isInteger(input.year) || input.year < 2000 || input.year > 2100) {
    throw new RangeError(`Invalid year: ${input.year}`);
  }

  const yearStart = `${String(input.year).padStart(4, "0")}-01-01`;
  const yearEnd = `${String(input.year + 1).padStart(4, "0")}-01-01`;

  const [annualSummary, targetFundId] = await Promise.all([
    computeCashbookSummary({
      startDate: yearStart,
      endDate: yearEnd,
      paymentMethod: input.paymentMethod,
      fundCategoryCode: input.fundCategoryCode,
    }),
    resolveFundCategoryId(input.fundCategoryCode),
  ]);

  interface MonthlyBucketRow extends Record<string, unknown> {
    month_num: number | string;
    inflows_paise: string | number | bigint;
    outflows_paise: string | number | bigint;
    receipt_count: number | string;
    expense_count: number | string;
    cash_inflows_paise: string | number | bigint;
    upi_inflows_paise: string | number | bigint;
    bank_inflows_paise: string | number | bigint;
    cheque_inflows_paise: string | number | bigint;
  }

  const methodFilterReceipt = input.paymentMethod
    ? sql`AND r.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;
  const methodFilterExpense = input.paymentMethod
    ? sql`AND e.payment_method = ${input.paymentMethod}::payment_method`
    : sql``;

  let monthlyRows: MonthlyBucketRow[] = [];

  if (targetFundId !== -1) {
    if (targetFundId !== null) {
      const res = await db.execute<MonthlyBucketRow>(sql`
        WITH months AS (
          SELECT generate_series(1, 12)::int AS month_num
        ),
        m_inflows AS (
          SELECT
            EXTRACT(MONTH FROM r.paid_date)::int AS month_num,
            COALESCE(SUM(ra.allocated_paise), 0)::bigint AS inflows_paise,
            COUNT(DISTINCT r.id)::int AS receipt_count,
            COALESCE(SUM(CASE WHEN r.payment_method = 'CASH' THEN ra.allocated_paise ELSE 0 END), 0)::bigint AS cash_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'UPI' THEN ra.allocated_paise ELSE 0 END), 0)::bigint AS upi_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'BANK_TRANSFER' THEN ra.allocated_paise ELSE 0 END), 0)::bigint AS bank_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'CHEQUE' THEN ra.allocated_paise ELSE 0 END), 0)::bigint AS cheque_inflows_paise
          FROM receipt_allocations ra
          INNER JOIN receipts r ON r.id = ra.receipt_id
          WHERE r.status = 'POSTED'
            AND ra.fund_category_id = ${targetFundId}
            AND r.paid_date >= ${yearStart}::date
            AND r.paid_date < ${yearEnd}::date
            ${methodFilterReceipt}
          GROUP BY EXTRACT(MONTH FROM r.paid_date)::int
        ),
        m_outflows AS (
          SELECT
            EXTRACT(MONTH FROM e.expense_date)::int AS month_num,
            COALESCE(SUM(e.amount_paise), 0)::bigint AS outflows_paise,
            COUNT(e.id)::int AS expense_count
          FROM expenses e
          WHERE e.status = 'POSTED'
            AND e.fund_category_id = ${targetFundId}
            AND e.expense_date >= ${yearStart}::date
            AND e.expense_date < ${yearEnd}::date
            ${methodFilterExpense}
          GROUP BY EXTRACT(MONTH FROM e.expense_date)::int
        )
        SELECT
          m.month_num,
          COALESCE(i.inflows_paise, 0::bigint)::bigint AS inflows_paise,
          COALESCE(o.outflows_paise, 0::bigint)::bigint AS outflows_paise,
          COALESCE(i.receipt_count, 0)::int AS receipt_count,
          COALESCE(o.expense_count, 0)::int AS expense_count,
          COALESCE(i.cash_inflows_paise, 0::bigint)::bigint AS cash_inflows_paise,
          COALESCE(i.upi_inflows_paise, 0::bigint)::bigint AS upi_inflows_paise,
          COALESCE(i.bank_inflows_paise, 0::bigint)::bigint AS bank_inflows_paise,
          COALESCE(i.cheque_inflows_paise, 0::bigint)::bigint AS cheque_inflows_paise
        FROM months m
        LEFT JOIN m_inflows i ON i.month_num = m.month_num
        LEFT JOIN m_outflows o ON o.month_num = m.month_num
        ORDER BY m.month_num ASC
      `);
      monthlyRows = res.rows;
    } else {
      const res = await db.execute<MonthlyBucketRow>(sql`
        WITH months AS (
          SELECT generate_series(1, 12)::int AS month_num
        ),
        m_inflows AS (
          SELECT
            EXTRACT(MONTH FROM r.paid_date)::int AS month_num,
            COALESCE(SUM(r.total_amount_paise), 0)::bigint AS inflows_paise,
            COUNT(r.id)::int AS receipt_count,
            COALESCE(SUM(CASE WHEN r.payment_method = 'CASH' THEN r.total_amount_paise ELSE 0 END), 0)::bigint AS cash_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'UPI' THEN r.total_amount_paise ELSE 0 END), 0)::bigint AS upi_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'BANK_TRANSFER' THEN r.total_amount_paise ELSE 0 END), 0)::bigint AS bank_inflows_paise,
            COALESCE(SUM(CASE WHEN r.payment_method = 'CHEQUE' THEN r.total_amount_paise ELSE 0 END), 0)::bigint AS cheque_inflows_paise
          FROM receipts r
          WHERE r.status = 'POSTED'
            AND r.paid_date >= ${yearStart}::date
            AND r.paid_date < ${yearEnd}::date
            ${methodFilterReceipt}
          GROUP BY EXTRACT(MONTH FROM r.paid_date)::int
        ),
        m_outflows AS (
          SELECT
            EXTRACT(MONTH FROM e.expense_date)::int AS month_num,
            COALESCE(SUM(e.amount_paise), 0)::bigint AS outflows_paise,
            COUNT(e.id)::int AS expense_count
          FROM expenses e
          WHERE e.status = 'POSTED'
            AND e.expense_date >= ${yearStart}::date
            AND e.expense_date < ${yearEnd}::date
            ${methodFilterExpense}
          GROUP BY EXTRACT(MONTH FROM e.expense_date)::int
        )
        SELECT
          m.month_num,
          COALESCE(i.inflows_paise, 0::bigint)::bigint AS inflows_paise,
          COALESCE(o.outflows_paise, 0::bigint)::bigint AS outflows_paise,
          COALESCE(i.receipt_count, 0)::int AS receipt_count,
          COALESCE(o.expense_count, 0)::int AS expense_count,
          COALESCE(i.cash_inflows_paise, 0::bigint)::bigint AS cash_inflows_paise,
          COALESCE(i.upi_inflows_paise, 0::bigint)::bigint AS upi_inflows_paise,
          COALESCE(i.bank_inflows_paise, 0::bigint)::bigint AS bank_inflows_paise,
          COALESCE(i.cheque_inflows_paise, 0::bigint)::bigint AS cheque_inflows_paise
        FROM months m
        LEFT JOIN m_inflows i ON i.month_num = m.month_num
        LEFT JOIN m_outflows o ON o.month_num = m.month_num
        ORDER BY m.month_num ASC
      `);
      monthlyRows = res.rows;
    }
  }

  const bucketByMonth = new Map<number, MonthlyBucketRow>();
  for (const row of monthlyRows) {
    bucketByMonth.set(Number(row.month_num), row);
  }

  let runningOpening = BigInt(annualSummary.openingBalancePaise);
  const months: YearlyCashbookMonthRow[] = [];

  for (let m = 1; m <= 12; m++) {
    const bounds = getMonthHalfOpenBounds(input.year, m);
    const bucket = bucketByMonth.get(m);
    const inflows = toBigInt(bucket?.inflows_paise ?? 0);
    const outflows = toBigInt(bucket?.outflows_paise ?? 0);
    const net = inflows - outflows;
    const closing = runningOpening + net;

    months.push({
      month: m,
      labelEn: MONTH_LABELS_EN[m - 1],
      labelMl: MONTH_LABELS_ML[m - 1],
      startDate: bounds.start,
      endDate: bounds.endExclusive,
      openingBalancePaise: toSafePaise(runningOpening),
      inflowsPaise: toSafePaise(inflows),
      outflowsPaise: toSafePaise(outflows),
      netMovementPaise: toSafePaise(net),
      closingBalancePaise: toSafePaise(closing),
      receiptCount: Number(bucket?.receipt_count ?? 0),
      expenseCount: Number(bucket?.expense_count ?? 0),
      cashInflowsPaise: toSafePaise(toBigInt(bucket?.cash_inflows_paise ?? 0)),
      upiInflowsPaise: toSafePaise(toBigInt(bucket?.upi_inflows_paise ?? 0)),
      bankInflowsPaise: toSafePaise(toBigInt(bucket?.bank_inflows_paise ?? 0)),
      chequeInflowsPaise: toSafePaise(
        toBigInt(bucket?.cheque_inflows_paise ?? 0),
      ),
    });

    runningOpening = closing;
  }

  return {
    year: input.year,
    startDate: yearStart,
    endDate: yearEnd,
    months,
    annualSummary,
  };
}

// ============================================================================
// 4. ACCRUAL-BASIS MONTHLY VARI DUES REGISTER (Per-Member GREATEST(0, due-paid))
// ============================================================================

export interface ComputeDuesRegisterInput {
  year: number;
  month: number;
  wardNo?: string;
}

export async function computeDuesRegister(
  input: ComputeDuesRegisterInput,
): Promise<DuesRegisterReport> {
  const bounds = getMonthHalfOpenBounds(input.year, input.month);
  const normalizedWard = input.wardNo?.trim() || null;

  const variFundId = await resolveFundCategoryId("MONTHLY_VARI");

  interface DuesRawRow extends Record<string, unknown> {
    member_id: number | string;
    member_code: string | null;
    name_en: string;
    name_ml: string | null;
    member_status: MemberStatus;
    joined_date: string;
    household_id: number | string;
    ward_no: string | null;
    house_no: string | null;
    house_name_en: string;
    house_name_ml: string | null;
    due_paise: string | number | bigint;
    paid_paise: string | number | bigint;
    pending_paise: string | number | bigint;
    overpaid_paise: string | number | bigint;
    receipt_count: number | string;
  }

  const wardFilter = normalizedWard
    ? sql`AND h.ward_no = ${normalizedWard}`
    : sql``;

  const effectiveVariFundId = variFundId && variFundId > 0 ? variFundId : -1;

  const result = await db.execute<DuesRawRow>(sql`
    WITH posted_vari AS (
      SELECT
        ra.member_id,
        COALESCE(SUM(ra.allocated_paise), 0)::bigint AS paid_paise,
        MAX(ra.amount_due_snapshot_paise)::bigint AS snapshot_due_paise,
        COUNT(DISTINCT r.id)::int AS receipt_count
      FROM receipt_allocations ra
      INNER JOIN receipts r ON r.id = ra.receipt_id
      WHERE ra.fund_category_id = ${effectiveVariFundId}
        AND ra.billing_year = ${input.year}
        AND ra.billing_month = ${input.month}
        AND r.status = 'POSTED'
      GROUP BY ra.member_id
    ),
    member_dues AS (
      SELECT
        m.id AS member_id,
        m.member_code,
        m.name_en,
        m.name_ml,
        m.status AS member_status,
        m.joined_date::text AS joined_date,
        h.id AS household_id,
        h.ward_no,
        h.house_no,
        h.house_name_en,
        h.house_name_ml,
        COALESCE(
          sched.monthly_amount_paise,
          pv.snapshot_due_paise,
          m.current_monthly_paise
        )::bigint AS due_paise,
        COALESCE(pv.paid_paise, 0::bigint)::bigint AS paid_paise,
        COALESCE(pv.receipt_count, 0)::int AS receipt_count
      FROM members m
      INNER JOIN households h ON h.id = m.household_id
      LEFT JOIN posted_vari pv ON pv.member_id = m.id
      LEFT JOIN LATERAL (
        SELECT mfs.monthly_amount_paise
        FROM member_fee_schedules mfs
        WHERE mfs.member_id = m.id
          AND mfs.effective_from <= ${bounds.start}::date
          AND (mfs.effective_to IS NULL OR mfs.effective_to >= ${bounds.start}::date)
        ORDER BY mfs.effective_from DESC
        LIMIT 1
      ) sched ON TRUE
      WHERE m.joined_date < ${bounds.endExclusive}::date
        AND (m.status = 'ACTIVE' OR COALESCE(pv.paid_paise, 0::bigint) > 0)
        ${wardFilter}
    )
    SELECT
      member_id,
      member_code,
      name_en,
      name_ml,
      member_status,
      joined_date,
      household_id,
      ward_no,
      house_no,
      house_name_en,
      house_name_ml,
      due_paise,
      paid_paise,
      GREATEST(0::bigint, due_paise - paid_paise)::bigint AS pending_paise,
      GREATEST(0::bigint, paid_paise - due_paise)::bigint AS overpaid_paise,
      receipt_count
    FROM member_dues
    ORDER BY COALESCE(ward_no, '') ASC, COALESCE(house_no, '') ASC, name_en ASC, member_id ASC
  `);

  let totalDue = 0n;
  let totalPaid = 0n;
  let totalPending = 0n;
  let totalOverpaid = 0n;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;

  const wardAccumulator = new Map<
    string,
    {
      memberCount: number;
      paidCount: number;
      partialCount: number;
      unpaidCount: number;
      totalDue: bigint;
      totalPaid: bigint;
      totalPending: bigint;
    }
  >();

  const rows: DuesRegisterMemberRow[] = result.rows.map((row) => {
    const due = toBigInt(row.due_paise);
    const paid = toBigInt(row.paid_paise);
    const pending = toBigInt(row.pending_paise);
    const overpaid = toBigInt(row.overpaid_paise);

    let paymentStatus: DuesPaymentStatus;
    if (paid <= 0n) {
      paymentStatus = "UNPAID";
      unpaidCount += 1;
    } else if (pending > 0n) {
      paymentStatus = "PARTIAL";
      partialCount += 1;
    } else if (overpaid > 0n) {
      paymentStatus = "OVERPAID";
      paidCount += 1;
    } else {
      paymentStatus = "PAID";
      paidCount += 1;
    }

    totalDue += due;
    totalPaid += paid;
    totalPending += pending;
    totalOverpaid += overpaid;

    const wardKey = row.ward_no?.trim() || "Unassigned";
    const wardEntry = wardAccumulator.get(wardKey) ?? {
      memberCount: 0,
      paidCount: 0,
      partialCount: 0,
      unpaidCount: 0,
      totalDue: 0n,
      totalPaid: 0n,
      totalPending: 0n,
    };
    wardEntry.memberCount += 1;
    if (paymentStatus === "UNPAID") {
      wardEntry.unpaidCount += 1;
    } else if (paymentStatus === "PARTIAL") {
      wardEntry.partialCount += 1;
    } else {
      wardEntry.paidCount += 1;
    }
    wardEntry.totalDue += due;
    wardEntry.totalPaid += paid;
    wardEntry.totalPending += pending;
    wardAccumulator.set(wardKey, wardEntry);

    return {
      memberId: Number(row.member_id),
      memberCode: row.member_code ? String(row.member_code) : null,
      nameEn: String(row.name_en),
      nameMl: row.name_ml ? String(row.name_ml) : null,
      memberStatus: row.member_status,
      joinedDate: String(row.joined_date),
      householdId: Number(row.household_id),
      wardNo: row.ward_no ? String(row.ward_no) : null,
      houseNo: row.house_no ? String(row.house_no) : null,
      houseNameEn: String(row.house_name_en),
      houseNameMl: row.house_name_ml ? String(row.house_name_ml) : null,
      duePaise: toSafePaise(due),
      paidPaise: toSafePaise(paid),
      pendingPaise: toSafePaise(pending),
      overpaidPaise: toSafePaise(overpaid),
      receiptCount: Number(row.receipt_count ?? 0),
      paymentStatus,
    };
  });

  const wardBreakdown: DuesWardSummary[] = Array.from(wardAccumulator.entries())
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .map(([wardNo, w]) => ({
      wardNo,
      memberCount: w.memberCount,
      paidCount: w.paidCount,
      partialCount: w.partialCount,
      unpaidCount: w.unpaidCount,
      totalDuePaise: toSafePaise(w.totalDue),
      totalPaidPaise: toSafePaise(w.totalPaid),
      totalPendingPaise: toSafePaise(w.totalPending),
    }));

  return {
    year: input.year,
    month: input.month,
    monthStart: bounds.start,
    nextMonthStart: bounds.endExclusive,
    wardNo: normalizedWard,
    totalDuePaise: toSafePaise(totalDue),
    totalPaidPaise: toSafePaise(totalPaid),
    totalPendingPaise: toSafePaise(totalPending),
    totalOverpaidPaise: toSafePaise(totalOverpaid),
    memberCount: rows.length,
    paidCount,
    partialCount,
    unpaidCount,
    wardBreakdown,
    rows,
  };
}

// ============================================================================
// 5. DASHBOARD SUMMARY (Powered by the Exact Same Cashbook + Dues Functions)
// ============================================================================

export interface ComputeDashboardSummaryInput {
  year: number;
  month: number;
  actor: Pick<AuthenticatedActor, "userId" | "role">;
  wardNo?: string;
}

export async function computeDashboardSummary(
  input: ComputeDashboardSummaryInput,
): Promise<DashboardSummaryReport> {
  const bounds = getMonthHalfOpenBounds(input.year, input.month);
  const isCollector = input.actor.role === "COLLECTOR";
  const normalizedWard = input.wardNo?.trim() || null;

  const [cashbook, dues, recentStream, wardRows, organization] =
    await Promise.all([
      computeCashbookSummary({
        startDate: bounds.start,
        endDate: bounds.endExclusive,
        collectorUserId: isCollector ? input.actor.userId : undefined,
      }),
      computeDuesRegister({
        year: input.year,
        month: input.month,
        wardNo: normalizedWard ?? undefined,
      }),
      fetchCashbookEntries({
        startDate: bounds.start,
        endDate: bounds.endExclusive,
        collectorUserId: isCollector ? input.actor.userId : undefined,
        limit: 15,
      }),
      db
        .selectDistinct({ wardNo: households.wardNo })
        .from(households)
        .where(eq(households.isArchived, false)),
      fetchOrganizationSettings(),
    ]);

  const availableWards = wardRows
    .map((r) => r.wardNo?.trim())
    .filter((w): w is string => Boolean(w && w.length > 0))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

  return {
    year: input.year,
    month: input.month,
    startDate: bounds.start,
    endDate: bounds.endExclusive,
    scope: isCollector ? "COLLECTOR" : "TREASURY",
    wardNo: normalizedWard,
    cashbook,
    dues: {
      totalDuePaise: dues.totalDuePaise,
      totalPaidPaise: dues.totalPaidPaise,
      totalPendingPaise: dues.totalPendingPaise,
      memberCount: dues.memberCount,
      paidCount: dues.paidCount,
      partialCount: dues.partialCount,
      unpaidCount: dues.unpaidCount,
      wardBreakdown: dues.wardBreakdown,
    },
    recentStream,
    availableWards,
    organization,
  };
}

// ============================================================================
// 6. MEMBER LEDGER & OFFICIAL RECEIPT EXPORT FETCHERS
// ============================================================================

function ymToIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function indexToYm(index: number): { year: number; month: number } {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return { year, month };
}

function parseDateYearMonth(dateStr: string): { year: number; month: number } {
  const [y, m] = dateStr.split("-");
  return { year: Number(y), month: Number(m) };
}

function resolveScheduledDueForMonth(
  monthStart: string,
  schedules: ReadonlyArray<{
    monthlyAmountPaise: bigint;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>,
  fallbackPaise: bigint,
): bigint {
  let matched: bigint | null = null;
  for (const sched of schedules) {
    if (
      sched.effectiveFrom <= monthStart &&
      (sched.effectiveTo === null || sched.effectiveTo >= monthStart)
    ) {
      matched = sched.monthlyAmountPaise;
    }
  }
  return matched ?? fallbackPaise;
}

export async function fetchMemberLedgerForExport(
  memberId: number,
  asOfNow: Date = new Date(),
): Promise<MemberLedgerExportData | null> {
  const memberRows = await db
    .select({
      id: members.id,
      memberCode: members.memberCode,
      nameEn: members.nameEn,
      nameMl: members.nameMl,
      status: members.status,
      joinedDate: members.joinedDate,
      archivedAt: members.archivedAt,
      currentMonthlyPaise: members.currentMonthlyPaise,
      houseNameEn: households.houseNameEn,
      houseNameMl: households.houseNameMl,
      wardNo: households.wardNo,
      houseNo: households.houseNo,
      address: households.address,
    })
    .from(members)
    .innerJoin(households, eq(households.id, members.householdId))
    .where(eq(members.id, memberId))
    .limit(1);

  const member = memberRows[0];
  if (!member) {
    return null;
  }

  const [schedules, rawReceipts, rawAllocations, organization] =
    await Promise.all([
      db
        .select({
          monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
          effectiveFrom: memberFeeSchedules.effectiveFrom,
          effectiveTo: memberFeeSchedules.effectiveTo,
        })
        .from(memberFeeSchedules)
        .where(eq(memberFeeSchedules.memberId, memberId))
        .orderBy(asc(memberFeeSchedules.effectiveFrom)),
      db
        .select({
          id: receipts.id,
          receiptNo: receipts.receiptNo,
          bookNo: receipts.bookNo,
          pageNo: receipts.pageNo,
          paidDate: receipts.paidDate,
          status: receipts.status,
          paymentMethod: receipts.paymentMethod,
          utrReference: receipts.utrReference,
          totalAmountPaise: receipts.totalAmountPaise,
          remarks: receipts.remarks,
          collectorName: users.name,
        })
        .from(receipts)
        .innerJoin(users, eq(users.id, receipts.collectedBy))
        .where(eq(receipts.memberId, memberId))
        .orderBy(desc(receipts.paidDate), desc(receipts.id)),
      db
        .select({
          id: receiptAllocations.id,
          receiptId: receiptAllocations.receiptId,
          fundCategoryId: receiptAllocations.fundCategoryId,
          fundCode: fundCategories.code,
          fundNameEn: fundCategories.nameEn,
          fundNameMl: fundCategories.nameMl,
          billingYear: receiptAllocations.billingYear,
          billingMonth: receiptAllocations.billingMonth,
          amountDueSnapshotPaise: receiptAllocations.amountDueSnapshotPaise,
          allocatedPaise: receiptAllocations.allocatedPaise,
        })
        .from(receiptAllocations)
        .innerJoin(
          fundCategories,
          eq(fundCategories.id, receiptAllocations.fundCategoryId),
        )
        .where(eq(receiptAllocations.memberId, memberId))
        .orderBy(
          asc(fundCategories.sortOrder),
          asc(receiptAllocations.billingYear),
          asc(receiptAllocations.billingMonth),
          asc(receiptAllocations.id),
        ),
      fetchOrganizationSettings(),
    ]);

  const allocsByReceipt = new Map<number, ReceiptExportAllocation[]>();
  const receiptStatusById = new Map<number, "POSTED" | "VOIDED">();
  for (const r of rawReceipts) {
    receiptStatusById.set(r.id, r.status);
  }

  const postedVariByMonthIdx = new Map<number, bigint>();
  const snapshotDueByMonthIdx = new Map<number, bigint>();

  let totalVariPaid = 0n;
  let totalOtherFundsPaid = 0n;
  let earliestAllocIdx: number | null = null;
  let latestAllocIdx: number | null = null;

  for (const a of rawAllocations) {
    const period = formatBillingPeriod(a.billingYear, a.billingMonth);
    const dto: ReceiptExportAllocation = {
      id: a.id,
      fundCategoryId: a.fundCategoryId,
      fundCode: a.fundCode,
      fundNameEn: a.fundNameEn,
      fundNameMl: a.fundNameMl,
      billingYear: a.billingYear,
      billingMonth: a.billingMonth,
      periodLabelEn: period.en,
      periodLabelMl: period.ml,
      amountDueSnapshotPaise:
        a.amountDueSnapshotPaise !== null
          ? toSafePaise(a.amountDueSnapshotPaise)
          : null,
      allocatedPaise: toSafePaise(a.allocatedPaise),
    };
    const list = allocsByReceipt.get(a.receiptId) ?? [];
    list.push(dto);
    allocsByReceipt.set(a.receiptId, list);

    if (receiptStatusById.get(a.receiptId) === "POSTED") {
      if (
        a.fundCode === "MONTHLY_VARI" &&
        a.billingYear !== null &&
        a.billingMonth !== null
      ) {
        totalVariPaid += a.allocatedPaise;
        const idx = ymToIndex(a.billingYear, a.billingMonth);
        postedVariByMonthIdx.set(
          idx,
          (postedVariByMonthIdx.get(idx) ?? 0n) + a.allocatedPaise,
        );
        if (a.amountDueSnapshotPaise !== null) {
          snapshotDueByMonthIdx.set(idx, a.amountDueSnapshotPaise);
        }
        if (earliestAllocIdx === null || idx < earliestAllocIdx) {
          earliestAllocIdx = idx;
        }
        if (latestAllocIdx === null || idx > latestAllocIdx) {
          latestAllocIdx = idx;
        }
      } else {
        totalOtherFundsPaid += a.allocatedPaise;
      }
    }
  }

  let totalPostedReceipts = 0n;
  let postedReceiptCount = 0;
  let voidedReceiptCount = 0;

  const receiptList: MemberLedgerReceiptRow[] = rawReceipts.map((r) => {
    if (r.status === "POSTED") {
      totalPostedReceipts += r.totalAmountPaise;
      postedReceiptCount += 1;
    } else {
      voidedReceiptCount += 1;
    }
    return {
      id: r.id,
      receiptNo: r.receiptNo,
      bookNo: r.bookNo,
      pageNo: r.pageNo,
      paidDate: r.paidDate,
      status: r.status,
      paymentMethod: r.paymentMethod,
      utrReference: r.utrReference,
      totalAmountPaise: toSafePaise(r.totalAmountPaise),
      remarks: r.remarks,
      collectorName: r.collectorName,
      allocations: allocsByReceipt.get(r.id) ?? [],
    };
  });

  const currentIstYm = getCurrentIstYearMonth(asOfNow);
  const currentIdx = ymToIndex(currentIstYm.year, currentIstYm.month);
  const archivedCutoffIdx =
    member.status !== "ACTIVE" && member.archivedAt
      ? (() => {
          const ym = getCurrentIstYearMonth(new Date(member.archivedAt));
          return Math.min(currentIdx, ymToIndex(ym.year, ym.month));
        })()
      : currentIdx;

  const joinedYm = parseDateYearMonth(member.joinedDate);
  const joinedIdx = ymToIndex(joinedYm.year, joinedYm.month);

  const startIdx =
    earliestAllocIdx !== null ? Math.min(joinedIdx, earliestAllocIdx) : joinedIdx;
  const endIdx =
    latestAllocIdx !== null
      ? Math.max(archivedCutoffIdx, latestAllocIdx)
      : Math.max(archivedCutoffIdx, joinedIdx);

  const monthlyVariSchedule: MemberLedgerMonthRow[] = [];
  let totalDueToDate = 0n;
  let totalPendingToDate = 0n;
  let totalAdvancePaid = 0n;

  for (let idx = startIdx; idx <= endIdx; idx++) {
    const { year, month } = indexToYm(idx);
    const bounds = getMonthHalfOpenBounds(year, month);
    const paid = postedVariByMonthIdx.get(idx) ?? 0n;
    const isAdvanceMonth = idx > currentIdx;
    const isPostArchiveMonth = idx > archivedCutoffIdx;

    // Only include months up to accrual cutoff OR later months that actually have payments
    if ((isAdvanceMonth || isPostArchiveMonth) && paid === 0n) {
      continue;
    }

    const fallbackDue =
      snapshotDueByMonthIdx.get(idx) ?? member.currentMonthlyPaise;
    const due = resolveScheduledDueForMonth(
      bounds.start,
      schedules,
      fallbackDue,
    );
    const rawPending = due > paid ? due - paid : 0n;
    const pending = isAdvanceMonth || isPostArchiveMonth ? 0n : rawPending;

    if (isAdvanceMonth) {
      totalAdvancePaid += paid;
    } else if (!isPostArchiveMonth || paid > 0n) {
      totalDueToDate += due;
      totalPendingToDate += pending;
    }

    let status: MemberLedgerMonthRow["status"];
    if (isAdvanceMonth) {
      status = "ADVANCE_PAID";
    } else if (paid <= 0n) {
      status = "UNPAID";
    } else if (pending > 0n) {
      status = "PARTIAL";
    } else {
      status = "PAID";
    }

    const period = formatBillingPeriod(year, month);
    monthlyVariSchedule.push({
      year,
      month,
      periodLabelEn: period.en,
      periodLabelMl: period.ml,
      monthStart: bounds.start,
      duePaise: toSafePaise(due),
      paidPaise: toSafePaise(paid),
      pendingPaise: toSafePaise(pending),
      isAdvanceMonth,
      status,
    });
  }

  return {
    member: {
      id: member.id,
      memberCode: member.memberCode,
      nameEn: member.nameEn,
      nameMl: member.nameMl,
      status: member.status,
      joinedDate: member.joinedDate,
      currentMonthlyPaise: toSafePaise(member.currentMonthlyPaise),
      houseNameEn: member.houseNameEn,
      houseNameMl: member.houseNameMl,
      wardNo: member.wardNo,
      houseNo: member.houseNo,
      address: member.address,
    },
    monthlyVariSchedule,
    receipts: receiptList,
    totals: {
      totalPostedReceiptsPaise: toSafePaise(totalPostedReceipts),
      totalVariPaidPaise: toSafePaise(totalVariPaid),
      totalOtherFundsPaidPaise: toSafePaise(totalOtherFundsPaid),
      totalDueToDatePaise: toSafePaise(totalDueToDate),
      totalPendingToDatePaise: toSafePaise(totalPendingToDate),
      totalAdvancePaidPaise: toSafePaise(totalAdvancePaid),
      postedReceiptCount,
      voidedReceiptCount,
    },
    asOfYearMonth: currentIstYm,
    organization,
  };
}

export async function fetchReceiptForExport(
  receiptId: number,
  asOfNow: Date = new Date(),
): Promise<ReceiptExportData | null> {
  const headerRows = await db
    .select({
      id: receipts.id,
      receiptNo: receipts.receiptNo,
      bookNo: receipts.bookNo,
      pageNo: receipts.pageNo,
      paidDate: receipts.paidDate,
      status: receipts.status,
      paymentMethod: receipts.paymentMethod,
      utrReference: receipts.utrReference,
      remarks: receipts.remarks,
      totalAmountPaise: receipts.totalAmountPaise,
      voidedAt: receipts.voidedAt,
      voidReason: receipts.voidReason,
      voidedBy: receipts.voidedBy,
      createdAt: receipts.createdAt,
      memberId: members.id,
      memberCode: members.memberCode,
      memberNameEn: members.nameEn,
      memberNameMl: members.nameMl,
      houseNameEn: households.houseNameEn,
      houseNameMl: households.houseNameMl,
      wardNo: households.wardNo,
      houseNo: households.houseNo,
      address: households.address,
      collectorId: users.id,
      collectorName: users.name,
      collectorCode: users.collectorCode,
    })
    .from(receipts)
    .innerJoin(members, eq(members.id, receipts.memberId))
    .innerJoin(households, eq(households.id, members.householdId))
    .innerJoin(users, eq(users.id, receipts.collectedBy))
    .where(eq(receipts.id, receiptId))
    .limit(1);

  const row = headerRows[0];
  if (!row) {
    return null;
  }

  const [allocRows, voidedByRows, memberLedger, organization] =
    await Promise.all([
      db
        .select({
          id: receiptAllocations.id,
          fundCategoryId: receiptAllocations.fundCategoryId,
          fundCode: fundCategories.code,
          fundNameEn: fundCategories.nameEn,
          fundNameMl: fundCategories.nameMl,
          billingYear: receiptAllocations.billingYear,
          billingMonth: receiptAllocations.billingMonth,
          amountDueSnapshotPaise: receiptAllocations.amountDueSnapshotPaise,
          allocatedPaise: receiptAllocations.allocatedPaise,
        })
        .from(receiptAllocations)
        .innerJoin(
          fundCategories,
          eq(fundCategories.id, receiptAllocations.fundCategoryId),
        )
        .where(eq(receiptAllocations.receiptId, receiptId))
        .orderBy(
          asc(fundCategories.sortOrder),
          asc(receiptAllocations.billingYear),
          asc(receiptAllocations.billingMonth),
          asc(receiptAllocations.id),
        ),
      row.voidedBy
        ? db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, row.voidedBy))
            .limit(1)
        : Promise.resolve([]),
      fetchMemberLedgerForExport(row.memberId, asOfNow),
      fetchOrganizationSettings(),
    ]);

  const allocations: ReceiptExportAllocation[] = allocRows.map((a) => {
    const period = formatBillingPeriod(a.billingYear, a.billingMonth);
    return {
      id: a.id,
      fundCategoryId: a.fundCategoryId,
      fundCode: a.fundCode,
      fundNameEn: a.fundNameEn,
      fundNameMl: a.fundNameMl,
      billingYear: a.billingYear,
      billingMonth: a.billingMonth,
      periodLabelEn: period.en,
      periodLabelMl: period.ml,
      amountDueSnapshotPaise:
        a.amountDueSnapshotPaise !== null
          ? toSafePaise(a.amountDueSnapshotPaise)
          : null,
      allocatedPaise: toSafePaise(a.allocatedPaise),
    };
  });

  const totalPaise = toSafePaise(row.totalAmountPaise);

  return {
    id: row.id,
    receiptNo: row.receiptNo,
    bookNo: row.bookNo,
    pageNo: row.pageNo,
    paidDate: row.paidDate,
    status: row.status,
    paymentMethod: row.paymentMethod,
    utrReference: row.utrReference,
    remarks: row.remarks,
    totalAmountPaise: totalPaise,
    amountWordsEn: paiseToEnglishWords(row.totalAmountPaise),
    amountWordsMl: paiseToMalayalamWords(row.totalAmountPaise),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidReason: row.voidReason,
    voidedByName: voidedByRows[0]?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    collectorId: row.collectorId,
    member: {
      id: row.memberId,
      memberCode: row.memberCode,
      nameEn: row.memberNameEn,
      nameMl: row.memberNameMl,
      houseNameEn: row.houseNameEn,
      houseNameMl: row.houseNameMl,
      wardNo: row.wardNo,
      houseNo: row.houseNo,
      address: row.address,
    },
    collector: {
      id: row.collectorId,
      name: row.collectorName,
      collectorCode: row.collectorCode,
    },
    allocations,
    remainingVariBalancePaise:
      memberLedger?.totals.totalPendingToDatePaise ?? 0,
    organization,
  };
}

// ============================================================================
// 7. AUDIT LOGS QUERY ENGINE (IST Half-Open Date Bounds + Bounded Pagination)
// ============================================================================

export interface FetchAuditLogsInput {
  entityType?: string;
  action?: string;
  actorUserId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  pageSize?: number;
}

export async function fetchAuditLogs(
  input: FetchAuditLogsInput = {},
): Promise<AuditLogListResult> {
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;

  const conditions = [];

  if (input.entityType?.trim()) {
    conditions.push(eq(auditLogs.entityType, input.entityType.trim()));
  }
  if (input.action?.trim()) {
    conditions.push(eq(auditLogs.action, input.action.trim()));
  }
  if (input.actorUserId?.trim()) {
    conditions.push(eq(auditLogs.actorUserId, input.actorUserId.trim()));
  }
  if (input.fromDate?.trim()) {
    assertIsoDate(input.fromDate.trim(), "fromDate");
    const fromIst = new Date(`${input.fromDate.trim()}T00:00:00+05:30`);
    conditions.push(gte(auditLogs.createdAt, fromIst));
  }
  if (input.toDate?.trim()) {
    assertIsoDate(input.toDate.trim(), "toDate");
    // Half-open exclusive upper bound: next calendar day 00:00:00 IST
    const toDateObj = new Date(`${input.toDate.trim()}T00:00:00+05:30`);
    const nextDayIst = new Date(toDateObj.getTime() + 24 * 60 * 60 * 1000);
    conditions.push(lt(auditLogs.createdAt, nextDayIst));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRows, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(whereClause),
    db
      .select({
        id: auditLogs.id,
        actorUserId: auditLogs.actorUserId,
        actorName: users.name,
        actorUsername: users.username,
        actorRole: auditLogs.actorRole,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        requestId: auditLogs.requestId,
        ipHash: auditLogs.ipHash,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const items: AuditLogItem[] = rows.map((row) => ({
    id: row.id,
    actorUserId: row.actorUserId,
    actorName: row.actorName ?? null,
    actorUsername: row.actorUsername ?? null,
    actorRole: row.actorRole,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    beforeState:
      row.beforeState && typeof row.beforeState === "object"
        ? (row.beforeState as Record<string, unknown>)
        : null,
    afterState:
      row.afterState && typeof row.afterState === "object"
        ? (row.afterState as Record<string, unknown>)
        : null,
    requestId: row.requestId,
    ipHash: row.ipHash,
    createdAt: row.createdAt.toISOString(),
  }));

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}
