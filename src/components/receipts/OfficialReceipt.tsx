"use client";

import { useState } from "react";
import {
  CheckCircle2,
  FileWarning,
  ImageDown,
  Loader2,
  MessageCircle,
  Printer,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExportPdfButton } from "@/components/ui/ExportPdfButton";
import type { PaymentMethod } from "@/db/schema";
import { formatDateIst } from "@/lib/dates";
import { formatRupeesIn, t } from "@/lib/i18n";
import type { ReceiptExportData } from "@/lib/reporting-engine";
import {
  downloadReceiptPngImage,
  shareReceiptOnWhatsApp,
} from "@/lib/whatsapp-share";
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
  whatsAppUrl?: string | null;
  hasWhatsAppConsent?: boolean;
  className?: string;
}

export function OfficialReceipt({
  receipt,
  initialLang,
  canDownloadPdf = true,
  whatsAppUrl,
  hasWhatsAppConsent = true,
  className,
}: OfficialReceiptProps) {
  const { locale } = usePreferences();
  const [overrideLang, setOverrideLang] = useState<ReceiptLang | null>(
    initialLang ?? null,
  );
  const lang: ReceiptLang = overrideLang ?? locale;
  const [printFormat, setPrintFormat] = useState<PrintFormat>("a5");
  const [sharingWa, setSharingWa] = useState(false);
  const [savingImage, setSavingImage] = useState(false);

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

  async function handleShareWhatsApp() {
    if (sharingWa) return;
    setSharingWa(true);
    try {
      await shareReceiptOnWhatsApp({
        receipt,
        lang,
        whatsAppUrl,
        hasWhatsAppConsent,
      });
    } finally {
      setSharingWa(false);
    }
  }

  async function handleDownloadImage() {
    if (savingImage) return;
    setSavingImage(true);
    try {
      await downloadReceiptPngImage(receipt, lang);
    } finally {
      setSavingImage(false);
    }
  }

  return (
    <div className={cn("motion-fade-up space-y-4", className)}>
      {/* Screen-only Action & Bilingual Switch Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-2xs print:hidden">
        <div
          role="group"
          aria-label="Receipt language"
          className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-1"
        >
          {(
            [
              { id: "en", label: "English" },
              { id: "ml", label: "മലയാളം" },
              { id: "bilingual", label: "EN + ML" },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setOverrideLang(option.id)}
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
            size="sm"
            disabled={sharingWa || isVoided}
            onClick={handleShareWhatsApp}
          >
            {sharingWa ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <MessageCircle className="size-4" aria-hidden="true" />
            )}
            <span>{t(locale, "receipt.shareWhatsApp")}</span>
          </Button>
          {canDownloadPdf && (
            <ExportPdfButton
              href={pdfHref}
              filename={`mahallu-receipt-${receipt.receiptNo ?? receipt.id}-${lang}.pdf`}
              label={t(locale, "receipt.downloadPdf")}
              variant="outline"
              size="sm"
              onPrintFallback={() => handlePrint("a5")}
            />
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={savingImage}
            onClick={handleDownloadImage}
          >
            {savingImage ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <ImageDown className="size-4" aria-hidden="true" />
            )}
            <span>{t(locale, "receipt.downloadImage")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handlePrint("a5")}
          >
            <Printer className="size-4" aria-hidden="true" />
            <span>{t(locale, "receipt.printA5")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => handlePrint("thermal")}
          >
            <ReceiptText className="size-4" aria-hidden="true" />
            <span>{t(locale, "receipt.printThermal")}</span>
          </Button>
        </div>
      </div>

      {/* Printable Official Receipt Sheet — Institutional Double-Border Styling */}
      <article
        aria-label={`Official Receipt ${receiptDisplay}`}
        className={cn(
          "mx-auto overflow-hidden rounded-xl border-2 border-emerald-900/20 bg-card text-card-foreground ring-4 ring-emerald-900/5 shadow-[0_2px_10px_rgba(15,23,42,0.06)] dark:border-emerald-700/40 dark:ring-emerald-500/10 print:border print:border-slate-800 print:ring-0 print:shadow-none",
          printFormat === "thermal"
            ? "max-w-[84mm] text-xs"
            : "max-w-2xl text-sm",
        )}
      >
        {/* Deep Kerala Emerald Institutional Crest Header */}
        <header className="bg-gradient-to-r from-[#064E3B] to-[#065F46] px-5 py-4 text-white">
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
                    <span>
                      {lang === "ml"
                        ? t("ml", "receipt.voided")
                        : lang === "en"
                          ? t("en", "receipt.voided")
                          : `${t("en", "receipt.voided")} / ${t("ml", "receipt.voided")}`}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    <span>
                      {lang === "ml"
                        ? t("ml", "receipt.official")
                        : lang === "en"
                          ? t("en", "receipt.official")
                          : `${t("en", "receipt.official")} / ${t("ml", "receipt.official")}`}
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
                {lang === "ml"
                  ? "റദ്ദാക്കിയ രസീത്"
                  : lang === "en"
                    ? "VOIDED RECEIPT"
                    : "VOIDED RECEIPT / റദ്ദാക്കിയ രസീത്"}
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
                  ? t("ml", "receipt.receivedFrom")
                  : lang === "en"
                    ? t("en", "receipt.receivedFrom")
                    : `${t("en", "receipt.receivedFrom")} / ${t("ml", "receipt.receivedFrom")}`}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {lang === "ml" && receipt.member.nameMl
                  ? receipt.member.nameMl
                  : receipt.member.nameEn}
                {lang === "bilingual" && receipt.member.nameMl && (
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
                  ? t("ml", "receipt.houseWard")
                  : lang === "en"
                    ? t("en", "receipt.houseWard")
                    : `${t("en", "receipt.houseWard")} / ${t("ml", "receipt.houseWard")}`}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {lang === "ml" && receipt.member.houseNameMl
                  ? receipt.member.houseNameMl
                  : receipt.member.houseNameEn}
                {lang === "bilingual" && receipt.member.houseNameMl && (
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
                  ? t("ml", "receipt.dateIst")
                  : lang === "en"
                    ? t("en", "receipt.dateIst")
                    : `${t("en", "receipt.dateIst")} / ${t("ml", "receipt.dateIst")}`}
              </dt>
              <dd className="tabular-nums mt-0.5 font-semibold text-foreground">
                {formatDateIst(receipt.paidDate, lang === "ml" ? "ml" : "en")}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {lang === "ml"
                  ? t("ml", "receipt.paymentMode")
                  : lang === "en"
                    ? t("en", "receipt.paymentMode")
                    : `${t("en", "receipt.paymentMode")} / ${t("ml", "receipt.paymentMode")}`}
              </dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                <span>
                  {lang === "ml" ? modeLabel.ml : modeLabel.en}
                </span>{" "}
                {lang === "bilingual" && (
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
                      ? t("ml", "receipt.fundHead")
                      : lang === "en"
                        ? t("en", "receipt.fundHead")
                        : `${t("en", "receipt.fundHead")} / ${t("ml", "receipt.fundHead")}`}
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold">
                    {lang === "ml"
                      ? t("ml", "receipt.period")
                      : lang === "en"
                        ? t("en", "receipt.period")
                        : `${t("en", "receipt.period")} / ${t("ml", "receipt.period")}`}
                  </th>
                  <th className="px-3 py-2 text-right text-xs font-semibold">
                    {lang === "ml"
                      ? t("ml", "receipt.amount")
                      : lang === "en"
                        ? t("en", "receipt.amount")
                        : `${t("en", "receipt.amount")} / ${t("ml", "receipt.amount")}`}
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
                      {formatRupeesIn(alloc.allocatedPaise, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-primary bg-secondary/70 font-bold text-secondary-foreground">
                  <td colSpan={3} className="px-3 py-2.5">
                    {lang === "ml"
                      ? t("ml", "receipt.totalReceived")
                      : lang === "en"
                        ? t("en", "receipt.totalReceived")
                        : `${t("en", "receipt.totalReceived")} / ${t("ml", "receipt.totalReceived")}`}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-base">
                    {formatRupeesIn(receipt.totalAmountPaise, true)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Amount in Words (English + Malayalam) */}
          <div className="rounded-lg border border-border border-l-4 border-l-primary bg-muted/40 px-4 py-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {lang === "ml"
                ? t("ml", "receipt.amountWords")
                : lang === "en"
                  ? t("en", "receipt.amountWords")
                  : `${t("en", "receipt.amountWords")} / ${t("ml", "receipt.amountWords")}`}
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
                  ? `${t("ml", "receipt.remainingBalance")}:`
                  : `${t("en", "receipt.remainingBalance")}:`}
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
                  ? formatRupeesIn(receipt.remainingVariBalancePaise, true)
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
                  {t(lang === "ml" ? "ml" : "en", "receipt.collectedBy")}:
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
            <div className="min-w-40 text-right">
              {org.presidentSignatureDataUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={org.presidentSignatureDataUrl}
                    alt={org.presidentSignatoryName || org.presidentSignatoryTitle}
                    className="mb-1 ml-auto max-h-12 w-auto object-contain"
                  />
                  <div className="border-t border-foreground/70 pt-1 font-semibold text-foreground">
                    {org.presidentSignatoryName || org.presidentSignatoryTitle}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {org.presidentSignatoryTitle || "President"}
                    {org.presidentSignatoryName
                      ? ` · ${
                          lang === "ml"
                            ? t("ml", "receipt.authorizedSignatory")
                            : t("en", "receipt.authorizedSignatory")
                        }`
                      : ""}
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-6 border-t border-dashed border-foreground/50 pt-1 font-semibold text-foreground">
                    {org.presidentSignatoryName ||
                      org.presidentSignatoryTitle ||
                      "President"}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {lang === "ml"
                      ? t("ml", "receipt.authorizedSignatory")
                      : t("en", "receipt.authorizedSignatory")}
                  </p>
                </>
              )}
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
