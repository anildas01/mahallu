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
import { formatDateIst, formatInrFromPaise } from "@/lib/dates";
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
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">{roleMeta.en}</Badge>
            <Badge variant="outline" className="lang-ml">
              {roleMeta.ml}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {currentMonthMeta.en} {data.year}
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {isCollector
              ? "Field Collector Desk"
              : data.organization.mahalluNameEn}
          </h1>
          <p className="lang-ml text-sm font-medium text-primary sm:text-base">
            {isCollector
              ? "ഫീൽഡ് പിരിവ് ഡെസ്ക് — എന്റെ പിരിവും വാർഡ് കുടിശ്ശികയും"
              : `${data.organization.mahalluNameMl} — ട്രഷറി ഡാഷ്‌ബോർഡ്`}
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
                    {m.en}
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
                  <SelectValue placeholder="Ward" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Wards</SelectItem>
                  {data.availableWards.map((w) => (
                    <SelectItem key={w} value={w}>
                      Ward {w}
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
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>My Collections</span>
                <Wallet className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-primary">
                {formatInrFromPaise(data.cashbook.periodInflowsPaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block text-primary">എന്റെ ആകെ പിരിവ്</span>
              <span className="tabular-nums">
                {data.cashbook.receiptCount} posted receipts in{" "}
                {currentMonthMeta.en}
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>My Cash Hand-in</span>
                <Banknote className="size-4 text-success" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatInrFromPaise(cashInflows, { showDecimals: true })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">ക്യാഷ് പിരിവ്</span>
              <span className="tabular-nums">
                {data.cashbook.byPaymentMethod.CASH.receiptCount} cash receipts
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>My UPI &amp; Digital</span>
                <Smartphone className="size-4 text-info" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatInrFromPaise(upiInflows + bankInflows + chequeInflows, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">യുപിഐ / ബാങ്ക് പിരിവ്</span>
              <span className="tabular-nums">
                UPI: {formatInrFromPaise(upiInflows)}
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>
                  {data.wardNo ? `Ward ${data.wardNo} Pending` : "Vari Pending"}
                </span>
                <ReceiptText
                  className="size-4 text-warning"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-warning">
                {formatInrFromPaise(data.dues.totalPendingPaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">മാസവരി കുടിശ്ശിക</span>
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
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>Opening Balance</span>
                <Landmark className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-foreground">
                {formatInrFromPaise(data.cashbook.openingBalancePaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">പ്രാരംഭ ബാലൻസ്</span>
              <span>As of {data.startDate} (IST)</span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>Monthly Inflows</span>
                <ArrowDownLeft
                  className="size-4 text-success"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-success">
                {formatInrFromPaise(data.cashbook.periodInflowsPaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">മാസത്തെ വരവ്</span>
              <span className="tabular-nums">
                {data.cashbook.receiptCount} posted receipts
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>Monthly Outflows</span>
                <ArrowUpRight
                  className="size-4 text-destructive"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-destructive">
                {formatInrFromPaise(data.cashbook.periodOutflowsPaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <span className="lang-ml block">മാസത്തെ ചെലവ്</span>
              <span className="tabular-nums">
                {data.cashbook.expenseCount} expense vouchers
              </span>
            </CardContent>
          </Card>

          <Card className="border-primary/35 bg-secondary/25">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase">
                <span>Closing Balance</span>
                <Wallet className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="tabular-nums text-2xl font-bold text-primary">
                {formatInrFromPaise(data.cashbook.closingBalancePaise, {
                  showDecimals: true,
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-muted-foreground">
              <span className="lang-ml block text-primary">അന്തിമ ബാലൻസ്</span>
              <div className="flex items-center justify-between gap-2">
                <span>Vari Arrears:</span>
                <span className="tabular-nums font-semibold text-warning">
                  {formatInrFromPaise(data.dues.totalPendingPaise, {
                    showDecimals: true,
                  })}
                </span>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Payment Mode Split + 6 V1 Fund Heads */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* Cash vs UPI / Digital Split */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {isCollector
                ? "My Collection Mode Split (Cash vs UPI)"
                : "Cash vs UPI & Bank Split"}
            </CardTitle>
            <CardDescription className="lang-ml">
              പെയ്മെന്റ് മോഡ് അടിസ്ഥാനത്തിലുള്ള കണക്ക് (
              {currentMonthMeta.ml} {data.year})
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Proportional Visual Bar */}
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
                  Cash {pct(cashInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-info" />
                  UPI {pct(upiInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-accent" />
                  Bank {pct(bankInflows)}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-warning" />
                  Cheque {pct(chequeInflows)}%
                </span>
              </div>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Inflows</TableHead>
                  {!isCollector && (
                    <>
                      <TableHead className="text-right">Outflows</TableHead>
                      <TableHead className="text-right">Closing</TableHead>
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
                          {PAYMENT_LABELS[method].en}
                        </div>
                        <div className="lang-ml text-xs text-muted-foreground">
                          {PAYMENT_LABELS[method].ml}
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums text-right font-medium text-success">
                        {formatInrFromPaise(row.inflowsPaise, {
                          showDecimals: true,
                        })}
                      </TableCell>
                      {!isCollector && (
                        <>
                          <TableCell className="tabular-nums text-right text-destructive">
                            {formatInrFromPaise(row.outflowsPaise, {
                              showDecimals: true,
                            })}
                          </TableCell>
                          <TableCell className="tabular-nums text-right font-semibold text-foreground">
                            {formatInrFromPaise(row.closingBalancePaise, {
                              showDecimals: true,
                            })}
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* 6 Locked V1 Fund Categories */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              6 V1 Fund Heads Breakdown
            </CardTitle>
            <CardDescription className="lang-ml">
              ആറ് മഹല്ല് ഫണ്ട് വിഭാഗങ്ങളുടെ പ്രതിമാസ വിവരണം
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fund Category</TableHead>
                  <TableHead className="text-right">Inflows</TableHead>
                  {!isCollector && (
                    <>
                      <TableHead className="text-right">Outflows</TableHead>
                      <TableHead className="text-right">Net</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.cashbook.byFundCategory.map((fund) => (
                  <TableRow key={fund.code}>
                    <TableCell>
                      <div className="font-medium text-foreground">
                        {fund.nameEn}
                      </div>
                      <div className="lang-ml text-xs text-muted-foreground">
                        {fund.nameMl}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums text-right font-medium text-success">
                      {formatInrFromPaise(fund.inflowsPaise, {
                        showDecimals: true,
                      })}
                    </TableCell>
                    {!isCollector && (
                      <>
                        <TableCell className="tabular-nums text-right text-destructive">
                          {formatInrFromPaise(fund.outflowsPaise, {
                            showDecimals: true,
                          })}
                        </TableCell>
                        <TableCell className="tabular-nums text-right font-semibold text-foreground">
                          {formatInrFromPaise(fund.netPaise, {
                            showDecimals: true,
                          })}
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
                ? "My Recent Receipts Stream"
                : "Monthly Cashbook Stream"}
            </CardTitle>
            <CardDescription>
              Reconciled 1:1 with Monthly &amp; Yearly Cashbook (IST half-open
              bounds {data.startDate} to &lt; {data.endDate}).
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/reports">
                <FileBarChart2 className="size-4" aria-hidden="true" />
                Full Reports
              </Link>
            </Button>
            {!isCollector && (
              <Button size="sm" asChild>
                <a
                  href={`/api/exports/pdf?type=cashbook&year=${data.year}&month=${data.month}&lang=bilingual`}
                  download
                >
                  <Download className="size-4" aria-hidden="true" />
                  Export PDF
                </a>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {data.recentStream.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              No posted ledger entries recorded for {currentMonthMeta.en}{" "}
              {data.year}.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date (IST)</TableHead>
                  <TableHead>Ref #</TableHead>
                  <TableHead>Member / Voucher</TableHead>
                  <TableHead>Fund / Category</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {!isCollector && <TableHead className="text-right">PDF</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentStream.map((entry) => {
                  const isReceipt = entry.entryType === "RECEIPT";
                  return (
                    <TableRow key={`${entry.entryType}-${entry.id}`}>
                      <TableCell className="tabular-nums whitespace-nowrap text-xs">
                        {formatDateIst(entry.date, "en")}
                      </TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        <Badge variant={isReceipt ? "secondary" : "outline"}>
                          {entry.referenceNumber}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {entry.partyOrTitle}
                        </div>
                        {entry.partyOrTitleMl && (
                          <div className="lang-ml text-xs text-muted-foreground">
                            {entry.partyOrTitleMl}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {entry.categorySummaryEn}
                      </TableCell>
                      <TableCell className="text-xs">
                        {PAYMENT_LABELS[entry.paymentMethod].en}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "tabular-nums text-right font-semibold whitespace-nowrap",
                          isReceipt ? "text-success" : "text-destructive",
                        )}
                      >
                        {isReceipt
                          ? `+${formatInrFromPaise(entry.inflowPaise, { showDecimals: true })}`
                          : `-${formatInrFromPaise(entry.outflowPaise, { showDecimals: true })}`}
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
                                <Download className="size-3.5" aria-hidden="true" />
                              </a>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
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
