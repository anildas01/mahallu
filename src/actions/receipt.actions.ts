"use server";

import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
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
  users,
} from "@/db/schema";
import {
  formatInrFromPaise,
  getCurrentIstDateString,
  getCurrentIstYearMonth,
} from "@/lib/dates";
import {
  buildSafeWhatsAppReceiptUrl,
  deriveDeterministicBatchItemUuid,
  formatBillingPeriodLabel,
  getReceiptDetailSchema,
  listPendingForCollectionSchema,
  listReceiptsSchema,
  recordBatchReceiptsSchema,
  recordReceiptSchema,
  voidReceiptSchema,
  type BatchReceiptResultDto,
  type CollectionOrgSettingsDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type LedgerStatusType,
  type ParsedRecordReceiptInput,
  type PendingCollectionMemberDto,
  type PendingMonthDto,
  type ReceiptAllocationDto,
  type ReceiptDetailDto,
  type ReceiptSummaryDto,
} from "@/lib/ledger-validation";
import { ALL_ROLES, type Role } from "@/lib/rbac";
import {
  err,
  formatZodFieldErrors,
  ok,
  type ActionError,
  type ActionResult,
} from "@/lib/result";
import {
  getRequestClientIp,
  hashIp,
  insertAuditLog,
  requireSession,
  type AuthenticatedActor,
} from "@/lib/session";

const RECEIPT_CREATE_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "COLLECTOR",
];

const RECEIPT_BATCH_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "TREASURER",
  "COLLECTOR",
];

const RECEIPT_VOID_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "TREASURER"];

type DbOrTx = Pick<
  typeof db,
  "select" | "insert" | "update"
>;

class TransactionAbortError extends Error {
  readonly actionError: ActionError;

  constructor(actionError: ActionError) {
    super(actionError.message);
    this.name = "TransactionAbortError";
    this.actionError = actionError;
  }
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request lifecycle (e.g., Vitest).
  }
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toBigIntValue(value: string | number | bigint | null | undefined): bigint {
  if (value === null || value === undefined) {
    return 0n;
  }
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "number") {
    return BigInt(Math.trunc(value));
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return 0n;
  }
  return BigInt(trimmed);
}

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  if (cause && typeof cause.code === "string") {
    return cause.code;
  }
  return null;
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

function maskPhoneForDisplay(phoneE164: string | null): string | null {
  if (!phoneE164) {
    return null;
  }
  const trimmed = phoneE164.trim();
  if (trimmed.length < 10) {
    return null;
  }
  const country = trimmed.startsWith("+91") ? "+91 " : "";
  const digits = trimmed.startsWith("+91") ? trimmed.slice(3) : trimmed;
  if (digits.length < 10) {
    return null;
  }
  return `${country}${digits.slice(0, 5)} •••${digits.slice(-2)}`;
}

interface FeeScheduleRow {
  memberId: number;
  monthlyAmountPaise: bigint;
  effectiveFrom: string;
  effectiveTo: string | null;
}

function monthStartDateString(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
}

function parseYearMonthFromDate(dateStr: string): { year: number; month: number } {
  const parts = dateStr.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return getCurrentIstYearMonth();
  }
  return { year, month };
}

function compareYearMonth(
  a: { year: number; month: number },
  b: { year: number; month: number },
): number {
  if (a.year !== b.year) {
    return a.year - b.year;
  }
  return a.month - b.month;
}

function incrementYearMonth(ym: { year: number; month: number }): {
  year: number;
  month: number;
} {
  if (ym.month === 12) {
    return { year: ym.year + 1, month: 1 };
  }
  return { year: ym.year, month: ym.month + 1 };
}

/**
 * Resolves a member's effective Monthly Vari due in paise for `(year, month)`
 * from effective-dated `member_fee_schedules` (never mutates historical months).
 */
function resolveMonthlyDuePaise(
  schedules: readonly FeeScheduleRow[],
  fallbackMonthlyPaise: bigint,
  year: number,
  month: number,
): bigint {
  const targetMonthStart = monthStartDateString(year, month);

  // Schedules should be checked latest effectiveFrom first.
  const sortedDesc = [...schedules].sort((a, b) =>
    b.effectiveFrom.localeCompare(a.effectiveFrom),
  );

  for (const sched of sortedDesc) {
    if (
      sched.effectiveFrom <= targetMonthStart &&
      (sched.effectiveTo === null || sched.effectiveTo >= targetMonthStart)
    ) {
      return sched.monthlyAmountPaise;
    }
  }

  // Fallback if period predates earliest recorded schedule
  if (sortedDesc.length > 0) {
    return sortedDesc[sortedDesc.length - 1].monthlyAmountPaise;
  }

  return fallbackMonthlyPaise;
}

async function getOrganizationSnapshot(
  executor: DbOrTx,
): Promise<{
  mahalluNameEn: string;
  mahalluNameMl: string;
  addressEn: string;
  addressMl: string;
  registrationNo: string | null;
  receiptBookSize: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
}> {
  const rows = await executor
    .select({
      mahalluNameEn: organizationSettings.mahalluNameEn,
      mahalluNameMl: organizationSettings.mahalluNameMl,
      addressEn: organizationSettings.addressEn,
      addressMl: organizationSettings.addressMl,
      registrationNo: organizationSettings.registrationNo,
      receiptBookSize: organizationSettings.receiptBookSize,
      upiVpa: organizationSettings.upiVpa,
      upiPayeeName: organizationSettings.upiPayeeName,
    })
    .from(organizationSettings)
    .where(eq(organizationSettings.id, 1))
    .limit(1);

  return (
    rows[0] ?? {
      mahalluNameEn: "Mahallu Jama-ath",
      mahalluNameMl: "മഹല്ല് ജമാഅത്ത്",
      addressEn: "Kerala",
      addressMl: "കേരളം",
      registrationNo: null,
      receiptBookSize: 50,
      upiVpa: null,
      upiPayeeName: null,
    }
  );
}

async function loadReceiptSummaryById(
  executor: DbOrTx,
  receiptId: number,
): Promise<ReceiptSummaryDto | null> {
  const headerRows = await executor
    .select({
      id: receipts.id,
      receiptNo: receipts.receiptNo,
      bookNo: receipts.bookNo,
      pageNo: receipts.pageNo,
      idempotencyKey: receipts.idempotencyKey,
      memberId: receipts.memberId,
      totalAmountPaise: receipts.totalAmountPaise,
      paymentMethod: receipts.paymentMethod,
      utrReference: receipts.utrReference,
      paidDate: receipts.paidDate,
      status: receipts.status,
      remarks: receipts.remarks,
      collectedBy: receipts.collectedBy,
      voidedAt: receipts.voidedAt,
      voidedBy: receipts.voidedBy,
      voidReason: receipts.voidReason,
      createdAt: receipts.createdAt,
      memberNameEn: members.nameEn,
      memberNameMl: members.nameMl,
      memberCode: members.memberCode,
      memberPhoneE164: members.phoneE164,
      houseNameEn: households.houseNameEn,
      wardNo: households.wardNo,
      houseNo: households.houseNo,
      collectorName: users.name,
      collectorCode: users.collectorCode,
    })
    .from(receipts)
    .innerJoin(members, eq(receipts.memberId, members.id))
    .innerJoin(households, eq(members.householdId, households.id))
    .innerJoin(users, eq(receipts.collectedBy, users.id))
    .where(eq(receipts.id, receiptId))
    .limit(1);

  const header = headerRows[0];
  if (!header) {
    return null;
  }

  const [allocRows, consentRows, org] = await Promise.all([
    executor
      .select({
        id: receiptAllocations.id,
        fundCategoryId: receiptAllocations.fundCategoryId,
        fundCategoryCode: fundCategories.code,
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
        eq(receiptAllocations.fundCategoryId, fundCategories.id),
      )
      .where(eq(receiptAllocations.receiptId, header.id))
      .orderBy(
        asc(fundCategories.sortOrder),
        asc(receiptAllocations.billingYear),
        asc(receiptAllocations.billingMonth),
        asc(receiptAllocations.id),
      ),
    executor
      .select({ id: memberConsents.id })
      .from(memberConsents)
      .where(
        and(
          eq(memberConsents.memberId, header.memberId),
          eq(memberConsents.purpose, "WHATSAPP_RECEIPTS"),
          isNull(memberConsents.withdrawnAt),
        ),
      )
      .limit(1),
    getOrganizationSnapshot(executor),
  ]);

  const hasWhatsAppConsent = consentRows.length > 0;
  const totalAmountPaise = Number(header.totalAmountPaise);
  const whatsAppUrl = buildSafeWhatsAppReceiptUrl({
    phoneE164: header.memberPhoneE164,
    hasWhatsAppConsent,
    receiptNo: header.receiptNo,
    bookNo: header.bookNo,
    pageNo: header.pageNo,
    memberName: header.memberNameEn,
    totalPaise: totalAmountPaise,
    paidDate: header.paidDate,
    paymentMethod: header.paymentMethod,
    mahalluName: org.mahalluNameEn,
  });

  return {
    id: header.id,
    receiptNo: header.receiptNo,
    bookNo: header.bookNo,
    pageNo: header.pageNo,
    idempotencyKey: header.idempotencyKey,
    memberId: header.memberId,
    memberNameEn: header.memberNameEn,
    memberNameMl: header.memberNameMl,
    memberCode: header.memberCode,
    houseNameEn: header.houseNameEn,
    wardNo: header.wardNo,
    houseNo: header.houseNo,
    totalAmountPaise,
    paymentMethod: header.paymentMethod as LedgerPaymentMethod,
    utrReference: header.utrReference,
    paidDate: header.paidDate,
    status: header.status as LedgerStatusType,
    remarks: header.remarks,
    collectedBy: header.collectedBy,
    collectorName: header.collectorName,
    collectorCode: header.collectorCode,
    voidedAt: header.voidedAt ? toIsoString(header.voidedAt) : null,
    voidedBy: header.voidedBy,
    voidReason: header.voidReason,
    createdAt: toIsoString(header.createdAt),
    allocations: allocRows.map((a) => ({
      id: a.id,
      fundCategoryId: a.fundCategoryId,
      fundCategoryCode: a.fundCategoryCode,
      fundNameEn: a.fundNameEn,
      fundNameMl: a.fundNameMl,
      billingYear: a.billingYear,
      billingMonth: a.billingMonth,
      amountDueSnapshotPaise:
        a.amountDueSnapshotPaise !== null
          ? Number(a.amountDueSnapshotPaise)
          : null,
      allocatedPaise: Number(a.allocatedPaise),
    })),
    hasWhatsAppConsent,
    whatsAppUrl,
  };
}

interface LockedMemberRow {
  id: number;
  status: string;
  currentMonthlyPaise: bigint;
  joinedDate: string;
  nameEn: string;
}

interface ActiveFundCategoryRow {
  id: number;
  code: string;
  nameEn: string;
  nameMl: string;
  requiresBillingPeriod: boolean;
  isActive: boolean;
}

interface PostReceiptInTxParams {
  tx: DbOrTx;
  actor: AuthenticatedActor;
  requestId: string;
  ipHash: string | null;
  item: ParsedRecordReceiptInput;
  lockedMember: LockedMemberRow;
  fundByCode: ReadonlyMap<string, ActiveFundCategoryRow>;
  memberSchedules: readonly FeeScheduleRow[];
  postedVariPaidByPeriod: Map<string, bigint>;
  bookSize: number;
  currentIstYm: { year: number; month: number };
}

/**
 * Core atomic receipt posting helper shared by single `recordReceiptAction`
 * and multi-member `recordBatchReceiptsAction`.
 * Caller MUST hold `FOR UPDATE` lock on `lockedMember`.
 */
async function postReceiptInsideTransaction(
  params: PostReceiptInTxParams,
): Promise<{ receipt: ReceiptSummaryDto; deduplicated: boolean }> {
  const {
    tx,
    actor,
    requestId,
    ipHash,
    item,
    lockedMember,
    fundByCode,
    memberSchedules,
    postedVariPaidByPeriod,
    bookSize,
    currentIstYm,
  } = params;

  // 1. Re-check idempotency inside member row lock (zero receipt_no_seq waste!)
  const existingLocked = await tx
    .select({ id: receipts.id })
    .from(receipts)
    .where(eq(receipts.idempotencyKey, item.idempotencyKey))
    .limit(1);

  if (existingLocked[0]) {
    const loaded = await loadReceiptSummaryById(tx, existingLocked[0].id);
    if (loaded) {
      return {
        receipt: { ...loaded, deduplicated: true },
        deduplicated: true,
      };
    }
  }

  // 2. Validate every allocation's fund category, advance rules, and over-allocation guard
  let serverTotalPaise = 0n;
  const preparedAllocations: Array<{
    fundCategoryId: number;
    fundCategoryCode: string;
    billingYear: number | null;
    billingMonth: number | null;
    amountDueSnapshotPaise: bigint | null;
    allocatedPaise: bigint;
    periodKey: string | null;
  }> = [];

  for (let idx = 0; idx < item.allocations.length; idx += 1) {
    const alloc = item.allocations[idx];
    const fund = fundByCode.get(alloc.fundCategoryCode);
    if (!fund || !fund.isActive) {
      throw new TransactionAbortError({
        code: "VALIDATION_ERROR",
        message: `Fund category "${alloc.fundCategoryCode}" is unavailable or inactive.`,
        fieldErrors: {
          [`allocations.${idx}.fundCategoryCode`]: [
            "Select an active Mahallu fund category.",
          ],
        },
        requestId,
      });
    }

    const allocatedBig = BigInt(alloc.amountPaise);
    serverTotalPaise += allocatedBig;

    if (fund.requiresBillingPeriod) {
      if (alloc.billingYear === null || alloc.billingMonth === null) {
        throw new TransactionAbortError({
          code: "VALIDATION_ERROR",
          message: `${fund.nameEn} allocations require both billing year and month.`,
          fieldErrors: {
            [`allocations.${idx}.billingMonth`]: [
              "Billing year and month are required for Monthly Vari.",
            ],
          },
          requestId,
        });
      }

      const targetYm = { year: alloc.billingYear, month: alloc.billingMonth };
      const isFutureMonth = compareYearMonth(targetYm, currentIstYm) > 0;
      if (isFutureMonth && !item.allowAdvance) {
        throw new TransactionAbortError({
          code: "VALIDATION_ERROR",
          message: `Billing month ${formatBillingPeriodLabel(targetYm.year, targetYm.month)} is in the future. Enable advance payment to proceed.`,
          fieldErrors: {
            [`allocations.${idx}.billingMonth`]: [
              "Future billing month requires explicit advance opt-in.",
            ],
          },
          requestId,
        });
      }

      const duePaise = resolveMonthlyDuePaise(
        memberSchedules,
        lockedMember.currentMonthlyPaise,
        targetYm.year,
        targetYm.month,
      );

      const periodKey = `${lockedMember.id}:${targetYm.year}-${String(targetYm.month).padStart(2, "0")}`;
      const alreadyPaidPaise = postedVariPaidByPeriod.get(periodKey) ?? 0n;

      if (alreadyPaidPaise + allocatedBig > duePaise) {
        const remainingPaise =
          duePaise > alreadyPaidPaise ? duePaise - alreadyPaidPaise : 0n;
        throw new TransactionAbortError({
          code: "CONFLICT",
          message: `Monthly Vari allocation for ${formatBillingPeriodLabel(targetYm.year, targetYm.month)} exceeds remaining due (${formatInrFromPaise(remainingPaise)} remaining of ${formatInrFromPaise(duePaise)}).`,
          fieldErrors: {
            [`allocations.${idx}.amountPaise`]: [
              `Maximum remaining due for ${formatBillingPeriodLabel(targetYm.year, targetYm.month)} is ${formatInrFromPaise(remainingPaise)}.`,
            ],
          },
          requestId,
        });
      }

      preparedAllocations.push({
        fundCategoryId: fund.id,
        fundCategoryCode: fund.code,
        billingYear: targetYm.year,
        billingMonth: targetYm.month,
        amountDueSnapshotPaise: duePaise,
        allocatedPaise: allocatedBig,
        periodKey,
      });
    } else {
      preparedAllocations.push({
        fundCategoryId: fund.id,
        fundCategoryCode: fund.code,
        billingYear: alloc.billingYear,
        billingMonth: alloc.billingMonth,
        amountDueSnapshotPaise: null,
        allocatedPaise: allocatedBig,
        periodKey: null,
      });
    }
  }

  if (serverTotalPaise <= 0n) {
    throw new TransactionAbortError({
      code: "VALIDATION_ERROR",
      message: "Receipt total must be greater than zero.",
      requestId,
    });
  }

  // 3. Atomic receipt insert with ON CONFLICT (idempotency_key) DO NOTHING
  const insertedRows = await tx
    .insert(receipts)
    .values({
      idempotencyKey: item.idempotencyKey,
      memberId: lockedMember.id,
      totalAmountPaise: serverTotalPaise,
      paymentMethod: item.paymentMethod,
      utrReference: item.utrReference,
      paidDate: item.paidDate,
      status: "POSTED",
      remarks: item.remarks,
      isLegacyBackfill: false,
      collectedBy: actor.userId,
    })
    .onConflictDoNothing({ target: receipts.idempotencyKey })
    .returning();

  const inserted = insertedRows[0];
  if (!inserted) {
    // Simultaneous identical-key race (e.g. different memberId or parallel retry)
    const raced = await tx
      .select({ id: receipts.id })
      .from(receipts)
      .where(eq(receipts.idempotencyKey, item.idempotencyKey))
      .limit(1);
    if (raced[0]) {
      const loaded = await loadReceiptSummaryById(tx, raced[0].id);
      if (loaded) {
        return {
          receipt: { ...loaded, deduplicated: true },
          deduplicated: true,
        };
      }
    }
    throw new Error("Unable to resolve concurrent receipt idempotency conflict.");
  }

  const receiptNo = inserted.receiptNo;
  if (receiptNo === null) {
    throw new Error("Receipt sequence failed to generate an official receipt number.");
  }

  const { bookNo, pageNo } = computeBookAndPage(receiptNo, bookSize);

  await tx
    .update(receipts)
    .set({ bookNo, pageNo })
    .where(eq(receipts.id, inserted.id));

  await tx.insert(receiptAllocations).values(
    preparedAllocations.map((alloc) => ({
      receiptId: inserted.id,
      memberId: lockedMember.id,
      fundCategoryId: alloc.fundCategoryId,
      billingYear: alloc.billingYear,
      billingMonth: alloc.billingMonth,
      amountDueSnapshotPaise: alloc.amountDueSnapshotPaise,
      allocatedPaise: alloc.allocatedPaise,
    })),
  );

  // Update in-transaction running sum for same-batch multi-item over-allocation safety
  for (const alloc of preparedAllocations) {
    if (alloc.periodKey) {
      const prev = postedVariPaidByPeriod.get(alloc.periodKey) ?? 0n;
      postedVariPaidByPeriod.set(alloc.periodKey, prev + alloc.allocatedPaise);
    }
  }

  await insertAuditLog(tx, {
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "RECEIPT_POSTED",
    entityType: "receipt",
    entityId: String(inserted.id),
    beforeState: null,
    afterState: {
      id: inserted.id,
      receiptNo,
      bookNo,
      pageNo,
      memberId: lockedMember.id,
      totalAmountPaise: Number(serverTotalPaise),
      paymentMethod: item.paymentMethod,
      utrReference: item.utrReference,
      paidDate: item.paidDate,
      status: "POSTED",
      allocationsCount: preparedAllocations.length,
    },
    requestId,
    ipHash,
  });

  const summary = await loadReceiptSummaryById(tx, inserted.id);
  if (!summary) {
    throw new Error("Failed to load posted receipt summary.");
  }

  return {
    receipt: { ...summary, deduplicated: false },
    deduplicated: false,
  };
}

// ============================================================================
// 1. RECORD SINGLE RECEIPT (CONCURRENCY-SAFE + IDEMPOTENT + OVER-ALLOC GUARD)
// ============================================================================

export async function recordReceiptAction(
  input: unknown,
): Promise<ActionResult<ReceiptSummaryDto>> {
  const authResult = await requireSession(RECEIPT_CREATE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = recordReceiptSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please review the receipt fields and allocations.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;

  try {
    // Step 1: Fast pre-check BEFORE transaction/sequence allocation
    const preExisting = await db
      .select({ id: receipts.id })
      .from(receipts)
      .where(eq(receipts.idempotencyKey, data.idempotencyKey))
      .limit(1);

    if (preExisting[0]) {
      const loaded = await loadReceiptSummaryById(db, preExisting[0].id);
      if (loaded) {
        return ok({ ...loaded, deduplicated: true }, authResult.requestId);
      }
    }

    const ipHash = hashIp(await getRequestClientIp());
    const currentIstYm = getCurrentIstYearMonth();

    const txResult = await db.transaction(async (tx) => {
      // Step 2: Lock target member row FOR UPDATE
      const lockedMembers = await tx
        .select({
          id: members.id,
          status: members.status,
          currentMonthlyPaise: members.currentMonthlyPaise,
          joinedDate: members.joinedDate,
          nameEn: members.nameEn,
        })
        .from(members)
        .where(eq(members.id, data.memberId))
        .for("update");

      const lockedMember = lockedMembers[0];
      if (!lockedMember) {
        throw new TransactionAbortError({
          code: "NOT_FOUND",
          message: "Member record not found.",
          requestId: authResult.requestId,
        });
      }

      // Load active fund categories referenced in this receipt
      const uniqueCodes = Array.from(
        new Set(data.allocations.map((a) => a.fundCategoryCode)),
      );
      const fundRows = await tx
        .select({
          id: fundCategories.id,
          code: fundCategories.code,
          nameEn: fundCategories.nameEn,
          nameMl: fundCategories.nameMl,
          requiresBillingPeriod: fundCategories.requiresBillingPeriod,
          isActive: fundCategories.isActive,
        })
        .from(fundCategories)
        .where(inArray(fundCategories.code, uniqueCodes));

      const fundByCode = new Map(fundRows.map((f) => [f.code, f]));
      const variFund = fundRows.find((f) => f.requiresBillingPeriod);

      const [org, schedules] = await Promise.all([
        getOrganizationSnapshot(tx),
        variFund
          ? tx
              .select({
                memberId: memberFeeSchedules.memberId,
                monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
                effectiveFrom: memberFeeSchedules.effectiveFrom,
                effectiveTo: memberFeeSchedules.effectiveTo,
              })
              .from(memberFeeSchedules)
              .where(eq(memberFeeSchedules.memberId, lockedMember.id))
              .orderBy(desc(memberFeeSchedules.effectiveFrom))
          : Promise.resolve([] as FeeScheduleRow[]),
      ]);

      const postedVariPaidByPeriod = new Map<string, bigint>();
      if (variFund) {
        const postedRows = await tx
          .select({
            billingYear: receiptAllocations.billingYear,
            billingMonth: receiptAllocations.billingMonth,
            paidPaise: sql<string>`COALESCE(SUM(${receiptAllocations.allocatedPaise}), 0)::bigint::text`,
          })
          .from(receiptAllocations)
          .innerJoin(receipts, eq(receiptAllocations.receiptId, receipts.id))
          .where(
            and(
              eq(receiptAllocations.memberId, lockedMember.id),
              eq(receiptAllocations.fundCategoryId, variFund.id),
              eq(receipts.status, "POSTED"),
            ),
          )
          .groupBy(
            receiptAllocations.billingYear,
            receiptAllocations.billingMonth,
          );

        for (const row of postedRows) {
          if (row.billingYear !== null && row.billingMonth !== null) {
            const key = `${lockedMember.id}:${row.billingYear}-${String(row.billingMonth).padStart(2, "0")}`;
            postedVariPaidByPeriod.set(key, toBigIntValue(row.paidPaise));
          }
        }
      }

      return postReceiptInsideTransaction({
        tx,
        actor: authResult.actor,
        requestId: authResult.requestId,
        ipHash,
        item: data,
        lockedMember,
        fundByCode,
        memberSchedules: schedules,
        postedVariPaidByPeriod,
        bookSize: org.receiptBookSize,
        currentIstYm,
      });
    });

    if (!txResult.deduplicated) {
      safeRevalidatePath("/collections");
      safeRevalidatePath("/dashboard");
      safeRevalidatePath("/reports");
      safeRevalidatePath("/members");
      safeRevalidatePath(`/members/${data.memberId}`);
    }

    return ok(txResult.receipt, authResult.requestId);
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    const pgCode = getPgErrorCode(error);
    if (pgCode === "23505") {
      return err(
        "CONFLICT",
        "A receipt with duplicate allocation period or key already exists.",
        undefined,
        authResult.requestId,
      );
    }
    if (pgCode === "23514" || pgCode === "23503") {
      return err(
        "VALIDATION_ERROR",
        "Receipt values failed database integrity checks.",
        undefined,
        authResult.requestId,
      );
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to record receipt. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 2. RECORD BATCH RECEIPTS (FRIDAY / COMMITTEE RAPID MODE — SINGLE ATOMIC TX)
// ============================================================================

export async function recordBatchReceiptsAction(
  input: unknown,
): Promise<ActionResult<BatchReceiptResultDto>> {
  const authResult = await requireSession(RECEIPT_BATCH_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = recordBatchReceiptsSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted batch collection items.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const derivedItems: ParsedRecordReceiptInput[] = data.items.map(
    (item, index) => ({
      ...item,
      idempotencyKey: deriveDeterministicBatchItemUuid(
        data.batchIdempotencyKey,
        index,
      ),
    }),
  );

  const ipHash = hashIp(await getRequestClientIp());
  const currentIstYm = getCurrentIstYearMonth();

  try {
    const batchResult = await db.transaction(async (tx) => {
      // Lock ALL unique target member rows in deterministic ascending ID order (deadlock-free!)
      const sortedMemberIds = Array.from(
        new Set(derivedItems.map((i) => i.memberId)),
      ).sort((a, b) => a - b);

      const lockedMembers = await tx
        .select({
          id: members.id,
          status: members.status,
          currentMonthlyPaise: members.currentMonthlyPaise,
          joinedDate: members.joinedDate,
          nameEn: members.nameEn,
        })
        .from(members)
        .where(inArray(members.id, sortedMemberIds))
        .orderBy(asc(members.id))
        .for("update");

      const memberById = new Map(lockedMembers.map((m) => [m.id, m]));
      for (let i = 0; i < derivedItems.length; i += 1) {
        const targetId = derivedItems[i].memberId;
        if (!memberById.has(targetId)) {
          throw new TransactionAbortError({
            code: "NOT_FOUND",
            message: `Batch item #${i + 1}: member #${targetId} was not found.`,
            fieldErrors: {
              [`items.${i}.memberId`]: ["Member record not found."],
            },
            requestId: authResult.requestId,
          });
        }
      }

      const uniqueFundCodes = Array.from(
        new Set(
          derivedItems.flatMap((item) =>
            item.allocations.map((a) => a.fundCategoryCode),
          ),
        ),
      );

      const [org, fundRows, allSchedules] = await Promise.all([
        getOrganizationSnapshot(tx),
        tx
          .select({
            id: fundCategories.id,
            code: fundCategories.code,
            nameEn: fundCategories.nameEn,
            nameMl: fundCategories.nameMl,
            requiresBillingPeriod: fundCategories.requiresBillingPeriod,
            isActive: fundCategories.isActive,
          })
          .from(fundCategories)
          .where(inArray(fundCategories.code, uniqueFundCodes)),
        tx
          .select({
            memberId: memberFeeSchedules.memberId,
            monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
            effectiveFrom: memberFeeSchedules.effectiveFrom,
            effectiveTo: memberFeeSchedules.effectiveTo,
          })
          .from(memberFeeSchedules)
          .where(inArray(memberFeeSchedules.memberId, sortedMemberIds))
          .orderBy(desc(memberFeeSchedules.effectiveFrom)),
      ]);

      const fundByCode = new Map(fundRows.map((f) => [f.code, f]));
      const schedulesByMember = new Map<number, FeeScheduleRow[]>();
      for (const s of allSchedules) {
        const existing = schedulesByMember.get(s.memberId);
        if (existing) {
          existing.push(s);
        } else {
          schedulesByMember.set(s.memberId, [s]);
        }
      }

      const variFund = fundRows.find((f) => f.requiresBillingPeriod);
      const postedVariPaidByPeriod = new Map<string, bigint>();

      if (variFund) {
        const postedRows = await tx
          .select({
            memberId: receiptAllocations.memberId,
            billingYear: receiptAllocations.billingYear,
            billingMonth: receiptAllocations.billingMonth,
            paidPaise: sql<string>`COALESCE(SUM(${receiptAllocations.allocatedPaise}), 0)::bigint::text`,
          })
          .from(receiptAllocations)
          .innerJoin(receipts, eq(receiptAllocations.receiptId, receipts.id))
          .where(
            and(
              inArray(receiptAllocations.memberId, sortedMemberIds),
              eq(receiptAllocations.fundCategoryId, variFund.id),
              eq(receipts.status, "POSTED"),
            ),
          )
          .groupBy(
            receiptAllocations.memberId,
            receiptAllocations.billingYear,
            receiptAllocations.billingMonth,
          );

        for (const row of postedRows) {
          if (row.billingYear !== null && row.billingMonth !== null) {
            const key = `${row.memberId}:${row.billingYear}-${String(row.billingMonth).padStart(2, "0")}`;
            postedVariPaidByPeriod.set(key, toBigIntValue(row.paidPaise));
          }
        }
      }

      const postedReceipts: ReceiptSummaryDto[] = [];
      let deduplicatedCount = 0;
      let cashTotal = 0n;
      let upiTotal = 0n;
      let bankTotal = 0n;
      let chequeTotal = 0n;
      let grandTotal = 0n;
      let minReceiptNo: number | null = null;
      let maxReceiptNo: number | null = null;

      for (const item of derivedItems) {
        const lockedMember = memberById.get(item.memberId)!;
        const result = await postReceiptInsideTransaction({
          tx,
          actor: authResult.actor,
          requestId: authResult.requestId,
          ipHash,
          item,
          lockedMember,
          fundByCode,
          memberSchedules: schedulesByMember.get(item.memberId) ?? [],
          postedVariPaidByPeriod,
          bookSize: org.receiptBookSize,
          currentIstYm,
        });

        postedReceipts.push(result.receipt);
        if (result.deduplicated) {
          deduplicatedCount += 1;
        }

        const amountBig = BigInt(result.receipt.totalAmountPaise);
        grandTotal += amountBig;
        switch (result.receipt.paymentMethod) {
          case "CASH":
            cashTotal += amountBig;
            break;
          case "UPI":
            upiTotal += amountBig;
            break;
          case "BANK_TRANSFER":
            bankTotal += amountBig;
            break;
          case "CHEQUE":
            chequeTotal += amountBig;
            break;
        }

        if (result.receipt.receiptNo !== null) {
          minReceiptNo =
            minReceiptNo === null
              ? result.receipt.receiptNo
              : Math.min(minReceiptNo, result.receipt.receiptNo);
          maxReceiptNo =
            maxReceiptNo === null
              ? result.receipt.receiptNo
              : Math.max(maxReceiptNo, result.receipt.receiptNo);
        }
      }

      const newlyPostedCount = postedReceipts.length - deduplicatedCount;
      if (newlyPostedCount > 0) {
        await insertAuditLog(tx, {
          actorUserId: authResult.actor.userId,
          actorRole: authResult.actor.role,
          action: "RECEIPT_BATCH_POSTED",
          entityType: "receipt",
          entityId: data.batchIdempotencyKey,
          beforeState: null,
          afterState: {
            batchIdempotencyKey: data.batchIdempotencyKey,
            count: postedReceipts.length,
            newlyPostedCount,
            deduplicatedCount,
            cashTotalPaise: Number(cashTotal),
            upiTotalPaise: Number(upiTotal),
            bankTotalPaise: Number(bankTotal),
            chequeTotalPaise: Number(chequeTotal),
            grandTotalPaise: Number(grandTotal),
            minReceiptNo,
            maxReceiptNo,
          },
          requestId: authResult.requestId,
          ipHash,
        });
      }

      return {
        batchIdempotencyKey: data.batchIdempotencyKey,
        count: postedReceipts.length,
        deduplicatedCount,
        cashTotalPaise: Number(cashTotal),
        upiTotalPaise: Number(upiTotal),
        bankTotalPaise: Number(bankTotal),
        chequeTotalPaise: Number(chequeTotal),
        grandTotalPaise: Number(grandTotal),
        minReceiptNo,
        maxReceiptNo,
        receipts: postedReceipts,
      } satisfies BatchReceiptResultDto;
    });

    if (batchResult.count > batchResult.deduplicatedCount) {
      safeRevalidatePath("/collections");
      safeRevalidatePath("/dashboard");
      safeRevalidatePath("/reports");
      safeRevalidatePath("/members");
    }

    return ok(batchResult, authResult.requestId);
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    const pgCode = getPgErrorCode(error);
    if (pgCode === "23505") {
      return err(
        "CONFLICT",
        "Batch contains a duplicate receipt key or allocation period.",
        undefined,
        authResult.requestId,
      );
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to commit batch collection. No partial receipts were saved.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 3. VOID RECEIPT (PRESIDENT_ADMIN & TREASURER ONLY — ZERO HARD DELETES)
// ============================================================================

export async function voidReceiptAction(input: unknown): Promise<
  ActionResult<{
    id: number;
    receiptNo: number | null;
    status: "VOIDED";
    voidedAt: string;
    voidedBy: string;
    voidReason: string;
  }>
> {
  const authResult = await requireSession(RECEIPT_VOID_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = voidReceiptSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Provide a valid receipt ID and a void reason (at least 10 characters).",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const locked = await tx
        .select({
          id: receipts.id,
          receiptNo: receipts.receiptNo,
          bookNo: receipts.bookNo,
          pageNo: receipts.pageNo,
          memberId: receipts.memberId,
          totalAmountPaise: receipts.totalAmountPaise,
          paymentMethod: receipts.paymentMethod,
          paidDate: receipts.paidDate,
          status: receipts.status,
          voidedAt: receipts.voidedAt,
          voidedBy: receipts.voidedBy,
          voidReason: receipts.voidReason,
        })
        .from(receipts)
        .where(eq(receipts.id, data.receiptId))
        .for("update");

      const target = locked[0];
      if (!target) {
        throw new TransactionAbortError({
          code: "NOT_FOUND",
          message: "Receipt not found.",
          requestId: authResult.requestId,
        });
      }

      if (target.status === "VOIDED") {
        throw new TransactionAbortError({
          code: "CONFLICT",
          message: "This receipt has already been voided.",
          requestId: authResult.requestId,
        });
      }

      await tx
        .update(receipts)
        .set({
          status: "VOIDED",
          voidedAt: now,
          voidedBy: authResult.actor.userId,
          voidReason: data.voidReason,
        })
        .where(eq(receipts.id, target.id));

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "RECEIPT_VOIDED",
        entityType: "receipt",
        entityId: String(target.id),
        beforeState: {
          id: target.id,
          receiptNo: target.receiptNo,
          bookNo: target.bookNo,
          pageNo: target.pageNo,
          memberId: target.memberId,
          totalAmountPaise: Number(target.totalAmountPaise),
          paymentMethod: target.paymentMethod,
          paidDate: target.paidDate,
          status: target.status,
        },
        afterState: {
          id: target.id,
          receiptNo: target.receiptNo,
          bookNo: target.bookNo,
          pageNo: target.pageNo,
          memberId: target.memberId,
          totalAmountPaise: Number(target.totalAmountPaise),
          paymentMethod: target.paymentMethod,
          paidDate: target.paidDate,
          status: "VOIDED",
          voidedAt: now.toISOString(),
          voidedBy: authResult.actor.userId,
          voidReason: data.voidReason,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return {
        id: target.id,
        memberId: target.memberId,
        receiptNo: target.receiptNo,
        status: "VOIDED" as const,
        voidedAt: now.toISOString(),
        voidedBy: authResult.actor.userId,
        voidReason: data.voidReason,
      };
    });

    safeRevalidatePath("/collections");
    safeRevalidatePath("/dashboard");
    safeRevalidatePath("/reports");
    safeRevalidatePath("/members");
    safeRevalidatePath(`/members/${result.memberId}`);

    return ok(
      {
        id: result.id,
        receiptNo: result.receiptNo,
        status: result.status,
        voidedAt: result.voidedAt,
        voidedBy: result.voidedBy,
        voidReason: result.voidReason,
      },
      authResult.requestId,
    );
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to void receipt. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 4. GET RECEIPT DETAIL (100% MULTI-MONTH / MULTI-FUND REPRINT PARITY)
// ============================================================================

export async function getReceiptDetailAction(
  receiptId: number,
): Promise<ActionResult<ReceiptDetailDto>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = getReceiptDetailSchema.safeParse({ receiptId });
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Valid receipt ID is required.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const validReceiptId = parsed.data.receiptId;

  try {
    const headerRows = await db
      .select({
        id: receipts.id,
        receiptNo: receipts.receiptNo,
        bookNo: receipts.bookNo,
        pageNo: receipts.pageNo,
        idempotencyKey: receipts.idempotencyKey,
        memberId: receipts.memberId,
        totalAmountPaise: receipts.totalAmountPaise,
        paymentMethod: receipts.paymentMethod,
        utrReference: receipts.utrReference,
        paidDate: receipts.paidDate,
        status: receipts.status,
        remarks: receipts.remarks,
        collectedBy: receipts.collectedBy,
        voidedAt: receipts.voidedAt,
        voidedBy: receipts.voidedBy,
        voidReason: receipts.voidReason,
        createdAt: receipts.createdAt,
        memberNameEn: members.nameEn,
        memberNameMl: members.nameMl,
        memberCode: members.memberCode,
        memberPhoneE164: members.phoneE164,
        memberCurrentMonthlyPaise: members.currentMonthlyPaise,
        memberJoinedDate: members.joinedDate,
        memberStatus: members.status,
        memberArchivedAt: members.archivedAt,
        houseNameEn: households.houseNameEn,
        houseNameMl: households.houseNameMl,
        houseAddress: households.address,
        wardNo: households.wardNo,
        houseNo: households.houseNo,
        collectorName: users.name,
        collectorCode: users.collectorCode,
      })
      .from(receipts)
      .innerJoin(members, eq(receipts.memberId, members.id))
      .innerJoin(households, eq(members.householdId, households.id))
      .innerJoin(users, eq(receipts.collectedBy, users.id))
      .where(eq(receipts.id, validReceiptId))
      .limit(1);

    const header = headerRows[0];
    if (!header) {
      return err(
        "NOT_FOUND",
        "Receipt not found.",
        undefined,
        authResult.requestId,
      );
    }

    if (
      authResult.actor.role === "COLLECTOR" &&
      header.collectedBy !== authResult.actor.userId
    ) {
      return err(
        "FORBIDDEN",
        "Collectors can only view receipts they collected.",
        undefined,
        authResult.requestId,
      );
    }

    const [
      allocRows,
      org,
      consentRows,
      voidedByRows,
      variFundRows,
      schedules,
    ] = await Promise.all([
      db
        .select({
          id: receiptAllocations.id,
          fundCategoryId: receiptAllocations.fundCategoryId,
          fundCategoryCode: fundCategories.code,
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
          eq(receiptAllocations.fundCategoryId, fundCategories.id),
        )
        .where(eq(receiptAllocations.receiptId, header.id))
        .orderBy(
          asc(fundCategories.sortOrder),
          asc(receiptAllocations.billingYear),
          asc(receiptAllocations.billingMonth),
          asc(receiptAllocations.id),
        ),
      getOrganizationSnapshot(db),
      db
        .select({ id: memberConsents.id })
        .from(memberConsents)
        .where(
          and(
            eq(memberConsents.memberId, header.memberId),
            eq(memberConsents.purpose, "WHATSAPP_RECEIPTS"),
            isNull(memberConsents.withdrawnAt),
          ),
        )
        .limit(1),
      header.voidedBy
        ? db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, header.voidedBy))
            .limit(1)
        : Promise.resolve([] as Array<{ name: string }>),
      db
        .select({ id: fundCategories.id })
        .from(fundCategories)
        .where(eq(fundCategories.code, "MONTHLY_VARI"))
        .limit(1),
      db
        .select({
          memberId: memberFeeSchedules.memberId,
          monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
          effectiveFrom: memberFeeSchedules.effectiveFrom,
          effectiveTo: memberFeeSchedules.effectiveTo,
        })
        .from(memberFeeSchedules)
        .where(eq(memberFeeSchedules.memberId, header.memberId))
        .orderBy(desc(memberFeeSchedules.effectiveFrom)),
    ]);

    const variFundId = variFundRows[0]?.id ?? null;
    const paidByPeriod = new Map<string, bigint>();

    if (variFundId !== null) {
      const memberVariPosted = await db
        .select({
          billingYear: receiptAllocations.billingYear,
          billingMonth: receiptAllocations.billingMonth,
          paidPaise: sql<string>`COALESCE(SUM(${receiptAllocations.allocatedPaise}), 0)::bigint::text`,
        })
        .from(receiptAllocations)
        .innerJoin(receipts, eq(receiptAllocations.receiptId, receipts.id))
        .where(
          and(
            eq(receiptAllocations.memberId, header.memberId),
            eq(receiptAllocations.fundCategoryId, variFundId),
            eq(receipts.status, "POSTED"),
          ),
        )
        .groupBy(
          receiptAllocations.billingYear,
          receiptAllocations.billingMonth,
        );

      for (const row of memberVariPosted) {
        if (row.billingYear !== null && row.billingMonth !== null) {
          const key = `${row.billingYear}-${String(row.billingMonth).padStart(2, "0")}`;
          paidByPeriod.set(key, toBigIntValue(row.paidPaise));
        }
      }
    }

    // Compute exact current remaining Monthly Vari balance up through current IST month
    const currentIstYm = getCurrentIstYearMonth();
    const endYm =
      header.memberStatus !== "ACTIVE" && header.memberArchivedAt
        ? parseYearMonthFromDate(getCurrentIstDateString(header.memberArchivedAt))
        : currentIstYm;
    const startYm = parseYearMonthFromDate(header.memberJoinedDate);

    let remainingVariBalance = 0n;
    let remainingVariPendingMonths = 0;
    let cursor = startYm;
    let guardIterations = 0;

    while (compareYearMonth(cursor, endYm) <= 0 && guardIterations < 600) {
      guardIterations += 1;
      const duePaise = resolveMonthlyDuePaise(
        schedules,
        header.memberCurrentMonthlyPaise,
        cursor.year,
        cursor.month,
      );
      const key = `${cursor.year}-${String(cursor.month).padStart(2, "0")}`;
      const paidPaise = paidByPeriod.get(key) ?? 0n;
      if (duePaise > paidPaise) {
        remainingVariBalance += duePaise - paidPaise;
        remainingVariPendingMonths += 1;
      }
      cursor = incrementYearMonth(cursor);
    }

    const hasWhatsAppConsent = consentRows.length > 0;
    const totalAmountPaise = Number(header.totalAmountPaise);
    const whatsAppUrl = buildSafeWhatsAppReceiptUrl({
      phoneE164: header.memberPhoneE164,
      hasWhatsAppConsent,
      receiptNo: header.receiptNo,
      bookNo: header.bookNo,
      pageNo: header.pageNo,
      memberName: header.memberNameEn,
      totalPaise: totalAmountPaise,
      paidDate: header.paidDate,
      paymentMethod: header.paymentMethod,
      mahalluName: org.mahalluNameEn,
    });

    const detail: ReceiptDetailDto = {
      id: header.id,
      receiptNo: header.receiptNo,
      bookNo: header.bookNo,
      pageNo: header.pageNo,
      idempotencyKey: header.idempotencyKey,
      memberId: header.memberId,
      memberNameEn: header.memberNameEn,
      memberNameMl: header.memberNameMl,
      memberCode: header.memberCode,
      memberPhoneE164: hasWhatsAppConsent ? header.memberPhoneE164 : null,
      memberCurrentMonthlyPaise: Number(header.memberCurrentMonthlyPaise),
      houseNameEn: header.houseNameEn,
      houseNameMl: header.houseNameMl,
      houseAddress: header.houseAddress,
      wardNo: header.wardNo,
      houseNo: header.houseNo,
      totalAmountPaise,
      paymentMethod: header.paymentMethod as LedgerPaymentMethod,
      utrReference: header.utrReference,
      paidDate: header.paidDate,
      status: header.status as LedgerStatusType,
      remarks: header.remarks,
      collectedBy: header.collectedBy,
      collectorName: header.collectorName,
      collectorCode: header.collectorCode,
      voidedAt: header.voidedAt ? toIsoString(header.voidedAt) : null,
      voidedBy: header.voidedBy,
      voidedByName: voidedByRows[0]?.name ?? null,
      voidReason: header.voidReason,
      createdAt: toIsoString(header.createdAt),
      allocations: allocRows.map((a) => ({
        id: a.id,
        fundCategoryId: a.fundCategoryId,
        fundCategoryCode: a.fundCategoryCode,
        fundNameEn: a.fundNameEn,
        fundNameMl: a.fundNameMl,
        billingYear: a.billingYear,
        billingMonth: a.billingMonth,
        amountDueSnapshotPaise:
          a.amountDueSnapshotPaise !== null
            ? Number(a.amountDueSnapshotPaise)
            : null,
        allocatedPaise: Number(a.allocatedPaise),
      })),
      hasWhatsAppConsent,
      whatsAppUrl,
      remainingVariBalancePaise: Number(remainingVariBalance),
      remainingVariPendingMonths,
      organization: org,
    };

    return ok(detail, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load receipt details.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 5. LIST RECEIPTS (PAGINATED, STRICT COLLECTOR SCOPING, IST DATE BOUNDS)
// ============================================================================

export async function listReceiptsAction(input: unknown = {}): Promise<
  ActionResult<{
    items: ReceiptSummaryDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>
> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = listReceiptsSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid receipt filter parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const conditions = [];

  // Strict RBAC scope: Collectors can ONLY view their own collected receipts
  if (authResult.actor.role === "COLLECTOR") {
    conditions.push(eq(receipts.collectedBy, authResult.actor.userId));
  }

  if (data.status) {
    conditions.push(eq(receipts.status, data.status));
  }
  if (data.paymentMethod) {
    conditions.push(eq(receipts.paymentMethod, data.paymentMethod));
  }
  if (data.memberId !== undefined) {
    conditions.push(eq(receipts.memberId, data.memberId));
  }
  if (data.receiptNo !== undefined) {
    conditions.push(eq(receipts.receiptNo, data.receiptNo));
  }
  if (data.fromDate) {
    conditions.push(gte(receipts.paidDate, data.fromDate));
  }
  if (data.toDate) {
    // Half-open IST DATE bound: paid_date < (toDate + 1 day)
    conditions.push(
      sql`${receipts.paidDate} < (${data.toDate}::date + INTERVAL '1 day')`,
    );
  }
  if (data.query) {
    const likeTerm = `%${data.query}%`;
    const numericReceipt = /^\d+$/.test(data.query) ? Number(data.query) : null;
    const searchClauses = [
      ilike(members.nameEn, likeTerm),
      ilike(members.nameMl, likeTerm),
      ilike(members.memberCode, likeTerm),
      ilike(households.houseNameEn, likeTerm),
      ilike(receipts.utrReference, likeTerm),
    ];
    if (numericReceipt !== null && Number.isSafeInteger(numericReceipt)) {
      searchClauses.push(eq(receipts.receiptNo, numericReceipt));
    }
    conditions.push(or(...searchClauses));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (data.page - 1) * data.pageSize;

  try {
    const [countRows, rows, org] = await Promise.all([
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(receipts)
        .innerJoin(members, eq(receipts.memberId, members.id))
        .innerJoin(households, eq(members.householdId, households.id))
        .where(whereClause),
      db
        .select({
          id: receipts.id,
          receiptNo: receipts.receiptNo,
          bookNo: receipts.bookNo,
          pageNo: receipts.pageNo,
          idempotencyKey: receipts.idempotencyKey,
          memberId: receipts.memberId,
          totalAmountPaise: receipts.totalAmountPaise,
          paymentMethod: receipts.paymentMethod,
          utrReference: receipts.utrReference,
          paidDate: receipts.paidDate,
          status: receipts.status,
          remarks: receipts.remarks,
          collectedBy: receipts.collectedBy,
          voidedAt: receipts.voidedAt,
          voidedBy: receipts.voidedBy,
          voidReason: receipts.voidReason,
          createdAt: receipts.createdAt,
          memberNameEn: members.nameEn,
          memberNameMl: members.nameMl,
          memberCode: members.memberCode,
          memberPhoneE164: members.phoneE164,
          houseNameEn: households.houseNameEn,
          wardNo: households.wardNo,
          houseNo: households.houseNo,
          collectorName: users.name,
          collectorCode: users.collectorCode,
        })
        .from(receipts)
        .innerJoin(members, eq(receipts.memberId, members.id))
        .innerJoin(households, eq(members.householdId, households.id))
        .innerJoin(users, eq(receipts.collectedBy, users.id))
        .where(whereClause)
        .orderBy(desc(receipts.paidDate), desc(receipts.id))
        .limit(data.pageSize)
        .offset(offset),
      getOrganizationSnapshot(db),
    ]);

    const totalCount = countRows[0]?.count ?? 0;
    const receiptIds = rows.map((r) => r.id);
    const memberIds = Array.from(new Set(rows.map((r) => r.memberId)));

    const [allocRows, consentRows] =
      receiptIds.length > 0
        ? await Promise.all([
            db
              .select({
                id: receiptAllocations.id,
                receiptId: receiptAllocations.receiptId,
                fundCategoryId: receiptAllocations.fundCategoryId,
                fundCategoryCode: fundCategories.code,
                fundNameEn: fundCategories.nameEn,
                fundNameMl: fundCategories.nameMl,
                billingYear: receiptAllocations.billingYear,
                billingMonth: receiptAllocations.billingMonth,
                amountDueSnapshotPaise:
                  receiptAllocations.amountDueSnapshotPaise,
                allocatedPaise: receiptAllocations.allocatedPaise,
              })
              .from(receiptAllocations)
              .innerJoin(
                fundCategories,
                eq(receiptAllocations.fundCategoryId, fundCategories.id),
              )
              .where(inArray(receiptAllocations.receiptId, receiptIds))
              .orderBy(
                asc(fundCategories.sortOrder),
                asc(receiptAllocations.billingYear),
                asc(receiptAllocations.billingMonth),
              ),
            db
              .select({ memberId: memberConsents.memberId })
              .from(memberConsents)
              .where(
                and(
                  inArray(memberConsents.memberId, memberIds),
                  eq(memberConsents.purpose, "WHATSAPP_RECEIPTS"),
                  isNull(memberConsents.withdrawnAt),
                ),
              ),
          ])
        : [[], []];

    const allocsByReceiptId = new Map<number, ReceiptAllocationDto[]>();
    for (const a of allocRows) {
      const dto: ReceiptAllocationDto = {
        id: a.id,
        fundCategoryId: a.fundCategoryId,
        fundCategoryCode: a.fundCategoryCode,
        fundNameEn: a.fundNameEn,
        fundNameMl: a.fundNameMl,
        billingYear: a.billingYear,
        billingMonth: a.billingMonth,
        amountDueSnapshotPaise:
          a.amountDueSnapshotPaise !== null
            ? Number(a.amountDueSnapshotPaise)
            : null,
        allocatedPaise: Number(a.allocatedPaise),
      };
      const list = allocsByReceiptId.get(a.receiptId);
      if (list) {
        list.push(dto);
      } else {
        allocsByReceiptId.set(a.receiptId, [dto]);
      }
    }

    const consentedMemberIds = new Set(consentRows.map((c) => c.memberId));

    const items: ReceiptSummaryDto[] = rows.map((r) => {
      const hasWhatsAppConsent = consentedMemberIds.has(r.memberId);
      const totalAmountPaise = Number(r.totalAmountPaise);
      return {
        id: r.id,
        receiptNo: r.receiptNo,
        bookNo: r.bookNo,
        pageNo: r.pageNo,
        idempotencyKey: r.idempotencyKey,
        memberId: r.memberId,
        memberNameEn: r.memberNameEn,
        memberNameMl: r.memberNameMl,
        memberCode: r.memberCode,
        houseNameEn: r.houseNameEn,
        wardNo: r.wardNo,
        houseNo: r.houseNo,
        totalAmountPaise,
        paymentMethod: r.paymentMethod as LedgerPaymentMethod,
        utrReference: r.utrReference,
        paidDate: r.paidDate,
        status: r.status as LedgerStatusType,
        remarks: r.remarks,
        collectedBy: r.collectedBy,
        collectorName: r.collectorName,
        collectorCode: r.collectorCode,
        voidedAt: r.voidedAt ? toIsoString(r.voidedAt) : null,
        voidedBy: r.voidedBy,
        voidReason: r.voidReason,
        createdAt: toIsoString(r.createdAt),
        allocations: allocsByReceiptId.get(r.id) ?? [],
        hasWhatsAppConsent,
        whatsAppUrl: buildSafeWhatsAppReceiptUrl({
          phoneE164: r.memberPhoneE164,
          hasWhatsAppConsent,
          receiptNo: r.receiptNo,
          bookNo: r.bookNo,
          pageNo: r.pageNo,
          memberName: r.memberNameEn,
          totalPaise: totalAmountPaise,
          paidDate: r.paidDate,
          paymentMethod: r.paymentMethod,
          mahalluName: org.mahalluNameEn,
        }),
      };
    });

    return ok(
      {
        items,
        totalCount,
        page: data.page,
        pageSize: data.pageSize,
        totalPages: Math.max(1, Math.ceil(totalCount / data.pageSize)),
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load receipts register.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 6. LIST PENDING MEMBERS FOR COLLECTION (POWERS 360PX COLLECTOR DRAWER)
// ============================================================================

export async function listPendingForCollectionAction(
  input: unknown = {},
): Promise<
  ActionResult<{
    items: PendingCollectionMemberDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    wards: string[];
    fundCategories: FundCategoryDto[];
    orgSettings: CollectionOrgSettingsDto;
    currentIstDate: string;
  }>
> {
  const authResult = await requireSession(RECEIPT_CREATE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = listPendingForCollectionSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid collection lookup parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const conditions = [
    eq(members.status, "ACTIVE"),
    eq(households.isArchived, false),
  ];

  if (data.wardNo) {
    conditions.push(eq(households.wardNo, data.wardNo));
  }

  if (data.query) {
    const likeTerm = `%${data.query}%`;
    conditions.push(
      or(
        ilike(members.nameEn, likeTerm),
        ilike(members.nameMl, likeTerm),
        ilike(members.memberCode, likeTerm),
        ilike(households.houseNameEn, likeTerm),
        ilike(households.houseNameMl, likeTerm),
        ilike(households.houseNo, likeTerm),
      )!,
    );
  }

  const whereClause = and(...conditions);
  const offset = (data.page - 1) * data.pageSize;

  try {
    const [countRows, memberRows, wardRows, activeFunds, org] =
      await Promise.all([
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(members)
          .innerJoin(households, eq(members.householdId, households.id))
          .where(whereClause),
        db
          .select({
            memberId: members.id,
            memberCode: members.memberCode,
            nameEn: members.nameEn,
            nameMl: members.nameMl,
            phoneE164: members.phoneE164,
            currentMonthlyPaise: members.currentMonthlyPaise,
            joinedDate: members.joinedDate,
            householdId: households.id,
            houseNameEn: households.houseNameEn,
            houseNameMl: households.houseNameMl,
            wardNo: households.wardNo,
            houseNo: households.houseNo,
          })
          .from(members)
          .innerJoin(households, eq(members.householdId, households.id))
          .where(whereClause)
          .orderBy(
            asc(households.wardNo),
            asc(households.houseNo),
            asc(members.nameEn),
          )
          .limit(data.pageSize)
          .offset(offset),
        db
          .selectDistinct({ wardNo: households.wardNo })
          .from(households)
          .where(eq(households.isArchived, false))
          .orderBy(asc(households.wardNo)),
        db
          .select({
            id: fundCategories.id,
            code: fundCategories.code,
            nameEn: fundCategories.nameEn,
            nameMl: fundCategories.nameMl,
            requiresBillingPeriod: fundCategories.requiresBillingPeriod,
            sortOrder: fundCategories.sortOrder,
          })
          .from(fundCategories)
          .where(eq(fundCategories.isActive, true))
          .orderBy(asc(fundCategories.sortOrder), asc(fundCategories.id)),
        getOrganizationSnapshot(db),
      ]);

    const memberIds = memberRows.map((m) => m.memberId);
    const variFund = activeFunds.find((f) => f.requiresBillingPeriod);

    const [schedules, postedVariRows, consentRows] =
      memberIds.length > 0
        ? await Promise.all([
            db
              .select({
                memberId: memberFeeSchedules.memberId,
                monthlyAmountPaise: memberFeeSchedules.monthlyAmountPaise,
                effectiveFrom: memberFeeSchedules.effectiveFrom,
                effectiveTo: memberFeeSchedules.effectiveTo,
              })
              .from(memberFeeSchedules)
              .where(inArray(memberFeeSchedules.memberId, memberIds))
              .orderBy(desc(memberFeeSchedules.effectiveFrom)),
            variFund
              ? db
                  .select({
                    memberId: receiptAllocations.memberId,
                    billingYear: receiptAllocations.billingYear,
                    billingMonth: receiptAllocations.billingMonth,
                    paidPaise: sql<string>`COALESCE(SUM(${receiptAllocations.allocatedPaise}), 0)::bigint::text`,
                  })
                  .from(receiptAllocations)
                  .innerJoin(
                    receipts,
                    eq(receiptAllocations.receiptId, receipts.id),
                  )
                  .where(
                    and(
                      inArray(receiptAllocations.memberId, memberIds),
                      eq(receiptAllocations.fundCategoryId, variFund.id),
                      eq(receipts.status, "POSTED"),
                    ),
                  )
                  .groupBy(
                    receiptAllocations.memberId,
                    receiptAllocations.billingYear,
                    receiptAllocations.billingMonth,
                  )
              : Promise.resolve([]),
            db
              .select({ memberId: memberConsents.memberId })
              .from(memberConsents)
              .where(
                and(
                  inArray(memberConsents.memberId, memberIds),
                  eq(memberConsents.purpose, "WHATSAPP_RECEIPTS"),
                  isNull(memberConsents.withdrawnAt),
                ),
              ),
          ])
        : [[], [], []];

    const schedulesByMember = new Map<number, FeeScheduleRow[]>();
    for (const s of schedules) {
      const list = schedulesByMember.get(s.memberId);
      if (list) {
        list.push(s);
      } else {
        schedulesByMember.set(s.memberId, [s]);
      }
    }

    const paidMap = new Map<string, bigint>();
    const latestPaidByMember = new Map<
      number,
      { year: number; month: number }
    >();

    for (const row of postedVariRows) {
      if (row.billingYear !== null && row.billingMonth !== null) {
        const key = `${row.memberId}:${row.billingYear}-${String(row.billingMonth).padStart(2, "0")}`;
        paidMap.set(key, toBigIntValue(row.paidPaise));
        const ym = { year: row.billingYear, month: row.billingMonth };
        const prevLatest = latestPaidByMember.get(row.memberId);
        if (!prevLatest || compareYearMonth(ym, prevLatest) > 0) {
          latestPaidByMember.set(row.memberId, ym);
        }
      }
    }

    const consentedSet = new Set(consentRows.map((c) => c.memberId));
    const currentIstYm = getCurrentIstYearMonth();
    const currentIstDate = getCurrentIstDateString();

    let items: PendingCollectionMemberDto[] = memberRows.map((m) => {
      const mSchedules = schedulesByMember.get(m.memberId) ?? [];
      const startYm = parseYearMonthFromDate(m.joinedDate);
      const pendingMonths: PendingMonthDto[] = [];
      let totalPending = 0n;

      let cursor = startYm;
      let guard = 0;
      while (compareYearMonth(cursor, currentIstYm) <= 0 && guard < 600) {
        guard += 1;
        const duePaise = resolveMonthlyDuePaise(
          mSchedules,
          m.currentMonthlyPaise,
          cursor.year,
          cursor.month,
        );
        const key = `${m.memberId}:${cursor.year}-${String(cursor.month).padStart(2, "0")}`;
        const paidPaise = paidMap.get(key) ?? 0n;
        if (duePaise > paidPaise) {
          const remainingPaise = duePaise - paidPaise;
          totalPending += remainingPaise;
          pendingMonths.push({
            year: cursor.year,
            month: cursor.month,
            label: formatBillingPeriodLabel(cursor.year, cursor.month),
            duePaise: Number(duePaise),
            paidPaise: Number(paidPaise),
            remainingPaise: Number(remainingPaise),
          });
        }
        cursor = incrementYearMonth(cursor);
      }

      // Compute next clean advance month (after max(currentIstYm, latestPaidMonth))
      const latestPaid = latestPaidByMember.get(m.memberId);
      const anchor =
        latestPaid && compareYearMonth(latestPaid, currentIstYm) > 0
          ? latestPaid
          : currentIstYm;
      const nextAdvance = incrementYearMonth(anchor);
      const hasWhatsAppConsent = consentedSet.has(m.memberId);

      return {
        memberId: m.memberId,
        memberCode: m.memberCode,
        nameEn: m.nameEn,
        nameMl: m.nameMl,
        householdId: m.householdId,
        houseNameEn: m.houseNameEn,
        houseNameMl: m.houseNameMl,
        wardNo: m.wardNo,
        houseNo: m.houseNo,
        maskedPhone: maskPhoneForDisplay(m.phoneE164),
        phoneE164: hasWhatsAppConsent ? m.phoneE164 : null,
        hasWhatsAppConsent,
        currentMonthlyPaise: Number(m.currentMonthlyPaise),
        joinedDate: m.joinedDate,
        pendingMonths,
        totalPendingPaise: Number(totalPending),
        nextAdvanceYear: nextAdvance.year,
        nextAdvanceMonth: nextAdvance.month,
      };
    });

    if (data.onlyPending) {
      items = items.filter((item) => item.totalPendingPaise > 0);
    }

    const totalCount = countRows[0]?.count ?? 0;

    return ok(
      {
        items,
        totalCount,
        page: data.page,
        pageSize: data.pageSize,
        totalPages: Math.max(1, Math.ceil(totalCount / data.pageSize)),
        wards: wardRows
          .map((w) => w.wardNo)
          .filter((w): w is string => Boolean(w && w.trim().length > 0)),
        fundCategories: activeFunds,
        orgSettings: {
          mahalluNameEn: org.mahalluNameEn,
          mahalluNameMl: org.mahalluNameMl,
          receiptBookSize: org.receiptBookSize,
          upiVpa: org.upiVpa,
          upiPayeeName: org.upiPayeeName,
        },
        currentIstDate,
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load households for collection.",
      undefined,
      authResult.requestId,
    );
  }
}
