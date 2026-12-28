"use server";

import { z } from "zod";
import { PAYMENT_METHODS } from "@/db/schema";
import { getCurrentIstYearMonth, getMonthHalfOpenBounds } from "@/lib/dates";
import { ALL_ROLES, type Role } from "@/lib/rbac";
import {
  computeCashbookSummary,
  computeDashboardSummary,
  computeDuesRegister,
  computeYearlyCashbook,
  fetchAuditLogs,
  fetchCashbookEntries,
  fetchOrganizationSettings,
  fetchReceiptForExport,
  type AuditLogListResult,
  type CashbookEntryRow,
  type CashbookSummary,
  type DashboardSummaryReport,
  type DuesRegisterReport,
  type OrganizationSettingsDto,
  type ReceiptExportData,
  type YearlyCashbookReport,
} from "@/lib/reporting-engine";
import {
  err,
  formatZodFieldErrors,
  ok,
  type ActionResult,
} from "@/lib/result";
import { requireSession } from "@/lib/session";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const CASHBOOK_ALLOWED_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "AUDITOR",
];

const AUDIT_ALLOWED_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "TREASURER",
  "AUDITOR",
];

const optionalWardSchema = z
  .string()
  .trim()
  .max(32, "Ward number must be at most 32 characters.")
  .optional()
  .transform((val) => (val && val.length > 0 && val !== "ALL" ? val : undefined));

const dashboardInputSchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    wardNo: optionalWardSchema,
  })
  .optional();

const cashbookInputSchema = z
  .object({
    mode: z.enum(["monthly", "yearly"]).optional(),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    paymentMethod: z
      .enum(PAYMENT_METHODS)
      .optional()
      .or(z.literal("ALL").transform(() => undefined)),
    fundCategoryCode: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((val) =>
        val && val.length > 0 && val !== "ALL" ? val : undefined,
      ),
    includeEntries: z.boolean().optional().default(true),
  })
  .optional();

const duesInputSchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    wardNo: optionalWardSchema,
  })
  .optional();

const auditInputSchema = z
  .object({
    entityType: z
      .string()
      .trim()
      .max(60)
      .optional()
      .transform((val) =>
        val && val.length > 0 && val !== "ALL" ? val : undefined,
      ),
    action: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    actorUserId: z
      .string()
      .trim()
      .max(120)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    fromDate: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .refine((val) => val === undefined || ISO_DATE_RE.test(val), {
        message: "From date must be in YYYY-MM-DD format.",
      }),
    toDate: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .refine((val) => val === undefined || ISO_DATE_RE.test(val), {
        message: "To date must be in YYYY-MM-DD format.",
      }),
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1, "Page size must be at least 1.")
      .max(100, "Page size must not exceed 100.")
      .optional()
      .default(25),
  })
  .refine(
    (data) =>
      !data.fromDate || !data.toDate || data.fromDate <= data.toDate,
    {
      path: ["toDate"],
      message: "To date must be on or after From date.",
    },
  )
  .optional();

const receiptViewInputSchema = z.object({
  receiptId: z.coerce.number().int().positive("Valid receipt ID is required."),
});

export interface CashbookReportDto {
  mode: "monthly" | "yearly";
  year: number;
  month: number | null;
  summary: CashbookSummary;
  yearly: YearlyCashbookReport | null;
  entries: CashbookEntryRow[];
  organization: OrganizationSettingsDto;
}

export async function getDashboardSummaryAction(
  input?: unknown,
): Promise<ActionResult<DashboardSummaryReport>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = dashboardInputSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid dashboard filter parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const currentYm = getCurrentIstYearMonth();
  const year = parsed.data?.year ?? currentYm.year;
  const month = parsed.data?.month ?? currentYm.month;
  const wardNo = parsed.data?.wardNo;

  try {
    const summary = await computeDashboardSummary({
      year,
      month,
      actor: authResult.actor,
      wardNo,
    });
    return ok(summary, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load dashboard treasury summary.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function getCashbookReportAction(
  input?: unknown,
): Promise<ActionResult<CashbookReportDto>> {
  const authResult = await requireSession(CASHBOOK_ALLOWED_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = cashbookInputSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid cashbook report filters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const currentYm = getCurrentIstYearMonth();
  const year = parsed.data?.year ?? currentYm.year;
  const resolvedMode: "monthly" | "yearly" =
    parsed.data?.mode ?? (parsed.data?.month ? "monthly" : "yearly");
  const month =
    resolvedMode === "monthly" ? (parsed.data?.month ?? currentYm.month) : null;
  const paymentMethod = parsed.data?.paymentMethod;
  const fundCategoryCode = parsed.data?.fundCategoryCode;
  const includeEntries = parsed.data?.includeEntries ?? true;

  try {
    const organization = await fetchOrganizationSettings();

    if (resolvedMode === "yearly") {
      const yearly = await computeYearlyCashbook({
        year,
        paymentMethod,
        fundCategoryCode,
      });
      const entries = includeEntries
        ? await fetchCashbookEntries({
            startDate: yearly.startDate,
            endDate: yearly.endDate,
            paymentMethod,
            fundCategoryCode,
            limit: 500,
          })
        : [];

      return ok(
        {
          mode: "yearly",
          year,
          month: null,
          summary: yearly.annualSummary,
          yearly,
          entries,
          organization,
        },
        authResult.requestId,
      );
    }

    const bounds = getMonthHalfOpenBounds(year, month!);
    const [summary, entries] = await Promise.all([
      computeCashbookSummary({
        startDate: bounds.start,
        endDate: bounds.endExclusive,
        paymentMethod,
        fundCategoryCode,
      }),
      includeEntries
        ? fetchCashbookEntries({
            startDate: bounds.start,
            endDate: bounds.endExclusive,
            paymentMethod,
            fundCategoryCode,
            limit: 500,
          })
        : Promise.resolve([]),
    ]);

    return ok(
      {
        mode: "monthly",
        year,
        month,
        summary,
        yearly: null,
        entries,
        organization,
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to generate cashbook report.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function getDuesRegisterAction(
  input?: unknown,
): Promise<ActionResult<DuesRegisterReport>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = duesInputSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid dues register filters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const currentYm = getCurrentIstYearMonth();
  const year = parsed.data?.year ?? currentYm.year;
  const month = parsed.data?.month ?? currentYm.month;
  const wardNo = parsed.data?.wardNo;

  try {
    const dues = await computeDuesRegister({ year, month, wardNo });
    return ok(dues, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to compute monthly vari dues register.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function listAuditLogsAction(
  input?: unknown,
): Promise<ActionResult<AuditLogListResult>> {
  const authResult = await requireSession(AUDIT_ALLOWED_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = auditInputSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid audit log filter parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  try {
    const data = await fetchAuditLogs({
      entityType: parsed.data?.entityType,
      action: parsed.data?.action,
      actorUserId: parsed.data?.actorUserId,
      fromDate: parsed.data?.fromDate,
      toDate: parsed.data?.toDate,
      page: parsed.data?.page ?? 1,
      pageSize: parsed.data?.pageSize ?? 25,
    });
    return ok(data, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load audit log entries.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function getReceiptForOfficialViewAction(
  input: unknown,
): Promise<ActionResult<ReceiptExportData>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = receiptViewInputSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid receipt identifier.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  try {
    const receipt = await fetchReceiptForExport(parsed.data.receiptId);
    if (!receipt) {
      return err(
        "NOT_FOUND",
        "Official receipt not found.",
        undefined,
        authResult.requestId,
      );
    }
    if (
      authResult.actor.role === "COLLECTOR" &&
      (receipt.collectorId ?? receipt.collector.id) !==
        authResult.actor.userId
    ) {
      return err(
        "FORBIDDEN",
        "Collectors can only view receipts they collected.",
        undefined,
        authResult.requestId,
      );
    }
    return ok(receipt, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load official receipt.",
      undefined,
      authResult.requestId,
    );
  }
}
