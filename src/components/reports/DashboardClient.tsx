"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Download,
  FileBarChart2,
  Landmark,
  Loader2,
  ReceiptText,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { getDashboardSummaryAction } from "@/actions/report.actions";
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
import { ROLE_LABELS, type Role } from "@/lib/rbac";
import type { DashboardSummaryReport } from "@/lib/reporting-engine";
import { cn } from "@/lib/utils";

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

const PAYMENT_ORDER: readonly PaymentMethod[] = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
];

const PAYMENT_LABELS: Record<PaymentMethod, { en: string; ml: string }> = {
  CASH: { en: "Cash", ml: "ക്യാഷ്" },
  UPI: { en: "UPI / GPay", ml: "യുപിഐ" },
  BANK_TRANSFER: { en: "Bank Transfer", ml: "ബാങ്ക്" },
  CHEQUE: { en: "Cheque", ml: "ചെക്ക്" },
};

interface DashboardClientProps {
  initialData: DashboardSummaryReport;
  actor: {
    name: string;
    role: Role;
    collectorCode: string | null;
  };
}

export function DashboardClient({ initialData, actor }: DashboardClientProps) {
  const { locale } = usePreferences();
  const [data, setData] = useState<DashboardSummaryReport>(initialData);
  const [year, setYear] = useState<number>(initialData.year);
  const [month, setMonth] = useState<number>(initialData.month);
  const [wardNo, setWardNo] = useState<string>(initialData.wardNo ?? "ALL");
  const [isPending, startTransition] = useTransition();

  const isCollector = data.scope === "COLLECTOR";
  const roleMeta = ROLE_LABELS[actor.role];
  const currentMonthMeta = MONTHS[data.month - 1] ?? MONTHS[0];
  const yearOptions = Array.from({ length: 7 }, (_, i) => initialData.year - 4 + i);

  function loadPeriod(nextYear: number, nextMonth: number, nextWard: string) {
    setYear(nextYear);
    setMonth(nextMonth);
    setWardNo(nextWard);

    startTransition(async () => {
      const result = await getDashboardSummaryAction({
        year: nextYear,
        month: nextMonth,
        wardNo: nextWard === "ALL" ? undefined : nextWard,
      });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setData(result.data);
    });
  }

  const totalInflows = data.cashbook.periodInflowsPaise;
  const cashInflows = data.cashbook.byPaymentMethod.CASH.inflowsPaise;
  const upiInflows = data.cashbook.byPaymentMethod.UPI.inflowsPaise;
  const bankInflows = data.cashbook.byPaymentMethod.BANK_TRANSFER.inflowsPaise;
  const chequeInflows = data.cashbook.byPaymentMethod.CHEQUE.inflowsPaise;

  const pct = (part: number) =>
    totalInflows > 0 ? Math.round((part / totalInflows) * 100) : 0;

  return (
    <div className="motion-fade-up space-y-6">
      {/* Header & Period Controls */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">
              {locale === "ml" ? roleMeta.ml : roleMeta.en}
            </Badge>
            <Badge variant="outline" className="lang-ml">
              {locale === "ml" ? roleMeta.en : roleMeta.ml}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {locale === "ml" ? currentMonthMeta.ml : currentMonthMeta.en}{" "}
              {data.year}
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {isCollector
              ? t(locale, "dashboard.collectorTitle")
              : locale === "ml"
                ? data.organization.mahalluNameMl
                : data.organization.mahalluNameEn}
          </h1>
          <p className="lang-ml text-sm font-medium text-primary sm:text-base">
            {isCollector
              ? locale === "ml"
                ? "Field Collector Desk"
                : `${t("ml", "dashboard.collectorTitle")} — ${t("ml", "dashboard.collectorSubtitle")}`
              : locale === "ml"
                ? `${data.organization.mahalluNameEn} — ${t("en", "dashboard.treasurySubtitle")}`
                : `${data.organization.mahalluNameMl} — ${t("ml", "dashboard.treasurySubtitle")}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-36">
            <Select
              value={String(month)}
              onValueChange={(v) => loadPeriod(year, Number(v), wardNo)}
            >
              <SelectTrigger aria-label="Select month">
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

          <div className="w-28">
            <Select
              value={String(year)}
              onValueChange={(v) => loadPeriod(Number(v), month, wardNo)}
            >
              <SelectTrigger aria-label="Select year">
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
            <div className="w-32">
              <Select
                value={wardNo}
                onValueChange={(v) => loadPeriod(year, month, v)}
              >
                <SelectTrigger aria-label="Filter dues by ward">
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

      {/* 4 Primary KPI Cards */}
      {isCollector ? (
        <section
          aria-label="Collector monthly collection KPIs"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.myCollections")}</span>
                <Wallet className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-primary">
                {formatRupeesIn(data.cashbook.periodInflowsPaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block text-primary">
                {locale === "ml"
                  ? "My Collections"
                  : "എന്റെ ആകെ പിരിവ്"}
              </span>
              <span className="tabular-nums">
                {data.cashbook.receiptCount} posted receipts in{" "}
                {locale === "ml" ? currentMonthMeta.ml : currentMonthMeta.en}
              </span>
            </CardContent>
          </Card>

          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.myCashHandIn")}</span>
                <Banknote className="size-4 text-success" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatRupeesIn(cashInflows, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "Cash Hand-in" : "ക്യാഷ് പിരിവ്"}
              </span>
              <span className="tabular-nums">
                {data.cashbook.byPaymentMethod.CASH.receiptCount} cash receipts
              </span>
            </CardContent>
          </Card>

          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.myUpiDigital")}</span>
                <Smartphone className="size-4 text-info" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatRupeesIn(upiInflows + bankInflows + chequeInflows, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "UPI / Bank" : "യുപിഐ / ബാങ്ക് പിരിവ്"}
              </span>
              <span className="tabular-nums">
                UPI: {formatRupeesIn(upiInflows)}
              </span>
            </CardContent>
          </Card>

          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>
                  {data.wardNo
                    ? `${t(locale, "common.ward")} ${data.wardNo}`
                    : t(locale, "dashboard.variPending")}
                </span>
                <ReceiptText
                  className="size-4 text-warning"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-warning">
                {formatRupeesIn(data.dues.totalPendingPaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "Vari Pending" : "മാസവരി കുടിശ്ശിക"}
              </span>
              <span className="tabular-nums">
                {data.dues.unpaidCount} unpaid · {data.dues.partialCount}{" "}
                partial · {data.dues.paidCount} paid
              </span>
            </CardContent>
          </Card>
        </section>
      ) : (
        <section
          aria-label="Treasury reconciliation KPIs"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.openingBalance")}</span>
                <Landmark className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatRupeesIn(data.cashbook.openingBalancePaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "Opening Balance" : "പ്രാരംഭ ബാലൻസ്"}
              </span>
              <span>As of {data.startDate} (IST)</span>
            </CardContent>
          </Card>

          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.monthlyInflows")}</span>
                <ArrowDownLeft
                  className="size-4 text-success"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-success">
                {formatRupeesIn(data.cashbook.periodInflowsPaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "Monthly Inflows" : "മാസത്തെ വരവ്"}
              </span>
              <span className="tabular-nums">
                {data.cashbook.receiptCount} posted receipts
              </span>
            </CardContent>
          </Card>

          <Card className="motion-card">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.monthlyOutflows")}</span>
                <ArrowUpRight
                  className="size-4 text-destructive"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-destructive">
                {formatRupeesIn(data.cashbook.periodOutflowsPaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">
                {locale === "ml" ? "Monthly Outflows" : "മാസത്തെ ചെലവ്"}
              </span>
              <span className="tabular-nums">
                {data.cashbook.expenseCount} expense vouchers
              </span>
            </CardContent>
          </Card>

          <Card className="motion-card border-primary/35 bg-secondary/25">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>{t(locale, "dashboard.closingBalance")}</span>
                <Wallet className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-primary">
                {formatRupeesIn(data.cashbook.closingBalancePaise, true)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-muted-foreground">
              <span className="lang-ml block text-primary">
                {locale === "ml" ? "Closing Balance" : "അന്തിമ ബാലൻസ്"}
              </span>
              <div className="flex items-center justify-between gap-2">
                <span>{t(locale, "dashboard.variArrears")}:</span>
                <span className="tabular-nums font-semibold text-warning">
                  {formatRupeesIn(data.dues.totalPendingPaise, true)}
                </span>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Payment Mode Split + 6 V1 Fund Heads */}
      <section className="grid gap-6 lg:grid-cols-2">
        <Card className="motion-card">
          <CardHeader>
            <CardTitle className="text-base">
              {isCollector
                ? t(locale, "dashboard.modeSplitCollector")
                : t(locale, "dashboard.modeSplitTreasury")}
            </CardTitle>
            <CardDescription className="lang-ml">
              {locale === "ml"
                ? `${currentMonthMeta.en} ${data.year}`
                : `പെയ്മെന്റ് മോഡ് അടിസ്ഥാനത്തിലുള്ള കണക്ക് (${currentMonthMeta.ml} ${data.year})`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <div
                className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
                aria-label="Inflow mode distribution bar"
              >
                {totalInflows > 0 ? (
                  <>
                    <div
                      className="bg-primary transition-all"
                      style={{ width: `${pct(cashInflows)}%` }}
                      title={`Cash: ${pct(cashInflows)}%`}
                    />
                    <div
                      className="bg-info transition-all"
                      style={{ width: `${pct(upiInflows)}%` }}
                      title={`UPI: ${pct(upiInflows)}%`}
                    />
                    <div
                      className="bg-accent transition-all"
                      style={{ width: `${pct(bankInflows)}%` }}
                      title={`Bank: ${pct(bankInflows)}%`}
                    />
                    <div
                      className="bg-warning transition-all"
                      style={{ width: `${pct(chequeInflows)}%` }}
                      title={`Cheque: ${pct(chequeInflows)}%`}
                    />
                  </>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-primary" />
                  {t(locale, "payment.CASH")} {pct(cashInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-info" />
                  UPI {pct(upiInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-accent" />
                  {locale === "ml" ? "ബാങ്ക്" : "Bank"} {pct(bankInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-warning" />
                  {t(locale, "payment.CHEQUE")} {pct(chequeInflows)}%
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                    <TableHead className="text-right">
                      {t(locale, "dashboard.inflows")}
                    </TableHead>
                    {!isCollector && (
                      <>
                        <TableHead className="text-right">
                          {t(locale, "dashboard.outflows")}
                        </TableHead>
                        <TableHead className="text-right">
                          {t(locale, "dashboard.closing")}
                        </TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {PAYMENT_ORDER.map((method) => {
                    const row = data.cashbook.byPaymentMethod[method];
                    return (
                      <TableRow key={method}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {locale === "ml"
                              ? PAYMENT_LABELS[method].ml
                              : PAYMENT_LABELS[method].en}
                          </div>
                          <div className="lang-ml text-xs text-muted-foreground">
                            {locale === "ml"
                              ? PAYMENT_LABELS[method].en
                              : PAYMENT_LABELS[method].ml}
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-right font-medium text-success">
                          {formatRupeesIn(row.inflowsPaise, true)}
                        </TableCell>
                        {!isCollector && (
                          <>
                            <TableCell className="tabular-nums text-right text-destructive">
                              {formatRupeesIn(row.outflowsPaise, true)}
                            </TableCell>
                            <TableCell className="tabular-nums text-right font-semibold text-foreground">
                              {formatRupeesIn(row.closingBalancePaise, true)}
                            </TableCell>
                          </>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <Card className="motion-card">
          <CardHeader>
            <CardTitle className="text-base">
              {t(locale, "dashboard.fundBreakdown")}
            </CardTitle>
            <CardDescription className="lang-ml">
              {locale === "ml"
                ? "Monthly breakdown across all 6 Mahallu funds"
                : "ആറ് മഹല്ല് ഫണ്ട് വിഭാഗങ്ങളുടെ പ്രതിമാസ വിവരണം"}
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t(locale, "dashboard.fundCategory")}</TableHead>
                  <TableHead className="text-right">
                    {t(locale, "dashboard.inflows")}
                  </TableHead>
                  {!isCollector && (
                    <>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.outflows")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t(locale, "dashboard.net")}
                      </TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.cashbook.byFundCategory.map((fund) => (
                  <TableRow key={fund.code}>
                    <TableCell>
                      <div className="font-medium text-foreground">
                        {locale === "ml" ? fund.nameMl : fund.nameEn}
                      </div>
                      <div className="lang-ml text-xs text-muted-foreground">
                        {locale === "ml" ? fund.nameEn : fund.nameMl}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums text-right font-medium text-success">
                      {formatRupeesIn(fund.inflowsPaise, true)}
                    </TableCell>
                    {!isCollector && (
                      <>
                        <TableCell className="tabular-nums text-right text-destructive">
                          {formatRupeesIn(fund.outflowsPaise, true)}
                        </TableCell>
                        <TableCell className="tabular-nums text-right font-semibold text-foreground">
                          {formatRupeesIn(fund.netPaise, true)}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      {/* Live Cashbook Stream */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              {isCollector
                ? t(locale, "dashboard.streamCollector")
                : t(locale, "dashboard.streamTreasury")}
            </CardTitle>
            <CardDescription>
              IST bounds {data.startDate} to &lt; {data.endDate}.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/reports">
                <FileBarChart2 className="size-4" aria-hidden="true" />
                {t(locale, "dashboard.fullReports")}
              </Link>
            </Button>
            {!isCollector && (
              <Button size="sm" asChild>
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
        <CardContent className="overflow-x-auto">
          {data.recentStream.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {t(locale, "dashboard.emptyStream")}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date (IST)</TableHead>
                  <TableHead>Ref #</TableHead>
                  <TableHead>Member / Voucher</TableHead>
                  <TableHead>Fund / Category</TableHead>
                  <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                  <TableHead className="text-right">
                    {t(locale, "receipt.amount")}
                  </TableHead>
                  {!isCollector && (
                    <TableHead className="text-right">PDF</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentStream.map((entry) => {
                  const isReceipt = entry.entryType === "RECEIPT";
                  return (
                    <TableRow key={`${entry.entryType}-${entry.id}`}>
                      <TableCell className="tabular-nums whitespace-nowrap text-xs">
                        {formatDateIst(entry.date, locale)}
                      </TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        <Badge variant={isReceipt ? "secondary" : "outline"}>
                          {entry.referenceNumber}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {locale === "ml" && entry.partyOrTitleMl
                            ? entry.partyOrTitleMl
                            : entry.partyOrTitle}
                        </div>
                        {entry.partyOrTitleMl && locale === "en" && (
                          <div className="lang-ml text-xs text-muted-foreground">
                            {entry.partyOrTitleMl}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {entry.categorySummaryEn}
                      </TableCell>
                      <TableCell className="text-xs">
                        {locale === "ml"
                          ? PAYMENT_LABELS[entry.paymentMethod].ml
                          : PAYMENT_LABELS[entry.paymentMethod].en}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "tabular-nums text-right font-semibold whitespace-nowrap",
                          isReceipt ? "text-success" : "text-destructive",
                        )}
                      >
                        {isReceipt
                          ? `+${formatRupeesIn(entry.inflowPaise, true)}`
                          : `-${formatRupeesIn(entry.outflowPaise, true)}`}
                      </TableCell>
                      {!isCollector && (
                        <TableCell className="text-right">
                          {isReceipt ? (
                            <Button variant="ghost" size="sm" asChild>
                              <a
                                href={`/api/exports/pdf?type=receipt&receiptId=${entry.id}&lang=bilingual`}
                                download
                                aria-label={`Download PDF for ${entry.referenceNumber}`}
                              >
                                <Download
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </a>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </TableCell>
                      )}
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
