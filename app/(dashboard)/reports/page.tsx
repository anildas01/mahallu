
import { Suspense } from "react";
import { getYearlyReport } from "@/actions/report.actions";
import { Loader2 } from "lucide-react";
import { ReportsClient } from "@/components/reports/ReportsClient";

export const dynamic = 'force-dynamic';

interface ReportsPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function ReportsPage(props: ReportsPageProps) {
  const searchParams = await props.searchParams;
  const year = typeof searchParams.year === 'string' ? searchParams.year : String(new Date().getFullYear());
  const report = await getYearlyReport(Number(year));

  return (
    <Suspense fallback={
      <div className="flex justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    }>
      <ReportsClient initialYear={Number(year)} report={report} />
    </Suspense>
  );
}
