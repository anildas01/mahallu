import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  columnMappingSchema,
  commitExcelImport,
  ImportUserError,
  MAX_IMPORT_FILE_BYTES,
  validateAndPlanExcelImport,
} from "@/lib/excel-import";
import {
  commitMatrixWorkbookImport,
  dryRunMatrixWorkbookImport,
} from "@/lib/matrix-workbook-import";
import type { Role } from "@/lib/rbac";
import { err, formatZodFieldErrors, ok } from "@/lib/result";
import { getRequestClientIp, hashIp, requireSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const IMPORT_ALLOWED_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "TREASURER"];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
} as const;

const flatMetaFields = {
  sheetName: z.string().trim().min(1, "Worksheet name is required.").max(120),
  mapping: columnMappingSchema,
  defaultJoinedDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Default joined date must be YYYY-MM-DD.")
    .optional(),
};

const executeMetaSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("dry_run"), ...flatMetaFields }),
  z.object({ mode: z.literal("commit"), ...flatMetaFields }),
  z.object({ mode: z.literal("matrix_dry_run") }),
  z.object({ mode: z.literal("matrix_commit") }),
]);

export async function POST(request: NextRequest): Promise<NextResponse> {
  const authResult = await requireSession(IMPORT_ALLOWED_ROLES);
  if (!authResult.ok) {
    const status = authResult.error.code === "UNAUTHORIZED" ? 401 : 403;
    return NextResponse.json(authResult, { status, headers: SECURITY_HEADERS });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawMeta = formData.get("meta");

    if (!(file instanceof File)) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Spreadsheet file is required.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "File must be non-empty and under 10 MB.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    if (typeof rawMeta !== "string") {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Import configuration metadata is missing.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawMeta);
    } catch {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Import configuration metadata is invalid JSON.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    const parsedMeta = executeMetaSchema.safeParse(parsedJson);
    if (!parsedMeta.success) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Invalid import mapping parameters.",
          formatZodFieldErrors(parsedMeta.error),
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const meta = parsedMeta.data;

    if (meta.mode === "matrix_dry_run") {
      const summary = await dryRunMatrixWorkbookImport(buffer);
      return NextResponse.json(
        ok({ mode: "matrix_dry_run" as const, summary }, authResult.requestId),
        { status: 200, headers: SECURITY_HEADERS },
      );
    }

    if (meta.mode === "matrix_commit") {
      const ipHash = hashIp(await getRequestClientIp());
      const summary = await commitMatrixWorkbookImport({
        buffer,
        filename: file.name,
        actor: authResult.actor,
        requestId: authResult.requestId,
        ipHash,
      });
      return NextResponse.json(
        ok({ mode: "matrix_commit" as const, summary }, authResult.requestId),
        { status: 200, headers: SECURITY_HEADERS },
      );
    }

    const { mode, sheetName, mapping, defaultJoinedDate } = meta;

    if (mode === "dry_run") {
      const plan = await validateAndPlanExcelImport({
        buffer,
        filename: file.name,
        sheetName,
        mapping,
        defaultJoinedDate,
      });

      return NextResponse.json(
        ok({ mode: "dry_run" as const, summary: plan.summary }, authResult.requestId),
        { status: 200, headers: SECURITY_HEADERS },
      );
    }

    const ipHash = hashIp(await getRequestClientIp());
    const commitSummary = await commitExcelImport({
      buffer,
      filename: file.name,
      sheetName,
      mapping,
      defaultJoinedDate,
      actor: authResult.actor,
      requestId: authResult.requestId,
      ipHash,
    });

    return NextResponse.json(
      ok({ mode: "commit" as const, summary: commitSummary }, authResult.requestId),
      { status: 200, headers: SECURITY_HEADERS },
    );
  } catch (error) {
    if (error instanceof ImportUserError) {
      return NextResponse.json(
        err("VALIDATION_ERROR", error.message, undefined, authResult.requestId),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }
    console.error(
      "[excel-import:execute] failed:",
      error instanceof Error ? error.name : "UnknownError",
    );
    return NextResponse.json(
      err(
        "INTERNAL_ERROR",
        "Unable to complete Excel import right now. Please verify the file and try again.",
        undefined,
        authResult.requestId,
      ),
      { status: 500, headers: SECURITY_HEADERS },
    );
  }
}
