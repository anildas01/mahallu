import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import {
  getCashbookReportAction,
  getDuesRegisterAction,
} from "@/actions/report.actions";
import { ReportsClient } from "@/components/reports/ReportsClient";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { db } from "@/db";
import { households } from "@/db/schema";
import { getCurrentIstYearMonth } from "@/lib/dates";
import { ALL_ROLES, canRolePerform } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Financial Reports & Exports",
};

export default async function ReportsPage() {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    redirect("/login?next=/reports");
  }

  const { actor } = authResult;
  const canViewTreasuryCashbook = canRolePerform(actor.role, "reports.cashbook");
  const canExport = canRolePerform(actor.role, "reports.export");
  const currentYm = getCurrentIstYearMonth();

  const [yearlyResult, monthlyResult, duesResult, wardRows] = await Promise.all([
    canViewTreasuryCashbook
      ? getCashbookReportAction({
          mode: "yearly",
          year: currentYm.year,
          includeEntries: true,
        })
      : Promise.resolve(null),
    canViewTreasuryCashbook
      ? getCashbookReportAction({
          mode: "monthly",
          year: currentYm.year,
          month: currentYm.month,
          includeEntries: true,
        })
      : Promise.resolve(null),
    getDuesRegisterAction({
      year: currentYm.year,
      month: currentYm.month,
    }),
    db
      .selectDistinct({ wardNo: households.wardNo })
      .from(households)
      .where(eq(households.isArchived, false)),
  ]);

  if (!duesResult.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Unable to Load Reports</CardTitle>
          <CardDescription>{duesResult.error.message}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Please refresh or try again shortly.
        </CardContent>
      </Card>
    );
  }

  const availableWards = wardRows
    .map((w) => w.wardNo?.trim())
    .filter((w): w is string => Boolean(w && w.length > 0))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

  return (
    <ReportsClient
      initialYear={currentYm.year}
      initialMonth={currentYm.month}
      canViewTreasuryCashbook={canViewTreasuryCashbook}
      canExport={canExport}
      availableWards={availableWards}
      initialYearlyReport={yearlyResult && yearlyResult.ok ? yearlyResult.data : null}
      initialMonthlyReport={monthlyResult && monthlyResult.ok ? monthlyResult.data : null}
      initialDuesReport={duesResult.data}
    />
  );
}
