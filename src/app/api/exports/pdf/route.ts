import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { PAYMENT_METHODS } from "@/db/schema";
import { getCurrentIstYearMonth, getMonthHalfOpenBounds } from "@/lib/dates";
import {
  PdfRendererUnavailableError,
  renderPdfBuffer,
} from "@/lib/pdf-export";
import { ALL_ROLES, type Role } from "@/lib/rbac";
import {
  computeCashbookSummary,
  computeDuesRegister,
  computeYearlyCashbook,
  fetchCashbookEntries,
  fetchMemberLedgerForExport,
  fetchOrganizationSettings,
  fetchReceiptForExport,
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
export const maxDuration = 60;

const FULL_REPORT_EXPORT_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "AUDITOR",
];

const pdfQuerySchema = z
  .object({
    type: z.enum(["receipt", "cashbook", "dues", "member"]),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    memberId: z.coerce.number().int().positive().optional(),
    receiptId: z.coerce.number().int().positive().optional(),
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
    lang: z.enum(["en", "ml", "bilingual"]).optional().default("en"),
  })
  .superRefine((data, ctx) => {
    if (data.type === "receipt" && !data.receiptId) {
      ctx.addIssue({
        code: "custom",
        path: ["receiptId"],
        message: "receiptId is required when type=receipt.",
      });
    }
    if (data.type === "member" && !data.memberId) {
      ctx.addIssue({
        code: "custom",
        path: ["memberId"],
        message: "memberId is required when type=member.",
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
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    const status = authResult.error.code === "UNAUTHORIZED" ? 401 : 403;
    return NextResponse.json(authResult, {
      status,
      headers: SECURITY_HEADERS,
    });
  }

  const parsed = pdfQuerySchema.safeParse(extractQueryObject(request));
  if (!parsed.success) {
    return NextResponse.json(
      err(
        "VALIDATION_ERROR",
        "Invalid PDF export query parameters.",
        formatZodFieldErrors(parsed.error),
        authResult.requestId,
      ),
      { status: 400, headers: SECURITY_HEADERS },
    );
  }

  const query = parsed.data;
  const isCollector = authResult.actor.role === "COLLECTOR";

  // Collectors may export ONLY their own collected receipt PDFs;
  // full Cashbook, Dues Register, and Member Ledger exports remain restricted.
  if (
    isCollector &&
    query.type !== "receipt"
  ) {
    return NextResponse.json(
      err(
        "FORBIDDEN",
        "Collectors can only download PDFs for their own collected receipts.",
        undefined,
        authResult.requestId,
      ),
      { status: 403, headers: SECURITY_HEADERS },
    );
  }

  if (
    !isCollector &&
    !FULL_REPORT_EXPORT_ROLES.includes(authResult.actor.role)
  ) {
    return NextResponse.json(
      err(
        "FORBIDDEN",
        "Insufficient role permissions.",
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

    if (query.type === "receipt") {
      const receipt = await fetchReceiptForExport(query.receiptId!);
      if (!receipt) {
        return NextResponse.json(
          err(
            "NOT_FOUND",
            "Official receipt not found.",
            undefined,
            authResult.requestId,
          ),
          { status: 404, headers: SECURITY_HEADERS },
        );
      }
      if (isCollector && receipt.collector.id !== authResult.actor.userId) {
        return NextResponse.json(
          err(
            "FORBIDDEN",
            "Collectors can only download PDFs for receipts they collected.",
            undefined,
            authResult.requestId,
          ),
          { status: 403, headers: SECURITY_HEADERS },
        );
      }
      buffer = await renderPdfBuffer("receipt", receipt, query.lang);
      filename = `mahallu-receipt-${receipt.receiptNo ?? receipt.id}-${query.lang}.pdf`;
      entityId = `pdf:receipt:${receipt.id}`;
    } else if (query.type === "cashbook") {
      const organization = await fetchOrganizationSettings();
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
            limit: 200,
          }),
        ]);
        buffer = await renderPdfBuffer(
          "cashbook",
          {
            organization,
            periodLabel: `${MONTH_LABELS_EN[month - 1]} ${year}`,
            summary,
            yearly: null,
            entries,
          },
          query.lang,
        );
        filename = `mahallu-cashbook-${year}-${String(month).padStart(2, "0")}-${query.lang}.pdf`;
        entityId = `pdf:cashbook:${year}-${String(month).padStart(2, "0")}`;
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
          limit: 200,
        });
        buffer = await renderPdfBuffer(
          "cashbook",
          {
            organization,
            periodLabel: `FY ${year}`,
            summary: yearly.annualSummary,
            yearly,
            entries,
          },
          query.lang,
        );
        filename = `mahallu-cashbook-${year}-yearly-${query.lang}.pdf`;
        entityId = `pdf:cashbook:${year}`;
      }
    } else if (query.type === "dues") {
      const targetMonth = month ?? currentYm.month;
      const [organization, dues] = await Promise.all([
        fetchOrganizationSettings(),
        computeDuesRegister({
          year,
          month: targetMonth,
          wardNo: query.wardNo,
        }),
      ]);
      buffer = await renderPdfBuffer("dues", { organization, dues }, query.lang);
      const wardSuffix = query.wardNo ? `-ward-${query.wardNo}` : "";
      filename = `mahallu-dues-${year}-${String(targetMonth).padStart(2, "0")}${wardSuffix}-${query.lang}.pdf`;
      entityId = `pdf:dues:${year}-${String(targetMonth).padStart(2, "0")}`;
    } else {
      const ledger = await fetchMemberLedgerForExport(query.memberId!);
      if (!ledger) {
        return NextResponse.json(
          err(
            "NOT_FOUND",
            "Member record not found for PDF export.",
            undefined,
            authResult.requestId,
          ),
          { status: 404, headers: SECURITY_HEADERS },
        );
      }
      buffer = await renderPdfBuffer("member", ledger, query.lang);
      filename = `mahallu-member-ledger-${ledger.member.memberCode ?? ledger.member.id}-${query.lang}.pdf`;
      entityId = `pdf:member:${ledger.member.id}`;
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
        format: "pdf",
        type: query.type,
        lang: query.lang,
        year,
        month: month ?? null,
        memberId: query.memberId ?? null,
        receiptId: query.receiptId ?? null,
        filename: safeFilename,
        bytes: buffer.byteLength,
      },
      requestId: authResult.requestId,
      ipHash,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Content-Length": String(buffer.byteLength),
        ...SECURITY_HEADERS,
      },
    });
  } catch (error) {
    const errName = error instanceof Error ? error.name : "UnknownError";
    const errMsg = error instanceof Error ? error.message.slice(0, 240) : "unknown";
    console.error(`[pdf-export] type=${query.type} failed (${errName}): ${errMsg}`);

    if (error instanceof PdfRendererUnavailableError) {
      return NextResponse.json(
        err(
          "INTERNAL_ERROR",
          error.message,
          undefined,
          authResult.requestId,
        ),
        { status: 503, headers: SECURITY_HEADERS },
      );
    }
    return NextResponse.json(
      err(
        "INTERNAL_ERROR",
        "Unable to generate PDF export right now. You can use the Print / Save as PDF button as a fallback.",
        undefined,
        authResult.requestId,
      ),
      { status: 500, headers: SECURITY_HEADERS },
    );
  }
}
