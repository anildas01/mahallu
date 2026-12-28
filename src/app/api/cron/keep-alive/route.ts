import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getPool } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return false;
  }

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const headerBuf = Buffer.from(header, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  if (headerBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(headerBuf, expectedBuf);
}

/**
 * Scheduled Supabase PostgreSQL Keep-Alive Endpoint.
 * Runs automatically via Vercel Schedules (every 6 hours) to keep Free-tier
 * Supabase databases active and prevent 7-day inactivity auto-pausing.
 *
 * Protected by constant-time `CRON_SECRET` Bearer verification.
 */
export async function GET(request: Request): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const startedAt = Date.now();
  try {
    const pool = getPool();
    const health = await pool.query<{
      alive: number;
      schema_ready: boolean;
    }>(
      `SELECT 1 AS alive, (to_regclass('public.fund_categories') IS NOT NULL) AS schema_ready`,
    );

    const row = health.rows[0];
    const schemaReady = Boolean(row?.schema_ready);
    let categoriesCount: number | null = null;

    if (schemaReady) {
      const catResult = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM fund_categories`,
      );
      categoriesCount = catResult.rows[0]?.count ?? 0;
    }

    return NextResponse.json(
      {
        ok: true,
        db: "active",
        schemaReady,
        categoriesCount,
        latencyMs: Date.now() - startedAt,
        checkedAt: new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code ?? "DB_ERROR")
        : "DB_ERROR";

    console.error("[keep-alive] Database ping failed:", code);

    return NextResponse.json(
      {
        ok: false,
        db: "unreachable",
        code,
        latencyMs: Date.now() - startedAt,
        checkedAt: new Date().toISOString(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
