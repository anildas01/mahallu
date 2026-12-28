import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import DashboardLoading from "@/app/(dashboard)/loading";
import { DashboardClient } from "@/components/reports/DashboardClient";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getCurrentIstYearMonth } from "@/lib/dates";
import { ALL_ROLES, canRolePerform } from "@/lib/rbac";
import {
  computeDashboardSummary,
  computeYearlyCashbook,
  fetchCashbookEntries,
} from "@/lib/reporting-engine";
import { requireSession, type AuthenticatedActor } from "@/lib/session";

export const metadata: Metadata = {
  title: "Dashboard",
};

interface DashboardPageProps {
  searchParams?: Promise<{
    year?: string;
    month?: string;
    wardNo?: string;
  }>;
}

async function DashboardDataSection({
  actor,
  year,
  month,
  wardNo,
}: {
  actor: AuthenticatedActor;
  year: number;
  month: number;
  wardNo: string | undefined;
}) {
  const canViewTreasuryCashbook = canRolePerform(
    actor.role,
    "reports.cashbook",
  );

  let summary: Awaited<ReturnType<typeof computeDashboardSummary>> | null = null;
  let initialYearlyMonths: NonNullable<
    Awaited<ReturnType<typeof computeYearlyCashbook>>
  >["months"] = [];
  let initialYearRecentEntries: Awaited<
    ReturnType<typeof fetchCashbookEntries>
  > = [];

  try {
    const [summaryData, yearly] = await Promise.all([
      computeDashboardSummary({
        year,
        month,
        actor,
        wardNo,
      }),
      canViewTreasuryCashbook
        ? computeYearlyCashbook({ year })
        : Promise.resolve(null),
    ]);

    summary = summaryData;
    initialYearlyMonths = yearly ? yearly.months : [];

    // Only fetch fallback recent entries across the year if the current month has none
    initialYearRecentEntries =
      summaryData.recentStream.length === 0 && yearly
        ? await fetchCashbookEntries({
            startDate: yearly.startDate,
            endDate: yearly.endDate,
            limit: 10,
          })
        : [];
  } catch {
    summary = null;
  }

  if (!summary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Unable to Load Dashboard</CardTitle>
          <CardDescription>
            Unable to load dashboard treasury summary.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Please refresh the page and try again.
        </CardContent>
      </Card>
    );
  }

  return (
    <DashboardClient
      initialData={summary}
      initialYearlyMonths={initialYearlyMonths}
      initialYearRecentEntries={initialYearRecentEntries}
      actor={{
        name: actor.name,
        role: actor.role,
        collectorCode: actor.collectorCode,
      }}
    />
  );
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    redirect("/login?next=/dashboard");
  }

  const params = searchParams ? await searchParams : {};
  const currentYm = getCurrentIstYearMonth();
  const parsedYear = Number(params.year);
  const parsedMonth = Number(params.month);

  const year =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : currentYm.year;
  const month =
    Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : currentYm.month;
  const wardNo = params.wardNo?.trim() || undefined;

  return (
    <Suspense
      key={`${year}-${month}-${wardNo ?? "all"}`}
      fallback={<DashboardLoading />}
    >
      <DashboardDataSection
        actor={authResult.actor}
        year={year}
        month={month}
        wardNo={wardNo}
      />
    </Suspense>
  );
}
