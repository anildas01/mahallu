"use server";

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { fundCategories, openingBalances, users } from "@/db/schema";
import {
  upsertOpeningBalanceSchema,
  type LedgerPaymentMethod,
  type OpeningBalanceDto,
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

const OPENING_BALANCE_WRITE_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "TREASURER",
];
const OPENING_BALANCE_READ_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "AUDITOR",
];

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

// ============================================================================
// 1. UPSERT OPENING BALANCE (PRESIDENT_ADMIN & TREASURER ONLY + AUDIT LOG)
// ============================================================================

export async function upsertOpeningBalanceAction(
  input: unknown,
): Promise<ActionResult<OpeningBalanceDto>> {
  const authResult = await requireSession(OPENING_BALANCE_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = upsertOpeningBalanceSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted opening balance fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const balanceBig = BigInt(data.balancePaise);

  try {
    const saved = await db.transaction(async (tx) => {
      let resolvedFund: {
        id: number;
        code: string;
        nameEn: string;
        nameMl: string;
      } | null = null;

      if (data.fundCategoryCode) {
        const fundRows = await tx
          .select({
            id: fundCategories.id,
            code: fundCategories.code,
            nameEn: fundCategories.nameEn,
            nameMl: fundCategories.nameMl,
            isActive: fundCategories.isActive,
          })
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
        resolvedFund = {
          id: fundRows[0].id,
          code: fundRows[0].code,
          nameEn: fundRows[0].nameEn,
          nameMl: fundRows[0].nameMl,
        };
      }

      const fundCondition = resolvedFund
        ? eq(openingBalances.fundCategoryId, resolvedFund.id)
        : isNull(openingBalances.fundCategoryId);

      // Lock existing anchor if present to capture exact beforeState cleanly
      const existingRows = await tx
        .select({
          id: openingBalances.id,
          asOfDate: openingBalances.asOfDate,
          paymentMethod: openingBalances.paymentMethod,
          fundCategoryId: openingBalances.fundCategoryId,
          balancePaise: openingBalances.balancePaise,
          notes: openingBalances.notes,
          createdBy: openingBalances.createdBy,
          createdAt: openingBalances.createdAt,
        })
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.asOfDate, data.asOfDate),
            eq(openingBalances.paymentMethod, data.paymentMethod),
            fundCondition,
          ),
        )
        .for("update");

      const existing = existingRows[0];
      let targetRow: {
        id: number;
        asOfDate: string;
        paymentMethod: string;
        fundCategoryId: number | null;
        balancePaise: bigint;
        notes: string | null;
        createdBy: string;
        createdAt: Date;
      };

      if (existing) {
        const [updated] = await tx
          .update(openingBalances)
          .set({
            balancePaise: balanceBig,
            notes: data.notes,
          })
          .where(eq(openingBalances.id, existing.id))
          .returning();
        targetRow = updated;
      } else {
        // Atomic upsert matching expression unique index uq_opening_balance_key
        const upsertResult = await tx.execute<{
          id: number;
          as_of_date: string;
          payment_method: string;
          fund_category_id: number | null;
          balance_paise: string;
          notes: string | null;
          created_by: string;
          created_at: Date | string;
        }>(sql`
          INSERT INTO opening_balances (
            as_of_date,
            payment_method,
            fund_category_id,
            balance_paise,
            notes,
            created_by
          )
          VALUES (
            ${data.asOfDate}::date,
            ${data.paymentMethod}::payment_method,
            ${resolvedFund ? resolvedFund.id : null}::smallint,
            ${balanceBig.toString()}::bigint,
            ${data.notes},
            ${authResult.actor.userId}
          )
          ON CONFLICT (as_of_date, payment_method, COALESCE(fund_category_id, 0))
          DO UPDATE SET
            balance_paise = EXCLUDED.balance_paise,
            notes = EXCLUDED.notes
          RETURNING
            id,
            as_of_date::text AS as_of_date,
            payment_method::text AS payment_method,
            fund_category_id,
            balance_paise::text AS balance_paise,
            notes,
            created_by,
            created_at
        `);

        const raw = upsertResult.rows[0];
        if (!raw) {
          throw new Error("Failed to upsert opening balance anchor.");
        }
        targetRow = {
          id: Number(raw.id),
          asOfDate: String(raw.as_of_date),
          paymentMethod: String(raw.payment_method),
          fundCategoryId:
            raw.fund_category_id !== null ? Number(raw.fund_category_id) : null,
          balancePaise: BigInt(raw.balance_paise),
          notes: raw.notes,
          createdBy: raw.created_by,
          createdAt:
            raw.created_at instanceof Date
              ? raw.created_at
              : new Date(raw.created_at),
        };
      }

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "OPENING_BALANCE_SET",
        entityType: "opening_balance",
        entityId: String(targetRow.id),
        beforeState: existing
          ? {
              id: existing.id,
              asOfDate: existing.asOfDate,
              paymentMethod: existing.paymentMethod,
              fundCategoryId: existing.fundCategoryId,
              balancePaise: Number(existing.balancePaise),
              notes: existing.notes,
            }
          : null,
        afterState: {
          id: targetRow.id,
          asOfDate: targetRow.asOfDate,
          paymentMethod: targetRow.paymentMethod,
          fundCategoryId: targetRow.fundCategoryId,
          balancePaise: Number(targetRow.balancePaise),
          notes: targetRow.notes,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      const creatorRows = await tx
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, targetRow.createdBy))
        .limit(1);

      return {
        id: targetRow.id,
        asOfDate: targetRow.asOfDate,
        paymentMethod: targetRow.paymentMethod as LedgerPaymentMethod,
        fundCategoryId: targetRow.fundCategoryId,
        fundCategoryCode: resolvedFund?.code ?? null,
        fundNameEn: resolvedFund?.nameEn ?? null,
        fundNameMl: resolvedFund?.nameMl ?? null,
        balancePaise: Number(targetRow.balancePaise),
        notes: targetRow.notes,
        createdBy: targetRow.createdBy,
        createdByName: creatorRows[0]?.name ?? authResult.actor.name,
        createdAt: toIsoString(targetRow.createdAt),
      } satisfies OpeningBalanceDto;
    });

    safeRevalidatePath("/expenses");
    safeRevalidatePath("/dashboard");
    safeRevalidatePath("/reports");

    return ok(saved, authResult.requestId);
  } catch (error) {
    if (error instanceof TransactionAbortError) {
      return { ok: false, error: error.actionError };
    }
    return err(
      "INTERNAL_ERROR",
      "Unable to save opening balance anchor. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}

// ============================================================================
// 2. LIST OPENING BALANCES
// ============================================================================

export async function listOpeningBalancesAction(): Promise<
  ActionResult<OpeningBalanceDto[]>
> {
  const authResult = await requireSession(OPENING_BALANCE_READ_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  try {
    const rows = await db
      .select({
        id: openingBalances.id,
        asOfDate: openingBalances.asOfDate,
        paymentMethod: openingBalances.paymentMethod,
        fundCategoryId: openingBalances.fundCategoryId,
        fundCategoryCode: fundCategories.code,
        fundNameEn: fundCategories.nameEn,
        fundNameMl: fundCategories.nameMl,
        balancePaise: openingBalances.balancePaise,
        notes: openingBalances.notes,
        createdBy: openingBalances.createdBy,
        createdByName: users.name,
        createdAt: openingBalances.createdAt,
      })
      .from(openingBalances)
      .innerJoin(users, eq(openingBalances.createdBy, users.id))
      .leftJoin(
        fundCategories,
        eq(openingBalances.fundCategoryId, fundCategories.id),
      )
      .orderBy(
        desc(openingBalances.asOfDate),
        asc(openingBalances.paymentMethod),
        asc(openingBalances.id),
      );

    const items: OpeningBalanceDto[] = rows.map((row) => ({
      id: row.id,
      asOfDate: row.asOfDate,
      paymentMethod: row.paymentMethod as LedgerPaymentMethod,
      fundCategoryId: row.fundCategoryId,
      fundCategoryCode: row.fundCategoryCode ?? null,
      fundNameEn: row.fundNameEn ?? null,
      fundNameMl: row.fundNameMl ?? null,
      balancePaise: Number(row.balancePaise),
      notes: row.notes,
      createdBy: row.createdBy,
      createdByName: row.createdByName,
      createdAt: toIsoString(row.createdAt),
    }));

    return ok(items, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load opening balance anchors.",
      undefined,
      authResult.requestId,
    );
  }
}
