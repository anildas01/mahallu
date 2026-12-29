import { NextResponse } from "next/server";
import { buildSampleExcelTemplateBuffer } from "@/lib/excel-import";
import type { Role } from "@/lib/rbac";
import { err } from "@/lib/result";
import { requireSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMPORT_ALLOWED_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "TREASURER"];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
} as const;

export async function GET(): Promise<NextResponse> {
  const authResult = await requireSession(IMPORT_ALLOWED_ROLES);
  if (!authResult.ok) {
    const status = authResult.error.code === "UNAUTHORIZED" ? 401 : 403;
    return NextResponse.json(authResult, { status, headers: SECURITY_HEADERS });
  }

  try {
    const buffer = await buildSampleExcelTemplateBuffer();
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="mahallu-fund-import-template.xlsx"',
        "Content-Length": String(buffer.byteLength),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    return NextResponse.json(
      err(
        "INTERNAL_ERROR",
        "Unable to generate sample Excel template.",
        undefined,
        authResult.requestId,
      ),
      { status: 500, headers: SECURITY_HEADERS },
    );
  }
}
