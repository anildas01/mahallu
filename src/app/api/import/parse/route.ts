import { NextResponse, type NextRequest } from "next/server";
import {
  ImportUserError,
  MAX_IMPORT_FILE_BYTES,
  parseWorkbookForPreview,
} from "@/lib/excel-import";
import type { Role } from "@/lib/rbac";
import { err, ok } from "@/lib/result";
import { requireSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const IMPORT_ALLOWED_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "TREASURER"];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
} as const;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const authResult = await requireSession(IMPORT_ALLOWED_ROLES);
  if (!authResult.ok) {
    const status = authResult.error.code === "UNAUTHORIZED" ? 401 : 403;
    return NextResponse.json(authResult, { status, headers: SECURITY_HEADERS });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Please select an .xlsx or .csv file to upload.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "The uploaded file is empty.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "File exceeds the 10 MB maximum upload size.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".csv")) {
      return NextResponse.json(
        err(
          "VALIDATION_ERROR",
          "Only .xlsx and .csv files are supported.",
          undefined,
          authResult.requestId,
        ),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parseWorkbookForPreview(buffer, file.name);

    return NextResponse.json(ok(parsed, authResult.requestId), {
      status: 200,
      headers: SECURITY_HEADERS,
    });
  } catch (error) {
    if (error instanceof ImportUserError) {
      return NextResponse.json(
        err("VALIDATION_ERROR", error.message, undefined, authResult.requestId),
        { status: 400, headers: SECURITY_HEADERS },
      );
    }
    console.error("[excel-import:parse] failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json(
      err(
        "VALIDATION_ERROR",
        "Unable to parse the uploaded spreadsheet. Ensure it is a valid .xlsx or .csv file.",
        undefined,
        authResult.requestId,
      ),
      { status: 400, headers: SECURITY_HEADERS },
    );
  }
}
