import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDashboardSummaryAction } from "@/actions/report.actions";
import { DashboardClient } from "@/components/reports/DashboardClient";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getCurrentIstYearMonth } from "@/lib/dates";
import { ALL_ROLES } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Treasury Dashboard",
};

interface DashboardPageProps {
  searchParams?: Promise<{
    year?: string;
    month?: string;
    wardNo?: string;
  }>;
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

  const summaryResult = await getDashboardSummaryAction({
    year,
    month,
    wardNo,
  });

  if (!summaryResult.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Unable to Load Treasury Dashboard</CardTitle>
          <CardDescription>{summaryResult.error.message}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Please refresh the page or verify your database connection.
        </CardContent>
      </Card>
    );
  }

  return (
    <DashboardClient
      initialData={summaryResult.data}
      actor={{
        name: authResult.actor.name,
        role: authResult.actor.role,
        collectorCode: authResult.actor.collectorCode,
      }}
    />
  );
}
