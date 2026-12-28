"use server";

import { and, asc, desc, eq, gte, ilike, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { expenses, fundCategories, users } from "@/db/schema";
import {
  listExpensesSchema,
  recordExpenseSchema,
  voidExpenseSchema,
  type ExpenseItemDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type LedgerStatusType,
} from "@/lib/ledger-validation";
import type { Role } from "@/lib/rbac";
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
} from "@/lib/session";

const EXPENSE_WRITE_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "TREASURER"];
const EXPENSE_READ_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "AUDITOR",
];

type DbOrTx = Pick<typeof db, "select" | "insert" | "update">;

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

function toBigIntValue(
  value: string | number | bigint | null | undefined,
): bigint {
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
  return trimmed ? BigInt(trimmed) : 0n;
}

async function loadExpenseDtoById(
  executor: DbOrTx,
  expenseId: number,
): Promise<ExpenseItemDto | null> {
  const rows = await executor
    .select({
      id: expenses.id,
      voucherNo: expenses.voucherNo,
      idempotencyKey: expenses.idempotencyKey,
      title: expenses.title,
      category: expenses.category,
      fundCategoryId: expenses.fundCategoryId,
      fundCategoryCode: fundCategories.code,
      fundNameEn: fundCategories.nameEn,
      fundNameMl: fundCategories.nameMl,
      amountPaise: expenses.amountPaise,
      paymentMethod: expenses.paymentMethod,
      referenceNo: expenses.referenceNo,
      expenseDate: expenses.expenseDate,
      billAttachmentKey: expenses.billAttachmentKey,
      description: expenses.description,
      status: expenses.status,
      recordedBy: expenses.recordedBy,
      recordedByName: users.name,
      voidedAt: expenses.voidedAt,
      voidedBy: expenses.voidedBy,
      voidReason: expenses.voidReason,
      createdAt: expenses.createdAt,
    })
    .from(expenses)
    .innerJoin(users, eq(expenses.recordedBy, users.id))
    .leftJoin(fundCategories, eq(expenses.fundCategoryId, fundCategories.id))
    .where(eq(expenses.id, expenseId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    voucherNo: row.voucherNo,
    idempotencyKey: row.idempotencyKey,
    title: row.title,
    category: row.category,
    fundCategoryId: row.fundCategoryId,
    fundCategoryCode: row.fundCategoryCode ?? null,
    fundNameEn: row.fundNameEn ?? null,
    fundNameMl: row.fundNameMl ?? null,
    amountPaise: Number(row.amountPaise),
    paymentMethod: row.paymentMethod as LedgerPaymentMethod,
    referenceNo: row.referenceNo,
    expenseDate: row.expenseDate,
    billAttachmentKey: row.billAttachmentKey,
    description: row.description,
    status: row.status as LedgerStatusType,
    recordedBy: row.recordedBy,
    recordedByName: row.recordedByName,
    voidedAt: row.voidedAt ? toIsoString(row.voidedAt) : null,
    voidedBy: row.voidedBy,
    voidReason: row.voidReason,
    createdAt: toIsoString(row.createdAt),
  };
}

// ============================================================================
// 1. RECORD EXPENSE VOUCHER (PRESIDENT_ADMIN & TREASURER ONLY, IDEMPOTENT)
// ============================================================================

export async function recordExpenseAction(
  input: unknown,
): Promise<ActionResult<ExpenseItemDto>> {
  const authResult = await requireSession(EXPENSE_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = recordExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted expense fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;

  try {
    // Fast pre-check before consuming expense_voucher_seq
    const preExisting = await db
      .select({ id: expenses.id })
      .from(expenses)
      .where(eq(expenses.idempotencyKey, data.idempotencyKey))
      .limit(1);

    if (preExisting[0]) {
      const loaded = await loadExpenseDtoById(db, preExisting[0].id);
      if (loaded) {
        return ok({ ...loaded, deduplicated: true }, authResult.requestId);
      }
    }

    const ipHash = hashIp(await getRequestClientIp());
    const amountBig = BigInt(data.amountPaise);

    const txResult = await db.transaction(async (tx) => {
      let resolvedFundCategoryId: number | null = null;
      if (data.fundCategoryCode) {
        const fundRows = await tx
          .select({ id: fundCategories.id, isActive: fundCategories.isActive })
          .from(fundCategories)
          .where(eq(fundCategories.code, data.fundCategoryCode))
          .limit(1);

        if (!fundRows[0] || !fundRows[0].isActive) {
          throw new TransactionAbortError({
            code: "VALIDATION_ERROR",
            message: `Fund category "${data.fundCategoryCode}" is unavailable or inactive.`,
            fieldErrors: {
              fundCategoryCode: ["Select a valid active fund category."],
            },
            requestId: authResult.requestId,
          });
        }
        resolvedFundCategoryId = fundRows[0].id;
      }

      const insertedRows = await tx
        .insert(expenses)
        .values({
          idempotencyKey: data.idempotencyKey,
          title: data.title,
          category: data.category,
          fundCategoryId: resolvedFundCategoryId,
          amountPaise: amountBig,
          paymentMethod: data.paymentMethod,
          referenceNo: data.referenceNo,
          expenseDate: data.expenseDate,
          billAttachmentKey: data.billAttachmentKey,
          description: data.description,
          status: "POSTED",
          recordedBy: authResult.actor.userId,
        })
        .onConflictDoNothing({ target: expenses.idempotencyKey })
        .returning();

      const inserted = insertedRows[0];
      if (!inserted) {
        const raced = await tx
          .select({ id: expenses.id })
          .from(expenses)
          .where(eq(expenses.idempotencyKey, data.idempotencyKey))
          .limit(1);
        if (raced[0]) {
          const loaded = await loadExpenseDtoById(tx, raced[0].id);
          if (loaded) {
            return { expense: { ...loaded, deduplicated: true }, isNew: false };
          }
        }
        throw new Error("Unable to resolve concurrent expense idempotency conflict.");
      }

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "EXPENSE_POSTED",
        entityType: "expense",
        entityId: String(inserted.id),
        beforeState: null,
        afterState: {
          id: inserted.id,
          voucherNo: inserted.voucherNo,
          title: inserted.title,
          category: inserted.category,
          fundCategoryId: inserted.fundCategoryId,
          amountPaise: Number(inserted.amountPaise),
          paymentMethod: inserted.paymentMethod,
          referenceNo: inserted.referenceNo,
          expenseDate: inserted.expenseDate,
          billAttachmentKey: inserted.billAttachmentKey,
          status: "POSTED",
        },
        requestId: authResult.requestId,
        ipHash,
      });

      const loaded = await loadExpenseDtoById(tx, inserted.id);
      if (!loaded) {
        throw new Error("Failed to load recorded expense voucher.");
      }
      return { expense: { ...loaded, deduplicated: false }, isNew: true };
    });

    if (txResult.isNew) {
      safeRevalidatePath("/expenses");
      safeRevalidatePath("/dashboard");
      safeRevalidatePath("/reports");
    }

    return ok(txResult.expense, authResult.requestId);
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to record expense voucher. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 2. VOID EXPENSE VOUCHER (PRESIDENT_ADMIN & TREASURER ONLY — NO HARD DELETE)
// ============================================================================

export async function voidExpenseAction(input: unknown): Promise<
  ActionResult<{
    id: number;
    voucherNo: number;
    status: "VOIDED";
    voidedAt: string;
    voidedBy: string;
    voidReason: string;
  }>
> {
  const authResult = await requireSession(EXPENSE_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = voidExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Provide a valid expense ID and a void reason (at least 10 characters).",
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
          id: expenses.id,
          voucherNo: expenses.voucherNo,
          title: expenses.title,
          category: expenses.category,
          amountPaise: expenses.amountPaise,
          paymentMethod: expenses.paymentMethod,
          expenseDate: expenses.expenseDate,
          status: expenses.status,
        })
        .from(expenses)
        .where(eq(expenses.id, data.expenseId))
        .for("update");

      const target = locked[0];
      if (!target) {
        throw new TransactionAbortError({
          code: "NOT_FOUND",
          message: "Expense voucher not found.",
          requestId: authResult.requestId,
        });
      }

      if (target.status === "VOIDED") {
        throw new TransactionAbortError({
          code: "CONFLICT",
          message: "This expense voucher has already been voided.",
          requestId: authResult.requestId,
        });
      }

      await tx
        .update(expenses)
        .set({
          status: "VOIDED",
          voidedAt: now,
          voidedBy: authResult.actor.userId,
          voidReason: data.voidReason,
          updatedAt: now,
        })
        .where(eq(expenses.id, target.id));

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "EXPENSE_VOIDED",
        entityType: "expense",
        entityId: String(target.id),
        beforeState: {
          id: target.id,
          voucherNo: target.voucherNo,
          title: target.title,
          category: target.category,
          amountPaise: Number(target.amountPaise),
          paymentMethod: target.paymentMethod,
          expenseDate: target.expenseDate,
          status: target.status,
        },
        afterState: {
          id: target.id,
          voucherNo: target.voucherNo,
          title: target.title,
          category: target.category,
          amountPaise: Number(target.amountPaise),
          paymentMethod: target.paymentMethod,
          expenseDate: target.expenseDate,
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
        voucherNo: target.voucherNo,
        status: "VOIDED" as const,
        voidedAt: now.toISOString(),
        voidedBy: authResult.actor.userId,
        voidReason: data.voidReason,
      };
    });

    safeRevalidatePath("/expenses");
    safeRevalidatePath("/dashboard");
    safeRevalidatePath("/reports");

    return ok(result, authResult.requestId);
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to void expense voucher. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 3. LIST EXPENSES (PAGINATED, STRICT IST HALF-OPEN BOUNDS, RBAC)
// ============================================================================

export async function listExpensesAction(input: unknown = {}): Promise<
  ActionResult<{
    items: ExpenseItemDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    totalPostedPaise: number;
    categories: string[];
    fundCategories: FundCategoryDto[];
  }>
> {
  const authResult = await requireSession(EXPENSE_READ_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = listExpensesSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid expense filter parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const conditions = [];

  if (data.category) {
    conditions.push(eq(expenses.category, data.category));
  }
  if (data.paymentMethod) {
    conditions.push(eq(expenses.paymentMethod, data.paymentMethod));
  }
  if (data.status) {
    conditions.push(eq(expenses.status, data.status));
  }
  if (data.fromDate) {
    conditions.push(gte(expenses.expenseDate, data.fromDate));
  }
  if (data.toDate) {
    // Strict IST half-open bound: expense_date < (toDate + 1 day)
    conditions.push(
      sql`${expenses.expenseDate} < (${data.toDate}::date + INTERVAL '1 day')`,
    );
  }
  if (data.query) {
    const likeTerm = `%${data.query}%`;
    const numericVoucher = /^\d+$/.test(data.query) ? Number(data.query) : null;
    const searchClauses = [
      ilike(expenses.title, likeTerm),
      ilike(expenses.category, likeTerm),
      ilike(expenses.referenceNo, likeTerm),
      ilike(expenses.description, likeTerm),
    ];
    if (numericVoucher !== null && Number.isSafeInteger(numericVoucher)) {
      searchClauses.push(eq(expenses.voucherNo, numericVoucher));
    }
    conditions.push(or(...searchClauses));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const postedConditions = [...conditions, eq(expenses.status, "POSTED")];
  const postedWhereClause = and(...postedConditions);
  const offset = (data.page - 1) * data.pageSize;

  try {
    const [countRows, sumRows, rows, categoryRows, activeFunds] =
      await Promise.all([
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(expenses)
          .where(whereClause),
        db
          .select({
            totalPaise: sql<string>`COALESCE(SUM(${expenses.amountPaise}), 0)::bigint::text`,
          })
          .from(expenses)
          .where(postedWhereClause),
        db
          .select({
            id: expenses.id,
            voucherNo: expenses.voucherNo,
            idempotencyKey: expenses.idempotencyKey,
            title: expenses.title,
            category: expenses.category,
            fundCategoryId: expenses.fundCategoryId,
            fundCategoryCode: fundCategories.code,
            fundNameEn: fundCategories.nameEn,
            fundNameMl: fundCategories.nameMl,
            amountPaise: expenses.amountPaise,
            paymentMethod: expenses.paymentMethod,
            referenceNo: expenses.referenceNo,
            expenseDate: expenses.expenseDate,
            billAttachmentKey: expenses.billAttachmentKey,
            description: expenses.description,
            status: expenses.status,
            recordedBy: expenses.recordedBy,
            recordedByName: users.name,
            voidedAt: expenses.voidedAt,
            voidedBy: expenses.voidedBy,
            voidReason: expenses.voidReason,
            createdAt: expenses.createdAt,
          })
          .from(expenses)
          .innerJoin(users, eq(expenses.recordedBy, users.id))
          .leftJoin(
            fundCategories,
            eq(expenses.fundCategoryId, fundCategories.id),
          )
          .where(whereClause)
          .orderBy(desc(expenses.expenseDate), desc(expenses.id))
          .limit(data.pageSize)
          .offset(offset),
        db
          .selectDistinct({ category: expenses.category })
          .from(expenses)
          .orderBy(asc(expenses.category)),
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
      ]);

    const totalCount = countRows[0]?.count ?? 0;
    const totalPostedPaise = Number(toBigIntValue(sumRows[0]?.totalPaise));

    const items: ExpenseItemDto[] = rows.map((row) => ({
      id: row.id,
      voucherNo: row.voucherNo,
      idempotencyKey: row.idempotencyKey,
      title: row.title,
      category: row.category,
      fundCategoryId: row.fundCategoryId,
      fundCategoryCode: row.fundCategoryCode ?? null,
      fundNameEn: row.fundNameEn ?? null,
      fundNameMl: row.fundNameMl ?? null,
      amountPaise: Number(row.amountPaise),
      paymentMethod: row.paymentMethod as LedgerPaymentMethod,
      referenceNo: row.referenceNo,
      expenseDate: row.expenseDate,
      billAttachmentKey: row.billAttachmentKey,
      description: row.description,
      status: row.status as LedgerStatusType,
      recordedBy: row.recordedBy,
      recordedByName: row.recordedByName,
      voidedAt: row.voidedAt ? toIsoString(row.voidedAt) : null,
      voidedBy: row.voidedBy,
      voidReason: row.voidReason,
      createdAt: toIsoString(row.createdAt),
    }));

    return ok(
      {
        items,
        totalCount,
        page: data.page,
        pageSize: data.pageSize,
        totalPages: Math.max(1, Math.ceil(totalCount / data.pageSize)),
        totalPostedPaise,
        categories: categoryRows.map((c) => c.category),
        fundCategories: activeFunds,
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load expenses ledger.",
      undefined,
      authResult.requestId,
    );
  }
}
