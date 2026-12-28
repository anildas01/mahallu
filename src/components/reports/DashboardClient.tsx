"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  Download,
  Eye,
  FileBarChart2,
  HandCoins,
  Landmark,
  Loader2,
  Plus,
  ReceiptText,
  Settings2,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  getCashbookReportAction,
  getDashboardSummaryAction,
} from "@/actions/report.actions";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PaymentMethod } from "@/db/schema";
import { formatDateIst } from "@/lib/dates";
import { formatRupeesIn, t } from "@/lib/i18n";
import { canRolePerform, type Role } from "@/lib/rbac";
import type {
  CashbookEntryRow,
  DashboardSummaryReport,
  YearlyCashbookMonthRow,
} from "@/lib/reporting-engine";
import { cn } from "@/lib/utils";

const MONTHS = [
  { value: 1, shortEn: "Jan", en: "January", ml: "ജനുവരി", shortMl: "ജനു" },
  { value: 2, shortEn: "Feb", en: "February", ml: "ഫെബ്രുവരി", shortMl: "ഫെബ്" },
  { value: 3, shortEn: "Mar", en: "March", ml: "മാർച്ച്", shortMl: "മാർ" },
  { value: 4, shortEn: "Apr", en: "April", ml: "ഏപ്രിൽ", shortMl: "ഏപ്രി" },
  { value: 5, shortEn: "May", en: "May", ml: "മേയ്", shortMl: "മേയ്" },
  { value: 6, shortEn: "Jun", en: "June", ml: "ജൂൺ", shortMl: "ജൂൺ" },
  { value: 7, shortEn: "Jul", en: "July", ml: "ജൂലൈ", shortMl: "ജൂലൈ" },
  { value: 8, shortEn: "Aug", en: "August", ml: "ഓഗസ്റ്റ്", shortMl: "ഓഗ" },
  { value: 9, shortEn: "Sep", en: "September", ml: "സെപ്റ്റംബർ", shortMl: "സെപ്" },
  { value: 10, shortEn: "Oct", en: "October", ml: "ഒക്ടോബർ", shortMl: "ഒക്ടോ" },
  { value: 11, shortEn: "Nov", en: "November", ml: "നവംബർ", shortMl: "നവം" },
  { value: 12, shortEn: "Dec", en: "December", ml: "ഡിസംബർ", shortMl: "ഡിസം" },
] as const;

const PAYMENT_ORDER: readonly PaymentMethod[] = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
];

const PAYMENT_META: Record<
  PaymentMethod,
  { en: string; ml: string; barClass: string; dotClass: string }
> = {
  CASH: {
    en: "Cash",
    ml: "ക്യാഷ്",
    barClass: "bg-emerald-600 dark:bg-emerald-500",
    dotClass: "bg-emerald-600 dark:bg-emerald-500",
  },
  UPI: {
    en: "UPI / GPay",
    ml: "യുപിഐ",
    barClass: "bg-sky-600 dark:bg-sky-400",
    dotClass: "bg-sky-600 dark:bg-sky-400",
  },
  BANK_TRANSFER: {
    en: "Bank Transfer",
    ml: "ബാങ്ക്",
    barClass: "bg-amber-600 dark:bg-amber-400",
    dotClass: "bg-amber-600 dark:bg-amber-400",
  },
  CHEQUE: {
    en: "Cheque",
    ml: "ചെക്ക്",
    barClass: "bg-slate-500 dark:bg-slate-400",
    dotClass: "bg-slate-500 dark:bg-slate-400",
  },
};

function getAvatarInitials(name: string): string {
  // Prefer person name inside parentheses if present (e.g. "Demo Member 01 (Ameen)" -> "AM")
  const parenMatch = name.match(/\(([^)]+)\)/);
  if (parenMatch?.[1]) {
    const inner = parenMatch[1].trim();
    if (inner.length >= 2) {
      const innerParts = inner.split(/\s+/).filter(Boolean);
      if (innerParts.length >= 2) {
        return `${innerParts[0][0] ?? ""}${innerParts[innerParts.length - 1][0] ?? ""}`.toUpperCase();
      }
      return inner.slice(0, 2).toUpperCase();
    }
  }
  const cleaned = name.replace(/\(.*?\)/g, "").trim();
  const parts = cleaned
    .split(/\s+/)
    .filter(
      (token) =>
        token.length > 0 &&
        !/^\d+$/.test(token) &&
        token.toLowerCase() !== "demo",
    );
  if (parts.length === 0) return "MF";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function isPlaceholderName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.startsWith("[") && trimmed.endsWith("]");
}

interface DashboardClientProps {
  initialData: DashboardSummaryReport;
  initialYearlyMonths?: YearlyCashbookMonthRow[];
  initialYearRecentEntries?: CashbookEntryRow[];
  actor: {
    name: string;
    role: Role;
    collectorCode: string | null;
  };
}

export function DashboardClient({
  initialData,
  initialYearlyMonths = [],
  initialYearRecentEntries = [],
  actor,
}: DashboardClientProps) {
  const { locale } = usePreferences();
  const [data, setData] = useState<DashboardSummaryReport>(initialData);
  const [yearlyMonths, setYearlyMonths] =
    useState<YearlyCashbookMonthRow[]>(initialYearlyMonths);
  const [yearRecentEntries, setYearRecentEntries] = useState<
    CashbookEntryRow[]
  >(initialYearRecentEntries);
  const [year, setYear] = useState<number>(initialData.year);
  const [month, setMonth] = useState<number>(initialData.month);
  const [wardNo, setWardNo] = useState<string>(initialData.wardNo ?? "ALL");
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const isCollector = data.scope === "COLLECTOR";
  const canEditOrg = canRolePerform(actor.role, "orgSettings.update");
  const canCollect = canRolePerform(actor.role, "receipts.create");
  const currentMonthMeta = MONTHS[data.month - 1] ?? MONTHS[0];
  const yearOptions = Array.from({ length: 7 }, (_, i) => initialData.year - 4 + i);

  function loadPeriod(nextYear: number, nextMonth: number, nextWard: string) {
    const yearChanged = nextYear !== year;
    setYear(nextYear);
    setMonth(nextMonth);
    setWardNo(nextWard);

    startTransition(async () => {
      const [summaryRes, yearlyRes] = await Promise.all([
        getDashboardSummaryAction({
          year: nextYear,
          month: nextMonth,
          wardNo: nextWard === "ALL" ? undefined : nextWard,
        }),
        !isCollector && yearChanged
          ? getCashbookReportAction({
              mode: "yearly",
              year: nextYear,
              includeEntries: true,
            })
          : Promise.resolve(null),
      ]);

      if (!summaryRes.ok) {
        toast.error(summaryRes.error.message);
        return;
      }
      setData(summaryRes.data);

      if (yearlyRes && yearlyRes.ok) {
        if (yearlyRes.data.yearly) {
          setYearlyMonths(yearlyRes.data.yearly.months);
        }
        setYearRecentEntries(yearlyRes.data.entries.slice(0, 10));
      }
    });
  }

  // Payment Mode split uses monthly inflows when available; otherwise displays current treasury pool balances
  const periodInflows = data.cashbook.periodInflowsPaise;
  const usePoolBasis = !isCollector && periodInflows === 0;
  const splitRows = useMemo(() => {
    const items = PAYMENT_ORDER.map((method) => {
      const row = data.cashbook.byPaymentMethod[method];
      const value = usePoolBasis ? Math.max(0, row.closingBalancePaise) : row.inflowsPaise;
      return {
        method,
        value,
        inflows: row.inflowsPaise,
        outflows: row.outflowsPaise,
        closing: row.closingBalancePaise,
        count: row.receiptCount,
      };
    });
    const total = items.reduce((sum, item) => sum + item.value, 0);
    return {
      total,
      items: items.map((item) => ({
        ...item,
        percent: total > 0 ? Math.round((item.value / total) * 100) : 0,
      })),
    };
  }, [data.cashbook.byPaymentMethod, usePoolBasis]);

  // 12-Month Income vs Expenses chart scaling
  const chartData = useMemo(() => {
    const mapByMonth = new Map<number, YearlyCashbookMonthRow>();
    for (const bucket of yearlyMonths) {
      mapByMonth.set(bucket.month, bucket);
    }

    const bars = MONTHS.map((m) => {
      const bucket = mapByMonth.get(m.value);
      const inflow = bucket?.inflowsPaise ?? 0;
      const outflow = bucket?.outflowsPaise ?? 0;
      return {
        month: m.value,
        shortLabel: locale === "ml" ? m.shortMl : m.shortEn,
        fullLabel: locale === "ml" ? m.ml : m.en,
        inflow,
        outflow,
        receiptCount: bucket?.receiptCount ?? 0,
        expenseCount: bucket?.expenseCount ?? 0,
      };
    });

    const maxVal = bars.reduce(
      (max, b) => Math.max(max, b.inflow, b.outflow),
      0,
    );
    const totalYearInflows = bars.reduce((sum, b) => sum + b.inflow, 0);
    const totalYearOutflows = bars.reduce((sum, b) => sum + b.outflow, 0);
    const latestActiveMonth = [...bars]
      .reverse()
      .find((b) => b.inflow > 0 || b.outflow > 0)?.month ?? null;

    return {
      bars,
      maxVal,
      totalYearInflows,
      totalYearOutflows,
      latestActiveMonth,
    };
  }, [yearlyMonths, locale]);

  const activeBar =
    chartData.bars.find((b) => b.month === (hoveredMonth ?? data.month)) ??
    chartData.bars[data.month - 1];

  // Recent activity rows: prefer selected month's entries; if empty, display latest entries from selected year with clear context badge
  const showingYearFallback =
    !isCollector &&
    data.recentStream.length === 0 &&
    yearRecentEntries.length > 0;
  const visibleEntries = showingYearFallback
    ? yearRecentEntries
    : data.recentStream;

  const hasOrgPlaceholder = isPlaceholderName(data.organization.mahalluNameEn);
  const headingTitle = isCollector
    ? t(locale, "dashboard.collectorTitle")
    : hasOrgPlaceholder
      ? locale === "ml"
        ? "മഹല്ല് ട്രഷറി അവലോകനം"
        : "Mahallu Treasury Overview"
      : locale === "ml"
        ? data.organization.mahalluNameMl
        : data.organization.mahalluNameEn;

  const headingSubtitle = isCollector
    ? locale === "ml"
      ? `${currentMonthMeta.ml} ${data.year} — എന്റെ പിരിവും വാർഡ് കുടിശ്ശികയും`
      : `${currentMonthMeta.en} ${data.year} — Personal collections & ward dues`
    : locale === "ml"
      ? `${currentMonthMeta.ml} ${data.year} — പ്രതിമാസ വരി, ഫണ്ടുകൾ, ക്യാഷ്ബുക്ക് സംഗ്രഹം`
      : `${currentMonthMeta.en} ${data.year} — Monthly vari, special funds, and treasury balances`;

  return (
    <div className="motion-fade-up space-y-6">
      {/* Executive Page Header & Period Filter Controls */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
              {headingTitle}
            </h1>
            {hasOrgPlaceholder && canEditOrg && !isCollector && (
              <Link
                href="/settings/organization"
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <Settings2 className="size-3" aria-hidden="true" />
                <span>
                  {locale === "ml"
                    ? "മഹല്ല് പേര് ചേർക്കുക"
                    : "Set Mahallu Name"}
                </span>
              </Link>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{headingSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[138px]">
            <Select
              value={String(month)}
              onValueChange={(v) => loadPeriod(year, Number(v), wardNo)}
            >
              <SelectTrigger
                aria-label="Select month"
                className="h-9 bg-card text-xs font-medium"
              >
                <SelectValue placeholder="Month" />
              </SelectTrigger>
              <SelectContent>
                {MONTHS.map((m) => (
                  <SelectItem key={m.value} value={String(m.value)}>
                    {locale === "ml" ? m.ml : m.en}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-[96px]">
            <Select
              value={String(year)}
              onValueChange={(v) => loadPeriod(Number(v), month, wardNo)}
            >
              <SelectTrigger
                aria-label="Select year"
                className="h-9 bg-card text-xs font-medium tabular-nums"
              >
                <SelectValue placeholder="Year" />
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {data.availableWards.length > 0 && (
            <div className="w-[116px]">
              <Select
                value={wardNo}
                onValueChange={(v) => loadPeriod(year, month, v)}
              >
                <SelectTrigger
                  aria-label="Filter dues by ward"
                  className="h-9 bg-card text-xs font-medium"
                >
                  <SelectValue placeholder={t(locale, "common.ward")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    {t(locale, "common.allWards")}
                  </SelectItem>
                  {data.availableWards.map((w) => (
                    <SelectItem key={w} value={w}>
                      {t(locale, "common.ward")} {w}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {isPending && (
            <Loader2
              className="size-4 animate-spin text-primary"
              aria-label="Refreshing dashboard"
            />
          )}
        </div>
      </section>

      {/* Top Row: 4 Refined KPI Cards */}
      {isCollector ? (
        <section
          aria-label="Collector monthly collection summary"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.myCollections")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <HandCoins className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
                {formatRupeesIn(data.cashbook.periodInflowsPaise, true)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.cashbook.receiptCount}{" "}
                {locale === "ml" ? "രസീതുകൾ" : "receipts"} ·{" "}
                {locale === "ml" ? currentMonthMeta.ml : currentMonthMeta.en}
              </p>
            </CardContent>
          </Card>

          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.myCashHandIn")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <Banknote className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
                {formatRupeesIn(
                  data.cashbook.byPaymentMethod.CASH.inflowsPaise,
                  true,
                )}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.cashbook.byPaymentMethod.CASH.receiptCount}{" "}
                {locale === "ml" ? "ക്യാഷ് രസീതുകൾ" : "cash receipts"}
              </p>
            </CardContent>
          </Card>

          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.myUpiDigital")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400">
                  <Smartphone className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
                {formatRupeesIn(
                  data.cashbook.byPaymentMethod.UPI.inflowsPaise +
                    data.cashbook.byPaymentMethod.BANK_TRANSFER.inflowsPaise +
                    data.cashbook.byPaymentMethod.CHEQUE.inflowsPaise,
                  true,
                )}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                UPI:{" "}
                {formatRupeesIn(
                  data.cashbook.byPaymentMethod.UPI.inflowsPaise,
                )}
              </p>
            </CardContent>
          </Card>

          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.pendingVari")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                  <ReceiptText className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-warning">
                {formatRupeesIn(data.dues.totalPendingPaise, true)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.dues.unpaidCount} unpaid · {data.dues.partialCount}{" "}
                partial · {data.dues.paidCount} paid
              </p>
            </CardContent>
          </Card>
        </section>
      ) : (
        <section
          aria-label="Treasury key financial metrics"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {/* KPI 1: Monthly Collected */}
          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.monthlyCollected")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <ArrowDownLeft className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
                {formatRupeesIn(data.cashbook.periodInflowsPaise, true)}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {data.cashbook.receiptCount}{" "}
                  {locale === "ml" ? "രസീതുകൾ" : "receipts"}
                </span>
                {chartData.totalYearInflows > 0 && (
                  <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {data.year}: {formatRupeesIn(chartData.totalYearInflows)}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* KPI 2: Monthly Expenses */}
          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.monthlyExpenses")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400">
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
                {formatRupeesIn(data.cashbook.periodOutflowsPaise, true)}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {data.cashbook.expenseCount}{" "}
                  {locale === "ml" ? "വൗച്ചറുകൾ" : "vouchers"}
                </span>
                {chartData.totalYearOutflows > 0 && (
                  <span className="tabular-nums font-medium text-rose-700 dark:text-rose-400">
                    {data.year}: {formatRupeesIn(chartData.totalYearOutflows)}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* KPI 3: Net Treasury Balance */}
          <Card className="motion-card relative gap-3 overflow-hidden border-emerald-200/80 py-4 dark:border-emerald-900/60">
            <div
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1 bg-primary"
            />
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-emerald-800 uppercase dark:text-emerald-300">
                  {t(locale, "dashboard.netTreasuryBalance")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
                  <Wallet className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-primary">
                {formatRupeesIn(data.cashbook.closingBalancePaise, true)}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Landmark className="size-3" aria-hidden="true" />
                  {locale === "ml" ? "പ്രാരംഭം" : "Opening"}
                </span>
                <span className="tabular-nums font-medium text-foreground">
                  {formatRupeesIn(data.cashbook.openingBalancePaise)}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* KPI 4: Pending Vari */}
          <Card className="motion-card gap-3 py-4">
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "dashboard.pendingVari")}
                </span>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                  <AlertCircle className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="tabular-nums text-2xl font-bold tracking-tight text-warning">
                {formatRupeesIn(data.dues.totalPendingPaise, true)}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span>
                  {data.dues.unpaidCount}{" "}
                  {locale === "ml" ? "അടക്കാത്തവർ" : "unpaid"} ·{" "}
                  {data.dues.partialCount}{" "}
                  {locale === "ml" ? "ഭാഗികം" : "partial"}
                </span>
                <Link
                  href="/reports"
                  className="font-medium text-primary hover:underline"
                >
                  {locale === "ml" ? "കാണുക" : "Dues"}
                </Link>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Middle Row: Monthly Income vs. Expenses Bar Chart + Payment Mode Split & Fund Breakdown */}
      <section className="grid gap-6 lg:grid-cols-12">
        {/* Left Column (7/12): Visual Monthly Income vs Expenses Bar Chart */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base font-semibold">
                {isCollector
                  ? t(locale, "dashboard.modeSplitCollector")
                  : t(locale, "dashboard.incomeVsExpenses")}
              </CardTitle>
              <CardDescription>
                {isCollector
                  ? locale === "ml"
                    ? `${currentMonthMeta.ml} ${data.year} പിരിവ് സംഗ്രഹം`
                    : `${currentMonthMeta.en} ${data.year} breakdown across payment modes`
                  : locale === "ml"
                    ? `${data.year} വർഷത്തെ പ്രതിമാസ വരവും ചെലവും (മാസം തിരഞ്ഞെടുക്കാൻ ക്ലിക്ക് ചെയ്യുക)`
                    : `${data.year} monthly cashflow — click any month to inspect`}
              </CardDescription>
            </div>

            {!isCollector && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span className="size-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500" />
                  {locale === "ml" ? "വരവ്" : "Income"}
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span className="size-2.5 rounded-xs bg-rose-500 dark:bg-rose-400" />
                  {locale === "ml" ? "ചെലവ്" : "Expenses"}
                </span>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-4">
            {isCollector ? (
              <div className="space-y-4 pt-1">
                {splitRows.items.map((item) => (
                  <div key={item.method} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">
                        {locale === "ml"
                          ? PAYMENT_META[item.method].ml
                          : PAYMENT_META[item.method].en}
                      </span>
                      <span className="tabular-nums font-semibold text-foreground">
                        {formatRupeesIn(item.value, true)}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          ({item.percent}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-200",
                          PAYMENT_META[item.method].barClass,
                        )}
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                {/* Selected / Hovered Month Live Readout Pill */}
                {activeBar && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/45 px-3.5 py-2 text-xs">
                    <span className="font-semibold text-foreground">
                      {activeBar.fullLabel} {data.year}
                    </span>
                    <div className="flex flex-wrap items-center gap-4 tabular-nums">
                      <span className="text-muted-foreground">
                        {locale === "ml" ? "വരവ്:" : "Collected:"}{" "}
                        <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatRupeesIn(activeBar.inflow, true)}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        {locale === "ml" ? "ചെലവ്:" : "Expenses:"}{" "}
                        <strong className="font-semibold text-rose-700 dark:text-rose-400">
                          {formatRupeesIn(activeBar.outflow, true)}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}

                {/* Pure CSS/Flex Visual Grouped Bar Chart */}
                <div className="relative pt-3">
                  {/* Subtle Horizontal Dashed Gridlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-3 bottom-7 flex flex-col justify-between"
                  >
                    {[0, 1, 2, 3].map((line) => (
                      <div
                        key={line}
                        className="w-full border-t border-dashed border-border/80"
                      />
                    ))}
                  </div>

                  <div
                    role="list"
                    aria-label="Monthly income and expenses bar chart"
                    className="relative z-10 grid h-52 grid-cols-12 items-end gap-1 sm:gap-2"
                  >
                    {chartData.bars.map((bar) => {
                      const scaleMax = chartData.maxVal > 0 ? chartData.maxVal : 1;
                      const inflowHeight =
                        bar.inflow > 0
                          ? Math.max(8, Math.round((bar.inflow / scaleMax) * 100))
                          : 2;
                      const outflowHeight =
                        bar.outflow > 0
                          ? Math.max(8, Math.round((bar.outflow / scaleMax) * 100))
                          : 2;
                      const isSelected = bar.month === data.month;

                      return (
                        <button
                          key={bar.month}
                          type="button"
                          role="listitem"
                          onMouseEnter={() => setHoveredMonth(bar.month)}
                          onMouseLeave={() => setHoveredMonth(null)}
                          onFocus={() => setHoveredMonth(bar.month)}
                          onBlur={() => setHoveredMonth(null)}
                          onClick={() => loadPeriod(year, bar.month, wardNo)}
                          aria-label={`${bar.fullLabel} ${data.year}: Income ${formatRupeesIn(bar.inflow)}, Expenses ${formatRupeesIn(bar.outflow)}`}
                          className={cn(
                            "group flex h-full cursor-pointer flex-col items-center justify-end gap-1.5 rounded-lg px-0.5 pt-1 pb-1 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            isSelected
                              ? "bg-emerald-50/90 dark:bg-emerald-950/40"
                              : "hover:bg-muted/60",
                          )}
                        >
                          <div className="flex h-40 w-full items-end justify-center gap-0.5 sm:gap-1">
                            <span
                              style={{ height: `${inflowHeight}%` }}
                              className={cn(
                                "w-2 rounded-t-sm transition-all duration-200 sm:w-2.5",
                                bar.inflow > 0
                                  ? "bg-emerald-600 group-hover:bg-emerald-700 dark:bg-emerald-500"
                                  : "bg-slate-200 dark:bg-slate-800",
                              )}
                            />
                            <span
                              style={{ height: `${outflowHeight}%` }}
                              className={cn(
                                "w-2 rounded-t-sm transition-all duration-200 sm:w-2.5",
                                bar.outflow > 0
                                  ? "bg-rose-500 group-hover:bg-rose-600 dark:bg-rose-400"
                                  : "bg-slate-200/70 dark:bg-slate-800/70",
                              )}
                            />
                          </div>
                          <span
                            className={cn(
                              "text-[10px] font-medium tabular-nums sm:text-[11px]",
                              isSelected
                                ? "font-bold text-primary"
                                : "text-muted-foreground",
                            )}
                          >
                            {bar.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Annual Totals Footer Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-4 tabular-nums">
                    <span>
                      {data.year} {locale === "ml" ? "ആകെ വരവ്" : "Total Income"}:{" "}
                      <strong className="text-foreground">
                        {formatRupeesIn(chartData.totalYearInflows, true)}
                      </strong>
                    </span>
                    <span>
                      {data.year} {locale === "ml" ? "ആകെ ചെലവ്" : "Total Expenses"}:{" "}
                      <strong className="text-foreground">
                        {formatRupeesIn(chartData.totalYearOutflows, true)}
                      </strong>
                    </span>
                  </div>
                  <Link
                    href="/reports"
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    <span>{t(locale, "dashboard.fullReports")}</span>
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Right Column (5/12): Payment Mode Split Progress Bars + Fund Categories */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {!isCollector && (
            <Card>
              <CardHeader className="pb-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base font-semibold">
                    {t(locale, "dashboard.modeSplitTreasury")}
                  </CardTitle>
                  <Badge variant="secondary" className="text-[11px]">
                    {usePoolBasis
                      ? locale === "ml"
                        ? "നിലവിലെ ബാലൻസ്"
                        : "Treasury Pool"
                      : locale === "ml"
                        ? currentMonthMeta.ml
                        : currentMonthMeta.en}
                  </Badge>
                </div>
                <CardDescription>
                  {usePoolBasis
                    ? locale === "ml"
                      ? "ക്യാഷ്, യുപിഐ, ബാങ്ക് അക്കൗണ്ടുകളിലെ നിലവിലെ ബാക്കി"
                      : "Current balance distribution across Cash, UPI, and Bank"
                    : locale === "ml"
                      ? `${currentMonthMeta.ml} ${data.year} പണമടവ് വിഭജനം`
                      : `${currentMonthMeta.en} ${data.year} collections by payment mode`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {splitRows.items.map((item) => (
                  <div key={item.method} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            PAYMENT_META[item.method].dotClass,
                          )}
                        />
                        {locale === "ml"
                          ? PAYMENT_META[item.method].ml
                          : PAYMENT_META[item.method].en}
                      </span>
                      <span className="tabular-nums font-semibold text-foreground">
                        {formatRupeesIn(item.value, true)}
                        <span className="ml-1.5 font-normal text-muted-foreground">
                          {item.percent}%
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-200",
                          PAYMENT_META[item.method].barClass,
                        )}
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* 6 Fund Heads Compact Breakdown */}
          <Card className="flex-1">
            <CardHeader className="pb-1">
              <CardTitle className="text-base font-semibold">
                {t(locale, "dashboard.fundBreakdown")}
              </CardTitle>
              <CardDescription>
                {locale === "ml"
                  ? `${currentMonthMeta.ml} ${data.year} ഫണ്ട് വിഭാഗങ്ങൾ`
                  : `${currentMonthMeta.en} ${data.year} activity across all fund heads`}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border/80">
              {data.cashbook.byFundCategory.map((fund) => (
                <div
                  key={fund.code}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {locale === "ml" ? fund.nameMl : fund.nameEn}
                    </p>
                    <p className="lang-ml truncate text-[11px] text-muted-foreground">
                      {locale === "ml" ? fund.nameEn : fund.nameMl}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-semibold text-foreground">
                      {formatRupeesIn(fund.inflowsPaise, true)}
                    </p>
                    {!isCollector && fund.outflowsPaise > 0 && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                        -{formatRupeesIn(fund.outflowsPaise)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Bottom Row: Modern Recent Collections & Activity Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base font-semibold">
                {isCollector
                  ? t(locale, "dashboard.streamCollector")
                  : t(locale, "dashboard.streamTreasury")}
              </CardTitle>
              {showingYearFallback && (
                <Badge variant="secondary" className="text-[11px]">
                  {locale === "ml"
                    ? `${data.year} സമീപകാല രേഖകൾ`
                    : `Latest ${data.year} Activity`}
                </Badge>
              )}
            </div>
            <CardDescription>
              {showingYearFallback
                ? locale === "ml"
                  ? `${currentMonthMeta.ml} മാസത്തിൽ ഇതുവരെ രേഖകളില്ല — ${data.year} ലെ അവസാന ഇടപാടുകൾ കാണിക്കുന്നു.`
                  : `No entries yet in ${currentMonthMeta.en} ${data.year} — showing latest ${data.year} treasury entries.`
                : locale === "ml"
                  ? `${currentMonthMeta.ml} ${data.year} രേഖപ്പെടുത്തിയ രസീതുകളും ചെലവുകളും`
                  : `Posted receipts and expense vouchers for ${currentMonthMeta.en} ${data.year}`}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showingYearFallback && chartData.latestActiveMonth && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  loadPeriod(year, chartData.latestActiveMonth!, wardNo)
                }
              >
                {locale === "ml"
                  ? `${MONTHS[chartData.latestActiveMonth - 1]?.ml} കാണുക`
                  : `Jump to ${MONTHS[chartData.latestActiveMonth - 1]?.en}`}
              </Button>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/reports">
                <FileBarChart2 className="size-4" aria-hidden="true" />
                {t(locale, "dashboard.fullReports")}
              </Link>
            </Button>
            {!isCollector && (
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`/api/exports/pdf?type=cashbook&year=${data.year}&month=${data.month}&lang=bilingual`}
                  download
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t(locale, "dashboard.exportPdf")}
                </a>
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent>
          {visibleEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/25 px-6 py-10 text-center">
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                <ReceiptText className="size-5" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {t(locale, "dashboard.emptyStream")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {locale === "ml"
                    ? "പുതിയ വരി പിരിവ് രേഖപ്പെടുത്താൻ താഴെ ക്ലിക്ക് ചെയ്യുക."
                    : "Record a household collection or switch months above to review earlier ledger activity."}
                </p>
              </div>
              {canCollect && (
                <Button size="sm" asChild>
                  <Link href="/collections?action=collect">
                    <Plus className="size-4" aria-hidden="true" />
                    <span>{t(locale, "topbar.recordCollection")}</span>
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    {locale === "ml" ? "അംഗം / വിവരണം" : "Household / Entry"}
                  </TableHead>
                  <TableHead>
                    {locale === "ml" ? "രസീത് #" : "Ref #"}
                  </TableHead>
                  <TableHead>
                    {locale === "ml" ? "ഫണ്ട്" : "Fund / Category"}
                  </TableHead>
                  <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                  <TableHead>
                    {locale === "ml" ? "തീയതി" : "Date"}
                  </TableHead>
                  <TableHead className="text-right">
                    {t(locale, "receipt.amount")}
                  </TableHead>
                  <TableHead className="text-right">
                    {locale === "ml" ? "നടപടി" : "Actions"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleEntries.map((entry) => {
                  const isReceipt = entry.entryType === "RECEIPT";
                  const primaryName =
                    locale === "ml" && entry.partyOrTitleMl
                      ? entry.partyOrTitleMl
                      : entry.partyOrTitle;
                  const secondaryName =
                    locale === "ml"
                      ? entry.partyOrTitle
                      : entry.partyOrTitleMl;

                  return (
                    <TableRow key={`${entry.entryType}-${entry.id}`}>
                      <TableCell className="max-w-[205px]">
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                              isReceipt
                                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                                : "bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
                            )}
                          >
                            {getAvatarInitials(entry.partyOrTitle)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {primaryName}
                            </p>
                            {secondaryName && secondaryName !== primaryName && (
                              <p className="lang-ml truncate text-xs text-muted-foreground">
                                {secondaryName}
                              </p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        <Badge variant={isReceipt ? "success" : "destructive"}>
                          {entry.referenceNumber}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[148px]">
                        <Badge
                          variant="secondary"
                          title={
                            locale === "ml" && entry.categorySummaryMl
                              ? entry.categorySummaryMl
                              : entry.categorySummaryEn
                          }
                          className="max-w-[138px] truncate font-normal"
                        >
                          <span className="truncate">
                            {locale === "ml" && entry.categorySummaryMl
                              ? entry.categorySummaryMl
                              : entry.categorySummaryEn}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {locale === "ml"
                          ? PAYMENT_META[entry.paymentMethod].ml
                          : PAYMENT_META[entry.paymentMethod].en}
                      </TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateIst(entry.date, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "tabular-nums text-right font-semibold whitespace-nowrap",
                          isReceipt
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400",
                        )}
                      >
                        {isReceipt
                          ? `+${formatRupeesIn(entry.inflowPaise, true)}`
                          : `-${formatRupeesIn(entry.outflowPaise, true)}`}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {isReceipt ? (
                          <div className="inline-flex items-center gap-0.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="size-8 px-0 text-muted-foreground hover:text-foreground"
                              asChild
                            >
                              <Link
                                href={`/collections?receiptId=${entry.id}`}
                                title={
                                  locale === "ml"
                                    ? "രസീത് കാണുക"
                                    : "View receipt"
                                }
                                aria-label={`View receipt ${entry.referenceNumber}`}
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </Link>
                            </Button>
                            {!isCollector && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="size-8 px-0 text-muted-foreground hover:text-foreground"
                                asChild
                              >
                                <a
                                  href={`/api/exports/pdf?type=receipt&receiptId=${entry.id}&lang=bilingual`}
                                  download
                                  title={
                                    locale === "ml"
                                      ? "PDF ഡൗൺലോഡ്"
                                      : "Download PDF"
                                  }
                                  aria-label={`Download PDF for ${entry.referenceNumber}`}
                                >
                                  <Download
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                </a>
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
