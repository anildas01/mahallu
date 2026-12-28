"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileWarning,
  Printer,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { PaymentMethod } from "@/db/schema";
import { formatDateIst, formatInrFromPaise } from "@/lib/dates";
import type { ReceiptExportData } from "@/lib/reporting-engine";
import { cn } from "@/lib/utils";

type ReceiptLang = "bilingual" | "en" | "ml";
type PrintFormat = "a5" | "thermal";

const MODE_LABELS: Record<PaymentMethod, { en: string; ml: string }> = {
  CASH: { en: "Cash", ml: "ക്യാഷ്" },
  UPI: { en: "UPI / GPay", ml: "യുപിഐ" },
  BANK_TRANSFER: { en: "Bank Transfer", ml: "ബാങ്ക് ട്രാൻസ്ഫർ" },
  CHEQUE: { en: "Cheque", ml: "ചെക്ക്" },
};

export interface OfficialReceiptProps {
  receipt: ReceiptExportData;
  initialLang?: ReceiptLang;
  canDownloadPdf?: boolean;
  className?: string;
}

export function OfficialReceipt({
  receipt,
  initialLang = "bilingual",
  canDownloadPdf = true,
  className,
}: OfficialReceiptProps) {
  const [lang, setLang] = useState<ReceiptLang>(initialLang);
  const [printFormat, setPrintFormat] = useState<PrintFormat>("a5");

  const org = receipt.organization;
  const receiptDisplay =
    receipt.receiptNo !== null
      ? `#${receipt.receiptNo}`
      : `Legacy #${receipt.id}`;
  const modeLabel = MODE_LABELS[receipt.paymentMethod];
  const isVoided = receipt.status === "VOIDED";
  const pdfHref = `/api/exports/pdf?type=receipt&receiptId=${receipt.id}&lang=${lang}`;

  function handlePrint(format: PrintFormat) {
    setPrintFormat(format);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        window.print();
      }, 60);
    }
  }

  return (
    <div className={cn("space-y-4", className)}>
      {/* Screen-only Action & Bilingual Switch Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-2xs print:hidden">
        <div
          role="group"
          aria-label="Receipt language"
          className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-1"
        >
          {(
            [
              { id: "bilingual", label: "EN | മല" },
              { id: "en", label: "English" },
              { id: "ml", label: "മലയാളം" },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setLang(option.id)}
              aria-pressed={lang === option.id}
              className={cn(
                "min-h-9 cursor-pointer rounded-md px-3 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                option.id === "ml" && "lang-ml",
                lang === option.id
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handlePrint("a5")}
          >
            <Printer className="size-4" aria-hidden="true" />
            Print A5
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handlePrint("thermal")}
          >
            <ReceiptText className="size-4" aria-hidden="true" />
            Print 80mm Thermal
          </Button>
          {canDownloadPdf && (
            <Button size="sm" asChild>
              <a href={pdfHref} download>
                <Download className="size-4" aria-hidden="true" />
                Download PDF
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* Printable Official Receipt Sheet */}
      <article
        aria-label={`Official Receipt ${receiptDisplay}`}
        className={cn(
          "mx-auto overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-sm print:border-0 print:shadow-none",
          printFormat === "thermal"
            ? "max-w-[84mm] text-xs"
            : "max-w-2xl text-sm",
        )}
      >
        {/* Emerald Crest Header */}
        <header className="bg-primary px-5 py-4 text-primary-foreground">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-foreground/15 text-primary-foreground print:hidden">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <div className="space-y-0.5">
                {lang !== "ml" && (
                  <h2 className="text-base font-bold tracking-tight sm:text-lg">
                    {org.mahalluNameEn}
                  </h2>
                )}
                {lang !== "en" && (
                  <p className="lang-ml text-sm font-semibold text-primary-foreground/95 sm:text-base">
                    {org.mahalluNameMl}
                  </p>
                )}
                <p className="text-xs text-primary-foreground/85">
                  {lang !== "ml" ? org.addressEn : ""}
                  {lang === "bilingual" ? " · " : ""}
                  {lang !== "en" ? (
                    <span className="lang-ml">{org.addressMl}</span>
                  ) : null}
                  {org.registrationNo ? ` · Reg: ${org.registrationNo}` : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 text-right">
              <Badge
                variant={isVoided ? "destructive" : "secondary"}
                className="font-bold"
              >
                {isVoided ? (
                  <>
                    <FileWarning className="size-3" aria-hidden="true" />
                    <span>VOIDED / റദ്ദാക്കിയത്</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    <span>
                      {lang === "ml"
                        ? "ഔദ്യോഗിക രസീത്"
                        : lang === "en"
                          ? "OFFICIAL RECEIPT"
                          : "OFFICIAL RECEIPT / ഔദ്യോഗിക രസീത്"}
                    </span>
                  </>
                )}
              </Badge>
              <span className="tabular-nums text-base font-bold">
                {receiptDisplay}
              </span>
              <span className="tabular-nums text-xs text-primary-foreground/85">
                Book {receipt.bookNo} · Page {receipt.pageNo}
              </span>
            </div>
          </div>
        </header>

        <div className="space-y-4 p-5">
          {isVoided && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
            >
              <p className="font-bold">
                VOIDED RECEIPT{" "}
                <span className="lang-ml">/ റദ്ദാക്കിയ രസീത്</span>
              </p>
              {receipt.voidReason && (
                <p className="mt-0.5">Reason: {receipt.voidReason}</p>
              )}
              {receipt.voidedByName && (
                <p className="mt-0.5">
                  Voided by {receipt.voidedByName}
                  {receipt.voidedAt
                    ? ` on ${formatDateIst(receipt.voidedAt, "en")}`
                    : ""}
                </p>
              )}
            </div>
          )}

          {/* Member, Household & Payment Metadata */}
          <dl className="grid gap-3 rounded-lg border border-border bg-muted/40 p-3.5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {lang === "ml"
                  ? "പേര്"
                  : lang === "en"
                    ? "Received From"
                    : "Received From / പേര്"}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {receipt.member.nameEn}
                {receipt.member.nameMl && (
                  <span className="lang-ml block text-xs font-medium text-primary">
                    {receipt.member.nameMl}
                  </span>
                )}
                {receipt.member.memberCode && (
                  <span className="tabular-nums block text-xs text-muted-foreground">
                    ID: {receipt.member.memberCode}
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {lang === "ml"
                  ? "വീട്ടുപേര് & വാർഡ്"
                  : lang === "en"
                    ? "House & Ward"
                    : "House & Ward / വീട്ടുപേര്"}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {receipt.member.houseNameEn}
                {receipt.member.houseNameMl && (
                  <span className="lang-ml block text-xs font-medium text-primary">
                    {receipt.member.houseNameMl}
                  </span>
                )}
                <span className="tabular-nums block text-xs text-muted-foreground">
                  {[
                    receipt.member.wardNo
                      ? `Ward ${receipt.member.wardNo}`
                      : null,
                    receipt.member.houseNo
                      ? `House #${receipt.member.houseNo}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Mahallu Register"}
                </span>
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {lang === "ml"
                  ? "തീയതി (IST)"
                  : lang === "en"
                    ? "Receipt Date (IST)"
                    : "Receipt Date / തീയതി (IST)"}
              </dt>
              <dd className="tabular-nums mt-0.5 font-semibold text-foreground">
                {formatDateIst(receipt.paidDate, "en")}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {lang === "ml"
                  ? "പണമടച്ച രീതി"
                  : lang === "en"
                    ? "Payment Mode"
                    : "Payment Mode / രീതി"}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                <span>{modeLabel.en}</span>{" "}
                {lang !== "en" && (
                  <span className="lang-ml text-xs font-medium text-muted-foreground">
                    ({modeLabel.ml})
                  </span>
                )}
                {receipt.utrReference && (
                  <span className="tabular-nums block text-xs text-muted-foreground">
                    UTR / Ref: {receipt.utrReference}
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {/* Itemized Fund Allocations Table */}
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-primary text-primary-foreground">
                  <th className="w-10 px-3 py-2 text-xs font-semibold">#</th>
                  <th className="px-3 py-2 text-xs font-semibold">
                    {lang === "ml"
                      ? "ഫണ്ട് വിഭാഗം"
                      : lang === "en"
                        ? "Fund Head"
                        : "Fund Head / ഫണ്ട്"}
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold">
                    {lang === "ml"
                      ? "കാലയളവ്"
                      : lang === "en"
                        ? "Period"
                        : "Period / മാസം"}
                  </th>
                  <th className="px-3 py-2 text-right text-xs font-semibold">
                    {lang === "ml"
                      ? "തുക"
                      : lang === "en"
                        ? "Amount"
                        : "Amount / തുക"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {receipt.allocations.map((alloc, index) => (
                  <tr
                    key={alloc.id}
                    className="border-b border-border last:border-b-0 odd:bg-card even:bg-muted/30"
                  >
                    <td className="tabular-nums px-3 py-2.5 text-xs text-muted-foreground">
                      {index + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      {lang !== "ml" && (
                        <span className="font-medium text-foreground">
                          {alloc.fundNameEn}
                        </span>
                      )}
                      {lang !== "en" && (
                        <span
                          className={cn(
                            "lang-ml block",
                            lang === "ml"
                              ? "font-medium text-foreground"
                              : "text-xs text-muted-foreground",
                          )}
                        >
                          {alloc.fundNameMl}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {lang === "ml" ? (
                        <span className="lang-ml">{alloc.periodLabelMl}</span>
                      ) : lang === "en" ? (
                        alloc.periodLabelEn
                      ) : (
                        <>
                          <span>{alloc.periodLabelEn}</span>
                          {alloc.billingMonth && (
                            <span className="lang-ml ml-1 text-muted-foreground">
                              ({alloc.periodLabelMl})
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-foreground">
                      {formatInrFromPaise(alloc.allocatedPaise, {
                        showDecimals: true,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-primary bg-secondary/70 font-bold text-secondary-foreground">
                  <td colSpan={3} className="px-3 py-2.5">
                    {lang === "ml"
                      ? "ആകെ തുക"
                      : lang === "en"
                        ? "Total Received"
                        : "Total Received / ആകെ തുക"}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-base">
                    {formatInrFromPaise(receipt.totalAmountPaise, {
                      showDecimals: true,
                    })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Amount in Words (English + Malayalam) */}
          <div className="rounded-lg border border-border border-l-4 border-l-primary bg-muted/40 px-4 py-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {lang === "ml"
                ? "അക്ഷരത്തിൽ"
                : lang === "en"
                  ? "Amount in Words"
                  : "Amount in Words / അക്ഷരത്തിൽ"}
            </p>
            {lang !== "ml" && (
              <p className="mt-1 font-semibold text-foreground">
                {receipt.amountWordsEn}
              </p>
            )}
            {lang !== "en" && (
              <p className="lang-ml mt-0.5 font-semibold text-primary">
                {receipt.amountWordsMl}
              </p>
            )}
          </div>

          {/* Remaining Vari Balance & Remarks */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-2.5 text-xs">
            <div>
              <span className="font-semibold text-muted-foreground">
                {lang === "ml"
                  ? "ബാക്കി മാസവരി കുടിശ്ശിക:"
                  : "Remaining Monthly Vari Balance:"}
              </span>{" "}
              <span
                className={cn(
                  "tabular-nums font-bold",
                  receipt.remainingVariBalancePaise > 0
                    ? "text-warning"
                    : "text-success",
                )}
              >
                {receipt.remainingVariBalancePaise > 0
                  ? formatInrFromPaise(receipt.remainingVariBalancePaise, {
                      showDecimals: true,
                    })
                  : "₹0.00 (Up to date)"}
              </span>
            </div>
            {receipt.remarks && (
              <p className="text-muted-foreground">Remarks: {receipt.remarks}</p>
            )}
          </div>

          {/* Collector & Authorized Signatory Footer */}
          <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4 text-xs text-muted-foreground">
            <div className="space-y-1">
              <p>
                <span className="font-semibold text-foreground">
                  Collected By:
                </span>{" "}
                {receipt.collector.name}
                {receipt.collector.collectorCode
                  ? ` (${receipt.collector.collectorCode})`
                  : ""}
              </p>
              <p>
                Immutable ledger receipt {receiptDisplay} · Book{" "}
                {receipt.bookNo} / Page {receipt.pageNo}
              </p>
            </div>
            <div className="min-w-36 text-right">
              <div className="mt-6 border-t border-foreground/60 pt-1 font-semibold text-foreground">
                {lang === "ml"
                  ? "അംഗീകൃത ഒപ്പ്"
                  : "Authorized Signatory"}
              </div>
            </div>
          </footer>

          {/* DPDP Act 2023 Footer */}
          <div className="border-t border-dashed border-border pt-2.5 text-[11px] text-muted-foreground">
            DPDP Act 2023 Notice (v{org.privacyPolicyVersion}): Data Grievance
            Officer —{" "}
            <span className="font-medium text-foreground">
              {org.grievanceOfficerName}
            </span>{" "}
            ({org.grievanceOfficerContact}). Financial receipts are retained for
            statutory Mahallu audit compliance.
          </div>
        </div>
      </article>
    </div>
  );
}
