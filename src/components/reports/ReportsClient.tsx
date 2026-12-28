"use client";

import { useState, useTransition } from "react";
import {
  BookOpen,
  CalendarRange,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  getCashbookReportAction,
  getDuesRegisterAction,
  type CashbookReportDto,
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
import type { DuesRegisterReport } from "@/lib/reporting-engine";
import { cn } from "@/lib/utils";

type ReportTab = "yearly" | "monthly" | "dues";
type ExportLang = "bilingual" | "en" | "ml";

const MONTHS = [
  { value: 1, en: "January", ml: "ജനുവരി" },
  { value: 2, en: "February", ml: "ഫെബ്രുവരി" },
  { value: 3, en: "March", ml: "മാർച്ച്" },
  { value: 4, en: "April", ml: "ഏപ്രിൽ" },
  { value: 5, en: "May", ml: "മേയ്" },
  { value: 6, en: "June", ml: "ജൂൺ" },
  { value: 7, en: "July", ml: "ജൂലൈ" },
  { value: 8, en: "August", ml: "ഓഗസ്റ്റ്" },
  { value: 9, en: "September", ml: "സെപ്റ്റംബർ" },
  { value: 10, en: "October", ml: "ഒക്ടോബർ" },
  { value: 11, en: "November", ml: "നവംബർ" },
  { value: 12, en: "December", ml: "ഡിസംബർ" },
] as const;

const PAYMENT_OPTIONS: ReadonlyArray<{ value: "ALL" | PaymentMethod; label: string }> = [
  { value: "ALL", label: "All Modes" },
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI / GPay" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "CHEQUE", label: "Cheque" },
];

const PAYMENT_ORDER: readonly PaymentMethod[] = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
];

const PAYMENT_LABELS: Record<PaymentMethod, { en: string; ml: string }> = {
  CASH: { en: "Cash", ml: "ക്യാഷ്" },
  UPI: { en: "UPI / GPay", ml: "യുപിഐ" },
  BANK_TRANSFER: { en: "Bank Transfer", ml: "ബാങ്ക് ട്രാൻസ്ഫർ" },
  CHEQUE: { en: "Cheque", ml: "ചെക്ക്" },
};

const FUND_OPTIONS = [
  { value: "ALL", label: "All Fund Categories" },
  { value: "MONTHLY_VARI", label: "Monthly Vari (മാസവരി)" },
  { value: "ZAKAT", label: "Zakat (സകാത്ത്)" },
  { value: "SADAQAH", label: "Sadaqah (സ്വദഖ)" },
  { value: "RAMADAN_EID", label: "Ramadan & Eid" },
  { value: "MASJID_MAINTENANCE", label: "Masjid & Madrasa" },
  { value: "NIKAH_BURIAL", label: "Nikah & Qabarstan" },
] as const;

interface ReportsClientProps {
  initialYear: number;
  initialMonth: number;
  canViewTreasuryCashbook: boolean;
  canExport: boolean;
  availableWards: string[];
  initialYearlyReport: CashbookReportDto | null;
  initialMonthlyReport: CashbookReportDto | null;
  initialDuesReport: DuesRegisterReport;
}

export function ReportsClient({
  initialYear,
  initialMonth,
  canViewTreasuryCashbook,
  canExport,
  availableWards,
  initialYearlyReport,
  initialMonthlyReport,
  initialDuesReport,
}: ReportsClientProps) {
  const { locale } = usePreferences();
  const [activeTab, setActiveTab] = useState<ReportTab>(
    canViewTreasuryCashbook ? "yearly" : "dues",
  );
  const [year, setYear] = useState<number>(initialYear);
  const [month, setMonth] = useState<number>(initialMonth);
  const [paymentMethod, setPaymentMethod] = useState<"ALL" | PaymentMethod>("ALL");
  const [fundCategoryCode, setFundCategoryCode] = useState<string>("ALL");
  const [wardNo, setWardNo] = useState<string>("ALL");
  const [pdfLang, setPdfLang] = useState<ExportLang>("bilingual");

  const [yearlyReport, setYearlyReport] = useState<CashbookReportDto | null>(
    initialYearlyReport,
  );
  const [monthlyReport, setMonthlyReport] = useState<CashbookReportDto | null>(
    initialMonthlyReport,
  );
  const [duesReport, setDuesReport] =
    useState<DuesRegisterReport>(initialDuesReport);

  const [isPending, startTransition] = useTransition();

  const yearOptions = Array.from({ length: 7 }, (_, i) => initialYear - 4 + i);
  const monthMeta = MONTHS[month - 1] ?? MONTHS[0];

  function refreshActiveReport(overrides?: {
    tab?: ReportTab;
    year?: number;
    month?: number;
    paymentMethod?: "ALL" | PaymentMethod;
    fundCategoryCode?: string;
    wardNo?: string;
  }) {
    const nextTab = overrides?.tab ?? activeTab;
    const nextYear = overrides?.year ?? year;
    const nextMonth = overrides?.month ?? month;
    const nextMethod = overrides?.paymentMethod ?? paymentMethod;
    const nextFund = overrides?.fundCategoryCode ?? fundCategoryCode;
    const nextWard = overrides?.wardNo ?? wardNo;

    setActiveTab(nextTab);
    setYear(nextYear);
    setMonth(nextMonth);
    setPaymentMethod(nextMethod);
    setFundCategoryCode(nextFund);
    setWardNo(nextWard);

    startTransition(async () => {
      if (nextTab === "dues") {
        const res = await getDuesRegisterAction({
          year: nextYear,
          month: nextMonth,
          wardNo: nextWard === "ALL" ? undefined : nextWard,
        });
        if (!res.ok) {
          toast.error(res.error.message);
          return;
        }
        setDuesReport(res.data);
        return;
      }

      if (!canViewTreasuryCashbook) {
        return;
      }

      const res = await getCashbookReportAction({
        mode: nextTab,
        year: nextYear,
        month: nextTab === "monthly" ? nextMonth : undefined,
        paymentMethod: nextMethod === "ALL" ? undefined : nextMethod,
        fundCategoryCode: nextFund === "ALL" ? undefined : nextFund,
        includeEntries: true,
      });

      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }

      if (nextTab === "yearly") {
        setYearlyReport(res.data);
      } else {
        setMonthlyReport(res.data);
      }
    });
  }

  function buildExportQuery(format: "excel" | "pdf"): string {
    const params = new URLSearchParams();
    if (activeTab === "dues") {
      params.set("type", "dues");
      params.set("year", String(year));
      params.set("month", String(month));
      if (wardNo !== "ALL") {
        params.set("wardNo", wardNo);
      }
    } else {
      params.set("type", "cashbook");
      params.set("year", String(year));
      if (activeTab === "monthly") {
        params.set("month", String(month));
      }
      if (paymentMethod !== "ALL") {
        params.set("paymentMethod", paymentMethod);
      }
      if (fundCategoryCode !== "ALL") {
        params.set("fundCategoryCode", fundCategoryCode);
      }
    }
    if (format === "pdf") {
      params.set("lang", pdfLang);
    }
    return `/api/exports/${format}?${params.toString()}`;
  }

  const tabs: Array<{
    id: ReportTab;
    label: string;
    icon: typeof CalendarRange;
  }> = [
    ...(canViewTreasuryCashbook
      ? [
          {
            id: "yearly" as const,
            label: t(locale, "reports.tabYearly"),
            icon: CalendarRange,
          },
          {
            id: "monthly" as const,
            label: t(locale, "reports.tabMonthly"),
            icon: BookOpen,
          },
        ]
      : []),
    {
      id: "dues" as const,
      label: t(locale, "reports.tabDues"),
      icon: Users,
    },
  ];

  return (
    <div className="motion-fade-up space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t(locale, "reports.title")}
          </h1>
          <p className="lang-ml text-sm font-medium text-primary sm:text-base">
            {locale === "ml"
              ? t("en", "reports.title")
              : t("ml", "reports.title")}
          </p>
        </div>

        {canExport && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-32">
              <Select
                value={pdfLang}
                onValueChange={(v) => setPdfLang(v as ExportLang)}
              >
                <SelectTrigger aria-label="PDF language">
                  <SelectValue placeholder="PDF Lang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bilingual">PDF: EN | മല</SelectItem>
                  <SelectItem value="en">PDF: English</SelectItem>
                  <SelectItem value="ml">PDF: മലയാളം</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button variant="outline" asChild>
              <a href={buildExportQuery("excel")} download>
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                {t(locale, "reports.exportExcel")}
              </a>
            </Button>

            <Button asChild>
              <a href={buildExportQuery("pdf")} download>
                <FileText className="size-4" aria-hidden="true" />
                {t(locale, "reports.exportPdf")}
              </a>
            </Button>
          </div>
        )}
      </section>

      {/* Tabs + Filters Bar */}
      <Card>
        <CardContent className="flex flex-col gap-4 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Report views"
              className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-muted/60 p-1"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => refreshActiveReport({ tab: tab.id })}
                    className={cn(
                      "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {isPending && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t(locale, "reports.recalculating")}
              </span>
            )}
          </div>

          {/* Filter Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-28">
              <Select
                value={String(year)}
                onValueChange={(v) => refreshActiveReport({ year: Number(v) })}
              >
                <SelectTrigger aria-label="Report year">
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

            {activeTab !== "yearly" && (
              <div className="w-36">
                <Select
                  value={String(month)}
                  onValueChange={(v) =>
                    refreshActiveReport({ month: Number(v) })
                  }
                >
                  <SelectTrigger aria-label="Report month">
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
            )}

            {activeTab !== "dues" && canViewTreasuryCashbook && (
              <>
                <div className="w-40">
                  <Select
                    value={paymentMethod}
                    onValueChange={(v) =>
                      refreshActiveReport({
                        paymentMethod: v as "ALL" | PaymentMethod,
                      })
                    }
                  >
                    <SelectTrigger aria-label="Filter by payment mode">
                      <SelectValue placeholder={t(locale, "dashboard.mode")} />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.value === "ALL"
                            ? opt.label
                            : t(locale, `payment.${opt.value}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-52">
                  <Select
                    value={fundCategoryCode}
                    onValueChange={(v) =>
                      refreshActiveReport({ fundCategoryCode: v })
                    }
                  >
                    <SelectTrigger aria-label="Filter by fund category">
                      <SelectValue placeholder="Fund Head" />
                    </SelectTrigger>
                    <SelectContent>
                      {FUND_OPTIONS.map((f) => (
                        <SelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {activeTab === "dues" && availableWards.length > 0 && (
              <div className="w-36">
                <Select
                  value={wardNo}
                  onValueChange={(v) => refreshActiveReport({ wardNo: v })}
                >
                  <SelectTrigger aria-label="Filter dues by ward">
                    <SelectValue placeholder={t(locale, "common.ward")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">
                      {t(locale, "common.allWards")}
                    </SelectItem>
                    {availableWards.map((w) => (
                      <SelectItem key={w} value={w}>
                        {t(locale, "common.ward")} {w}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* TAB 1: YEARLY CASHBOOK */}
      {activeTab === "yearly" && yearlyReport?.yearly && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.opening")} ({yearlyReport.year}-01-01)
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl">
                  {formatRupeesIn(
                    yearlyReport.summary.openingBalancePaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.annualInflows")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-success">
                  {formatRupeesIn(
                    yearlyReport.summary.periodInflowsPaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.annualOutflows")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-destructive">
                  {formatRupeesIn(
                    yearlyReport.summary.periodOutflowsPaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card border-primary/35 bg-secondary/25">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.closingBalance")} ({yearlyReport.year}
                  -12-31)
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-primary">
                  {formatRupeesIn(
                    yearlyReport.summary.closingBalancePaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                12-Month Carry-Forward Cashbook — {yearlyReport.year}
              </CardTitle>
              <CardDescription>
                Every month satisfies Opening(M+1) = Closing(M) and reconciles
                to ₹0.00 variance against the Monthly Cashbook &amp; Dashboard.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">
                      {t(locale, "reports.opening")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(locale, "dashboard.inflows")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(locale, "dashboard.outflows")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(locale, "dashboard.net")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(locale, "dashboard.closing")}
                    </TableHead>
                    <TableHead className="text-right">Entries</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {yearlyReport.yearly.months.map((m) => (
                    <TableRow key={m.month}>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() =>
                            refreshActiveReport({ tab: "monthly", month: m.month })
                          }
                          className="cursor-pointer text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <span className="font-medium text-foreground">
                            {locale === "ml" ? m.labelMl : m.labelEn}
                          </span>
                          <span className="lang-ml block text-xs text-muted-foreground">
                            {locale === "ml" ? m.labelEn : m.labelMl}
                          </span>
                        </button>
                      </TableCell>
                      <TableCell className="tabular-nums text-right">
                        {formatRupeesIn(m.openingBalancePaise, true)}
                      </TableCell>
                      <TableCell className="tabular-nums text-right text-success">
                        {formatRupeesIn(m.inflowsPaise, true)}
                      </TableCell>
                      <TableCell className="tabular-nums text-right text-destructive">
                        {formatRupeesIn(m.outflowsPaise, true)}
                      </TableCell>
                      <TableCell className="tabular-nums text-right">
                        {formatRupeesIn(m.netMovementPaise, true)}
                      </TableCell>
                      <TableCell className="tabular-nums text-right font-semibold text-foreground">
                        {formatRupeesIn(m.closingBalancePaise, true)}
                      </TableCell>
                      <TableCell className="tabular-nums text-right text-xs text-muted-foreground">
                        {m.receiptCount}R / {m.expenseCount}E
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-secondary/60 font-bold">
                    <TableCell>ANNUAL TOTAL ({yearlyReport.year})</TableCell>
                    <TableCell className="tabular-nums text-right">
                      {formatRupeesIn(
                        yearlyReport.summary.openingBalancePaise,
                        true,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-right text-success">
                      {formatRupeesIn(
                        yearlyReport.summary.periodInflowsPaise,
                        true,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-right text-destructive">
                      {formatRupeesIn(
                        yearlyReport.summary.periodOutflowsPaise,
                        true,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-right">
                      {formatRupeesIn(
                        yearlyReport.summary.netMovementPaise,
                        true,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-right text-primary">
                      {formatRupeesIn(
                        yearlyReport.summary.closingBalancePaise,
                        true,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-right text-xs">
                      {yearlyReport.summary.receiptCount}R /{" "}
                      {yearlyReport.summary.expenseCount}E
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: MONTHLY CASHBOOK */}
      {activeTab === "monthly" && monthlyReport && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.opening")} (
                  {monthlyReport.summary.startDate})
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl">
                  {formatRupeesIn(
                    monthlyReport.summary.openingBalancePaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {locale === "ml" ? monthMeta.ml : monthMeta.en}{" "}
                  {t(locale, "dashboard.inflows")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-success">
                  {formatRupeesIn(
                    monthlyReport.summary.periodInflowsPaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {locale === "ml" ? monthMeta.ml : monthMeta.en}{" "}
                  {t(locale, "dashboard.outflows")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-destructive">
                  {formatRupeesIn(
                    monthlyReport.summary.periodOutflowsPaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card border-primary/35 bg-secondary/25">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.closingBalance")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-primary">
                  {formatRupeesIn(
                    monthlyReport.summary.closingBalancePaise,
                    true,
                  )}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Payment Mode Balances
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                      <TableHead className="text-right">
                        {t(locale, "reports.opening")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.inflows")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.outflows")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.closing")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {PAYMENT_ORDER.map((method) => {
                      const row = monthlyReport.summary.byPaymentMethod[method];
                      return (
                        <TableRow key={method}>
                          <TableCell className="font-medium">
                            {locale === "ml"
                              ? PAYMENT_LABELS[method].ml
                              : PAYMENT_LABELS[method].en}
                          </TableCell>
                          <TableCell className="tabular-nums text-right">
                            {formatRupeesIn(row.openingBalancePaise, true)}
                          </TableCell>
                          <TableCell className="tabular-nums text-right text-success">
                            {formatRupeesIn(row.inflowsPaise, true)}
                          </TableCell>
                          <TableCell className="tabular-nums text-right text-destructive">
                            {formatRupeesIn(row.outflowsPaise, true)}
                          </TableCell>
                          <TableCell className="tabular-nums text-right font-semibold">
                            {formatRupeesIn(row.closingBalancePaise, true)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t(locale, "dashboard.fundCategory")} (
                  {locale === "ml" ? monthMeta.ml : monthMeta.en} {year})
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t(locale, "dashboard.fundCategory")}</TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.inflows")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.outflows")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.net")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {monthlyReport.summary.byFundCategory.map((f) => (
                      <TableRow key={f.code}>
                        <TableCell>
                          <div className="font-medium">
                            {locale === "ml" ? f.nameMl : f.nameEn}
                          </div>
                          <div className="lang-ml text-xs text-muted-foreground">
                            {locale === "ml" ? f.nameEn : f.nameMl}
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-right text-success">
                          {formatRupeesIn(f.inflowsPaise, true)}
                        </TableCell>
                        <TableCell className="tabular-nums text-right text-destructive">
                          {formatRupeesIn(f.outflowsPaise, true)}
                        </TableCell>
                        <TableCell className="tabular-nums text-right font-semibold">
                          {formatRupeesIn(f.netPaise, true)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Chronological Cashbook Entries ({monthlyReport.entries.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {monthlyReport.entries.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No posted entries match the selected filters.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date (IST)</TableHead>
                      <TableHead>Ref #</TableHead>
                      <TableHead>Party / Title</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                      <TableHead className="text-right">Inflow</TableHead>
                      <TableHead className="text-right">Outflow</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {monthlyReport.entries.map((e) => (
                      <TableRow key={`${e.entryType}-${e.id}`}>
                        <TableCell className="tabular-nums text-xs whitespace-nowrap">
                          {formatDateIst(e.date, locale)}
                        </TableCell>
                        <TableCell className="tabular-nums whitespace-nowrap">
                          <Badge
                            variant={
                              e.entryType === "RECEIPT" ? "secondary" : "outline"
                            }
                          >
                            {e.referenceNumber}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{e.partyOrTitle}</div>
                          {e.partyOrTitleMl && (
                            <div className="lang-ml text-xs text-muted-foreground">
                              {e.partyOrTitleMl}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {e.categorySummaryEn}
                        </TableCell>
                        <TableCell className="text-xs">
                          {locale === "ml"
                            ? PAYMENT_LABELS[e.paymentMethod].ml
                            : PAYMENT_LABELS[e.paymentMethod].en}
                        </TableCell>
                        <TableCell className="tabular-nums text-right text-success">
                          {e.inflowPaise > 0
                            ? formatRupeesIn(e.inflowPaise, true)
                            : "—"}
                        </TableCell>
                        <TableCell className="tabular-nums text-right text-destructive">
                          {e.outflowPaise > 0
                            ? formatRupeesIn(e.outflowPaise, true)
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: MONTHLY VARI DUES REGISTER */}
      {activeTab === "dues" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.billedMembers")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl">
                  {duesReport.memberCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="tabular-nums text-xs text-muted-foreground">
                {duesReport.paidCount} paid · {duesReport.partialCount} partial
                · {duesReport.unpaidCount} unpaid
              </CardContent>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.totalDue")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl">
                  {formatRupeesIn(duesReport.totalDuePaise, true)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.totalPaid")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-success">
                  {formatRupeesIn(duesReport.totalPaidPaise, true)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="motion-card border-warning/40 bg-warning/5">
              <CardHeader className="pb-2">
                <CardDescription>
                  {t(locale, "reports.totalPending")}
                </CardDescription>
                <CardTitle className="tabular-nums text-2xl text-warning">
                  {formatRupeesIn(duesReport.totalPendingPaise, true)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Computed via SUM(GREATEST(0, due − paid)) — zero overpayment
                masking.
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Accrual Monthly Vari Dues Register — {monthMeta.en} {year}
              </CardTitle>
              <CardDescription className="lang-ml">
                മാസവരി കുടിശ്ശിക രജിസ്റ്റർ ({monthMeta.ml} {year})
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {duesReport.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No billable members found for {monthMeta.en} {year}.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Household &amp; Ward</TableHead>
                      <TableHead className="text-right">
                        {t(locale, "drawer.due")}
                      </TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead className="text-right">Pending</TableHead>
                      <TableHead>Status</TableHead>
                      {canExport && (
                        <TableHead className="text-right">Ledger</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {duesReport.rows.map((row) => (
                      <TableRow key={row.memberId}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {locale === "ml" && row.nameMl
                              ? row.nameMl
                              : row.nameEn}
                          </div>
                          {row.nameMl && locale === "en" && (
                            <div className="lang-ml text-xs text-muted-foreground">
                              {row.nameMl}
                            </div>
                          )}
                          {row.memberCode && (
                            <div className="tabular-nums text-[11px] text-muted-foreground">
                              {row.memberCode}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="text-sm">{row.houseNameEn}</div>
                          <div className="tabular-nums text-xs text-muted-foreground">
                            {row.wardNo
                              ? `${t(locale, "common.ward")} ${row.wardNo}`
                              : "No ward"}
                            {row.houseNo ? ` · #${row.houseNo}` : ""}
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-right">
                          {formatRupeesIn(row.duePaise, true)}
                        </TableCell>
                        <TableCell className="tabular-nums text-right text-success">
                          {formatRupeesIn(row.paidPaise, true)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "tabular-nums text-right font-semibold",
                            row.pendingPaise > 0
                              ? "text-destructive"
                              : "text-success",
                          )}
                        >
                          {formatRupeesIn(row.pendingPaise, true)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              row.paymentStatus === "PAID" ||
                              row.paymentStatus === "OVERPAID"
                                ? "success"
                                : row.paymentStatus === "PARTIAL"
                                  ? "warning"
                                  : "destructive"
                            }
                          >
                            {row.paymentStatus}
                          </Badge>
                        </TableCell>
                        {canExport && (
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button variant="ghost" size="sm" asChild>
                                <a
                                  href={`/api/exports/excel?type=member&memberId=${row.memberId}`}
                                  download
                                  aria-label={`Export Excel ledger for ${row.nameEn}`}
                                >
                                  <FileSpreadsheet
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                </a>
                              </Button>
                              <Button variant="ghost" size="sm" asChild>
                                <a
                                  href={`/api/exports/pdf?type=member&memberId=${row.memberId}&lang=${pdfLang}`}
                                  download
                                  aria-label={`Export PDF ledger for ${row.nameEn}`}
                                >
                                  <Download
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                </a>
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
