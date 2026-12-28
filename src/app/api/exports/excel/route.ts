import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { PAYMENT_METHODS } from "@/db/schema";
import { getCurrentIstYearMonth, getMonthHalfOpenBounds } from "@/lib/dates";
import {
  buildAuditWorkbook,
  buildCashbookWorkbook,
  buildDuesWorkbook,
  buildMemberWorkbook,
} from "@/lib/excel-export";
import type { Role } from "@/lib/rbac";
import {
  computeCashbookSummary,
  computeDuesRegister,
  computeYearlyCashbook,
  fetchAuditLogs,
  fetchCashbookEntries,
  fetchMemberLedgerForExport,
  fetchOrganizationSettings,
  MONTH_LABELS_EN,
} from "@/lib/reporting-engine";
import { err, formatZodFieldErrors } from "@/lib/result";
import {
  getRequestClientIp,
  hashIp,
  insertAuditLog,
  requireSession,
} from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPORT_ALLOWED_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "AUDITOR",
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const excelQuerySchema = z
  .object({
    type: z.enum(["cashbook", "dues", "member", "audit"]),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    memberId: z.coerce.number().int().positive().optional(),
    wardNo: z
      .string()
      .trim()
      .max(32)
      .optional()
      .transform((v) => (v && v !== "ALL" ? v : undefined)),
    paymentMethod: z
      .enum(PAYMENT_METHODS)
      .optional()
      .or(z.literal("ALL").transform(() => undefined)),
    fundCategoryCode: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((v) => (v && v !== "ALL" ? v : undefined)),
    entityType: z
      .string()
      .trim()
      .max(60)
      .optional()
      .transform((v) => (v && v !== "ALL" ? v : undefined)),
    action: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    actorUserId: z
      .string()
      .trim()
      .max(120)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    fromDate: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined))
      .refine((v) => v === undefined || ISO_DATE_RE.test(v), {
        message: "fromDate must be YYYY-MM-DD.",
      }),
    toDate: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined))
      .refine((v) => v === undefined || ISO_DATE_RE.test(v), {
        message: "toDate must be YYYY-MM-DD.",
      }),
  })
  .superRefine((data, ctx) => {
    if (data.type === "member" && !data.memberId) {
      ctx.addIssue({
        code: "custom",
        path: ["memberId"],
        message: "memberId is required when type=member.",
      });
    }
    if (data.fromDate && data.toDate && data.fromDate > data.toDate) {
      ctx.addIssue({
        code: "custom",
        path: ["toDate"],
        message: "toDate must be on or after fromDate.",
      });
    }
  });

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
} as const;

function sanitizeAsciiFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "_");
}

function extractQueryObject(request: NextRequest): Record<string, string> {
  const searchParams =
    request.nextUrl?.searchParams ?? new URL(request.url).searchParams;
  const result: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    if (value.trim().length > 0) {
      result[key] = value;
    }
  }
  return result;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authResult = await requireSession(EXPORT_ALLOWED_ROLES);
  if (!authResult.ok) {
    const status = authResult.error.code === "UNAUTHORIZED" ? 401 : 403;
    return NextResponse.json(authResult, {
      status,
      headers: SECURITY_HEADERS,
    });
  }

  const parsed = excelQuerySchema.safeParse(extractQueryObject(request));
  if (!parsed.success) {
    return NextResponse.json(
      err(
        "VALIDATION_ERROR",
        "Invalid Excel export query parameters.",
        formatZodFieldErrors(parsed.error),
        authResult.requestId,
      ),
      { status: 400, headers: SECURITY_HEADERS },
    );
  }

  const query = parsed.data;

  // Audit log exports remain restricted to PRESIDENT_ADMIN, TREASURER, and AUDITOR
  if (query.type === "audit" && authResult.actor.role === "SECRETARY") {
    return NextResponse.json(
      err(
        "FORBIDDEN",
        "Insufficient role permissions to export audit logs.",
        undefined,
        authResult.requestId,
      ),
      { status: 403, headers: SECURITY_HEADERS },
    );
  }

  const currentYm = getCurrentIstYearMonth();
  const year = query.year ?? currentYm.year;
  const month = query.month;

  try {
    let buffer: Buffer;
    let filename: string;
    let entityId: string;

    const organization = await fetchOrganizationSettings();

    if (query.type === "cashbook") {
      if (month !== undefined) {
        const bounds = getMonthHalfOpenBounds(year, month);
        const [summary, entries] = await Promise.all([
          computeCashbookSummary({
            startDate: bounds.start,
            endDate: bounds.endExclusive,
            paymentMethod: query.paymentMethod,
            fundCategoryCode: query.fundCategoryCode,
          }),
          fetchCashbookEntries({
            startDate: bounds.start,
            endDate: bounds.endExclusive,
            paymentMethod: query.paymentMethod,
            fundCategoryCode: query.fundCategoryCode,
            limit: 2000,
          }),
        ]);
        const periodLabel = `${MONTH_LABELS_EN[month - 1]} ${year}`;
        buffer = await buildCashbookWorkbook({
          organization,
          periodLabel,
          summary,
          yearly: null,
          entries,
        });
        filename = `mahallu-cashbook-${year}-${String(month).padStart(2, "0")}.xlsx`;
        entityId = `excel:cashbook:${year}-${String(month).padStart(2, "0")}`;
      } else {
        const yearly = await computeYearlyCashbook({
          year,
          paymentMethod: query.paymentMethod,
          fundCategoryCode: query.fundCategoryCode,
        });
        const entries = await fetchCashbookEntries({
          startDate: yearly.startDate,
          endDate: yearly.endDate,
          paymentMethod: query.paymentMethod,
          fundCategoryCode: query.fundCategoryCode,
          limit: 2000,
        });
        buffer = await buildCashbookWorkbook({
          organization,
          periodLabel: `FY ${year}`,
          summary: yearly.annualSummary,
          yearly,
          entries,
        });
        filename = `mahallu-cashbook-${year}-yearly.xlsx`;
        entityId = `excel:cashbook:${year}`;
      }
    } else if (query.type === "dues") {
      const targetMonth = month ?? currentYm.month;
      const dues = await computeDuesRegister({
        year,
        month: targetMonth,
        wardNo: query.wardNo,
      });
      buffer = await buildDuesWorkbook({ organization, dues });
      const wardSuffix = query.wardNo ? `-ward-${query.wardNo}` : "";
      filename = `mahallu-dues-${year}-${String(targetMonth).padStart(2, "0")}${wardSuffix}.xlsx`;
      entityId = `excel:dues:${year}-${String(targetMonth).padStart(2, "0")}`;
    } else if (query.type === "member") {
      const ledger = await fetchMemberLedgerForExport(query.memberId!);
      if (!ledger) {
        return NextResponse.json(
          err(
            "NOT_FOUND",
            "Member record not found for export.",
            undefined,
            authResult.requestId,
          ),
          { status: 404, headers: SECURITY_HEADERS },
        );
      }
      buffer = await buildMemberWorkbook(ledger);
      filename = `mahallu-member-ledger-${ledger.member.memberCode ?? ledger.member.id}.xlsx`;
      entityId = `excel:member:${ledger.member.id}`;
    } else {
      const auditResult = await fetchAuditLogs({
        entityType: query.entityType,
        action: query.action,
        actorUserId: query.actorUserId,
        fromDate: query.fromDate,
        toDate: query.toDate,
        page: 1,
        pageSize: 100,
      });
      const filterDesc = [
        query.entityType ? `entity=${query.entityType}` : null,
        query.action ? `action=${query.action}` : null,
        query.actorUserId ? `actor=${query.actorUserId}` : null,
        query.fromDate ? `from=${query.fromDate}` : null,
        query.toDate ? `to=${query.toDate}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      buffer = await buildAuditWorkbook({
        organization,
        logs: auditResult.items,
        filtersLabel: filterDesc || "All recent entries (up to 100)",
      });
      filename = `mahallu-audit-log-${year}.xlsx`;
      entityId = `excel:audit:${query.fromDate ?? "recent"}`;
    }

    const safeFilename = sanitizeAsciiFilename(filename);
    const ipHash = hashIp(await getRequestClientIp());

    await insertAuditLog(db, {
      actorUserId: authResult.actor.userId,
      actorRole: authResult.actor.role,
      action: "EXPORT_GENERATED",
      entityType: "report",
      entityId,
      beforeState: null,
      afterState: {
        format: "xlsx",
        type: query.type,
        year,
        month: month ?? null,
        memberId: query.memberId ?? null,
        wardNo: query.wardNo ?? null,
        filename: safeFilename,
        bytes: buffer.byteLength,
      },
      requestId: authResult.requestId,
      ipHash,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Content-Length": String(buffer.byteLength),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    return NextResponse.json(
      err(
        "INTERNAL_ERROR",
        "Unable to generate Excel export.",
        undefined,
        authResult.requestId,
      ),
      { status: 500, headers: SECURITY_HEADERS },
    );
  }
}
