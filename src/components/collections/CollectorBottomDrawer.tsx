"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ImageDown,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  ShieldAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { recordReceiptAction } from "@/actions/receipt.actions";
import { getReceiptForOfficialViewAction } from "@/actions/report.actions";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExportPdfButton } from "@/components/ui/ExportPdfButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupeesToPaise } from "@/lib/dates";
import { formatRupeesIn, t } from "@/lib/i18n";
import {
  buildUpiPayUri,
  formatBillingPeriodLabel,
  LEDGER_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type CollectionOrgSettingsDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type PendingCollectionMemberDto,
  type ReceiptSummaryDto,
} from "@/lib/ledger-validation";
import { generateUpiQrDataUrl } from "@/lib/upi-qr";
import {
  downloadReceiptPngImage,
  shareReceiptOnWhatsApp,
} from "@/lib/whatsapp-share";
import { cn } from "@/lib/utils";

interface VariMonthLine {
  key: string;
  year: number;
  month: number;
  label: string;
  duePaise: number;
  paidPaise: number;
  remainingPaise: number;
  isAdvance: boolean;
  selected: boolean;
  amountRupees: string;
}

interface CollectorBottomDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: PendingCollectionMemberDto | null;
  fundCategories: FundCategoryDto[];
  orgSettings: CollectionOrgSettingsDto;
  currentIstDate: string;
  canDownloadPdf?: boolean;
  onSuccess: (receipt: ReceiptSummaryDto) => void;
  onViewReceipt?: (receiptId: number) => void;
}

function paiseToRupeesInput(paise: number): string {
  const whole = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, "0")}`;
}

function advanceYearMonthBy(
  startYear: number,
  startMonth: number,
  offset: number,
): { year: number; month: number } {
  const totalMonths = startYear * 12 + (startMonth - 1) + offset;
  return {
    year: Math.floor(totalMonths / 12),
    month: (totalMonths % 12) + 1,
  };
}

function buildInitialVariLines(
  member: PendingCollectionMemberDto | null,
): VariMonthLine[] {
  if (!member) {
    return [];
  }
  return member.pendingMonths.map((pm, index) => ({
    key: `${pm.year}-${String(pm.month).padStart(2, "0")}`,
    year: pm.year,
    month: pm.month,
    label: pm.label,
    duePaise: pm.duePaise,
    paidPaise: pm.paidPaise,
    remainingPaise: pm.remainingPaise,
    isAdvance: false,
    // Pre-select the oldest pending month for 1-tap collection
    selected: index === 0,
    amountRupees: paiseToRupeesInput(pm.remainingPaise),
  }));
}

export function CollectorBottomDrawer({
  open,
  onOpenChange,
  member,
  fundCategories,
  orgSettings,
  currentIstDate,
  canDownloadPdf = true,
  onSuccess,
  onViewReceipt,
}: CollectorBottomDrawerProps) {
  const { locale } = usePreferences();
  const [paymentMethod, setPaymentMethod] =
    useState<LedgerPaymentMethod>("CASH");
  const [utrReference, setUtrReference] = useState("");
  const [paidDate, setPaidDate] = useState(currentIstDate);
  const [remarks, setRemarks] = useState("");

  const [variLines, setVariLines] = useState<VariMonthLine[]>(() =>
    buildInitialVariLines(member),
  );
  const [activeFunds, setActiveFunds] = useState<Record<string, boolean>>(() => ({
    MONTHLY_VARI: true,
  }));
  const [otherFundRupees, setOtherFundRupees] = useState<Record<string, string>>(
    {},
  );

  // One stable client idempotencyKey per submission intent (prevents double-tap charges)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    globalThis.crypto.randomUUID(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedReceipt, setSavedReceipt] = useState<ReceiptSummaryDto | null>(
    null,
  );

  // Free client-side UPI QR panel state
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedVpa, setCopiedVpa] = useState(false);

  const nonVariFunds = useMemo(
    () => fundCategories.filter((f) => !f.requiresBillingPeriod),
    [fundCategories],
  );

  const variFund = useMemo(
    () => fundCategories.find((f) => f.requiresBillingPeriod) ?? null,
    [fundCategories],
  );

  const liveAllocationPreview = useMemo(() => {
    const allocations: Array<{
      fundCategoryCode: string;
      billingYear?: number | null;
      billingMonth?: number | null;
      amountPaise: number;
    }> = [];
    let totalPaiseBig = 0n;
    let hasAdvance = false;
    let parseError: string | null = null;

    if (activeFunds.MONTHLY_VARI) {
      for (const line of variLines) {
        if (!line.selected) {
          continue;
        }
        try {
          const paiseBig = rupeesToPaise(line.amountRupees);
          if (paiseBig <= 0n) {
            parseError = `Enter a positive amount for ${line.label}.`;
            break;
          }
          if (paiseBig > BigInt(line.remainingPaise)) {
            parseError = `${line.label} cannot exceed ${formatRupeesIn(line.remainingPaise)}.`;
            break;
          }
          totalPaiseBig += paiseBig;
          if (line.isAdvance) {
            hasAdvance = true;
          }
          allocations.push({
            fundCategoryCode: "MONTHLY_VARI",
            billingYear: line.year,
            billingMonth: line.month,
            amountPaise: Number(paiseBig),
          });
        } catch {
          parseError = `Invalid rupee amount for ${line.label}.`;
          break;
        }
      }
    }

    if (!parseError) {
      for (const fund of nonVariFunds) {
        if (!activeFunds[fund.code]) {
          continue;
        }
        const raw = (otherFundRupees[fund.code] ?? "").trim();
        if (!raw) {
          continue;
        }
        try {
          const paiseBig = rupeesToPaise(raw);
          if (paiseBig <= 0n) {
            parseError = `Enter a positive amount for ${fund.nameEn}.`;
            break;
          }
          totalPaiseBig += paiseBig;
          allocations.push({
            fundCategoryCode: fund.code,
            billingYear: null,
            billingMonth: null,
            amountPaise: Number(paiseBig),
          });
        } catch {
          parseError = `Invalid rupee amount for ${fund.nameEn}.`;
          break;
        }
      }
    }

    return {
      allocations,
      totalPaise: Number(totalPaiseBig),
      hasAdvance,
      parseError,
    };
  }, [activeFunds, nonVariFunds, otherFundRupees, variLines]);

  const upiUri = useMemo(() => {
    if (!member) {
      return null;
    }
    return buildUpiPayUri({
      vpa: orgSettings.upiVpa,
      payeeName: orgSettings.upiPayeeName || orgSettings.mahalluNameEn,
      amountPaise:
        liveAllocationPreview.totalPaise > 0
          ? liveAllocationPreview.totalPaise
          : undefined,
      note: `Mahallu Vari ${member.memberCode ?? member.nameEn}`,
    });
  }, [
    liveAllocationPreview.totalPaise,
    member,
    orgSettings.mahalluNameEn,
    orgSettings.upiPayeeName,
    orgSettings.upiVpa,
  ]);

  useEffect(() => {
    if (!showQr || !upiUri) {
      return;
    }
    let cancelled = false;
    generateUpiQrDataUrl(upiUri, { width: 200, margin: 1 })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
          setQrError("Unable to render UPI QR code.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showQr, upiUri]);

  function refreshSubmissionKeyOnEdit() {
    if (submitError) {
      setSubmitError(null);
      setIdempotencyKey(globalThis.crypto.randomUUID());
    }
  }

  function handleToggleFund(code: string) {
    refreshSubmissionKeyOnEdit();
    setActiveFunds((prev) => ({
      ...prev,
      [code]: !prev[code],
    }));
  }

  function handleToggleVariMonth(key: string) {
    refreshSubmissionKeyOnEdit();
    setVariLines((prev) =>
      prev.map((line) =>
        line.key === key ? { ...line, selected: !line.selected } : line,
      ),
    );
  }

  function handleVariAmountChange(key: string, value: string) {
    refreshSubmissionKeyOnEdit();
    setVariLines((prev) =>
      prev.map((line) =>
        line.key === key
          ? { ...line, amountRupees: value, selected: true }
          : line,
      ),
    );
  }

  function handleAddAdvanceMonths(count: 1 | 3 | 6) {
    if (!member) {
      return;
    }
    refreshSubmissionKeyOnEdit();
    setActiveFunds((prev) => ({ ...prev, MONTHLY_VARI: true }));
    setVariLines((prev) => {
      const existingKeys = new Set(prev.map((l) => l.key));
      const additions: VariMonthLine[] = [];

      let offset = 0;
      let added = 0;
      while (added < count && offset < 36) {
        const ym = advanceYearMonthBy(
          member.nextAdvanceYear,
          member.nextAdvanceMonth,
          offset,
        );
        const key = `${ym.year}-${String(ym.month).padStart(2, "0")}`;
        offset += 1;
        if (existingKeys.has(key)) {
          continue;
        }
        existingKeys.add(key);
        additions.push({
          key,
          year: ym.year,
          month: ym.month,
          label: formatBillingPeriodLabel(ym.year, ym.month),
          duePaise: member.currentMonthlyPaise,
          paidPaise: 0,
          remainingPaise: member.currentMonthlyPaise,
          isAdvance: true,
          selected: true,
          amountRupees: paiseToRupeesInput(member.currentMonthlyPaise),
        });
        added += 1;
      }

      return [...prev, ...additions];
    });
  }

  async function handleCopyVpa() {
    if (!orgSettings.upiVpa) {
      return;
    }
    try {
      await navigator.clipboard.writeText(orgSettings.upiVpa);
      setCopiedVpa(true);
      toast.success("UPI ID copied.");
      setTimeout(() => setCopiedVpa(false), 1800);
    } catch {
      toast.error("Unable to copy UPI ID.");
    }
  }

  async function handleSubmit() {
    if (!member || submitting) {
      return;
    }

    if (liveAllocationPreview.parseError) {
      setSubmitError(liveAllocationPreview.parseError);
      return;
    }

    if (liveAllocationPreview.allocations.length === 0) {
      setSubmitError(
        "Select at least one pending/advance month or enter a fund contribution amount.",
      );
      return;
    }

    setSubmitError(null);
    setSubmitting(true);

    try {
      const result = await recordReceiptAction({
        idempotencyKey,
        memberId: member.memberId,
        paymentMethod,
        utrReference:
          paymentMethod === "CASH" ? null : utrReference.trim() || null,
        paidDate,
        remarks: remarks.trim() || null,
        allowAdvance: liveAllocationPreview.hasAdvance,
        allocations: liveAllocationPreview.allocations,
      });

      if (!result.ok) {
        setSubmitError(result.error.message);
        toast.error(result.error.message);
        return;
      }

      setSavedReceipt(result.data);
      toast.success(
        result.data.deduplicated
          ? `Receipt #${result.data.receiptNo ?? "—"} already recorded (deduplicated).`
          : `Receipt #${result.data.receiptNo ?? "—"} saved for ${formatRupeesIn(result.data.totalAmountPaise)}.`,
      );
      onSuccess(result.data);
    } catch {
      const fallback = "Unable to save receipt. Please try again.";
      setSubmitError(fallback);
      toast.error(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  const [sharingWa, setSharingWa] = useState(false);
  const [savingImage, setSavingImage] = useState(false);

  async function handleOpenWhatsApp() {
    if (!savedReceipt || sharingWa) return;
    setSharingWa(true);
    try {
      const res = await getReceiptForOfficialViewAction({
        receiptId: savedReceipt.id,
      });
      if (!res.ok) {
        if (savedReceipt.hasWhatsAppConsent && savedReceipt.whatsAppUrl) {
          window.open(savedReceipt.whatsAppUrl, "_blank", "noopener,noreferrer");
        } else {
          toast.error(res.error.message);
        }
        return;
      }
      await shareReceiptOnWhatsApp({
        receipt: res.data,
        lang: locale,
        whatsAppUrl: savedReceipt.whatsAppUrl,
        hasWhatsAppConsent: savedReceipt.hasWhatsAppConsent,
      });
    } catch {
      toast.error("Unable to share receipt image right now.");
    } finally {
      setSharingWa(false);
    }
  }

  async function handleDownloadImage() {
    if (!savedReceipt || savingImage) return;
    setSavingImage(true);
    try {
      const res = await getReceiptForOfficialViewAction({
        receiptId: savedReceipt.id,
      });
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      await downloadReceiptPngImage(res.data, locale);
    } catch {
      toast.error("Unable to download receipt image right now.");
    } finally {
      setSavingImage(false);
    }
  }

  if (!member) {
    return null;
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] transition-opacity duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />

        <DialogPrimitive.Content
          aria-describedby="collector-drawer-desc"
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none",
            "duration-200 ease-[cubic-bezier(0.2,0,0,1)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:data-[state=closed]:slide-out-to-bottom-0 sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95",
          )}
        >
          {/* Sticky Drawer Header */}
          <div className="shrink-0 border-b border-border px-4 pt-3 pb-3 sm:px-5">
            <div
              className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-border sm:hidden"
              aria-hidden="true"
            />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <DialogPrimitive.Title className="truncate text-base font-bold text-foreground sm:text-lg">
                  {savedReceipt
                    ? t(locale, "drawer.receiptRecorded")
                    : locale === "ml" && member.nameMl
                      ? member.nameMl
                      : member.nameEn}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description
                  id="collector-drawer-desc"
                  className="text-xs text-muted-foreground"
                >
                  <span>
                    {locale === "ml" && member.houseNameMl
                      ? member.houseNameMl
                      : member.houseNameEn}
                    {member.wardNo
                      ? ` · ${t(locale, "common.ward")} ${member.wardNo}`
                      : ""}
                    {member.houseNo ? ` / #${member.houseNo}` : ""}
                  </span>
                </DialogPrimitive.Description>
              </div>

              <DialogPrimitive.Close
                aria-label="Close collection drawer"
                className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-5" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
            {savedReceipt ? (
              <div className="motion-fade-up space-y-4">
                <div className="flex items-start gap-3 rounded-xl border border-success/35 bg-success/10 p-4">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground">
                    <CheckCircle2 className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-bold text-foreground tabular-nums">
                        {t(locale, "search.receiptPrefix")} #
                        {savedReceipt.receiptNo ?? "—"}
                      </p>
                      <Badge variant="secondary" className="tabular-nums">
                        Book {savedReceipt.bookNo} / Page {savedReceipt.pageNo}
                      </Badge>
                      {savedReceipt.deduplicated && (
                        <Badge variant="warning">Deduplicated</Badge>
                      )}
                    </div>
                    <p className="text-xl font-bold text-success tabular-nums">
                      {formatRupeesIn(savedReceipt.totalAmountPaise)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t(locale, `payment.${savedReceipt.paymentMethod}`)}
                      {savedReceipt.utrReference
                        ? ` · Ref: ${savedReceipt.utrReference}`
                        : ""}
                      {` · ${savedReceipt.paidDate} (IST)`}
                    </p>
                  </div>
                </div>

                {/* Itemized allocations confirmation */}
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t(locale, "drawer.allocationsSaved")}
                  </p>
                  <ul className="space-y-1.5 text-sm">
                    {savedReceipt.allocations.map((alloc) => (
                      <li
                        key={alloc.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-foreground">
                          {alloc.fundNameEn}
                          {alloc.billingYear && alloc.billingMonth
                            ? ` (${formatBillingPeriodLabel(alloc.billingYear, alloc.billingMonth)})`
                            : ""}
                        </span>
                        <span className="shrink-0 font-semibold text-foreground tabular-nums">
                          {formatRupeesIn(alloc.allocatedPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Opt-in DPDP WhatsApp Image Share + Download PDF / Image / Print */}
                <div className="space-y-2.5">
                  <Button
                    type="button"
                    variant="default"
                    size="lg"
                    className="w-full"
                    disabled={sharingWa}
                    onClick={handleOpenWhatsApp}
                  >
                    {sharingWa ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <MessageCircle className="size-4" aria-hidden="true" />
                    )}
                    <span>{t(locale, "drawer.sendWhatsApp")}</span>
                  </Button>

                  {(!savedReceipt.hasWhatsAppConsent ||
                    !savedReceipt.whatsAppUrl) && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-foreground"
                    >
                      <ShieldAlert
                        className="mt-0.5 size-4 shrink-0 text-warning"
                        aria-hidden="true"
                      />
                      <span>
                        No WhatsApp consent/mobile on file — tapping Share will
                        still download or open your device share sheet with the
                        receipt image.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {canDownloadPdf && (
                      <ExportPdfButton
                        href={`/api/exports/pdf?type=receipt&receiptId=${savedReceipt.id}&lang=${locale}`}
                        filename={`mahallu-receipt-${savedReceipt.receiptNo ?? savedReceipt.id}-${locale}.pdf`}
                        label={t(locale, "drawer.downloadPdf")}
                        variant="outline"
                        className="w-full"
                        onPrintFallback={
                          onViewReceipt
                            ? () => onViewReceipt(savedReceipt.id)
                            : undefined
                        }
                      />
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={savingImage}
                      onClick={handleDownloadImage}
                    >
                      {savingImage ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <ImageDown className="size-4" aria-hidden="true" />
                      )}
                      <span>{t(locale, "drawer.downloadImage")}</span>
                    </Button>

                    {onViewReceipt && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => onViewReceipt(savedReceipt.id)}
                      >
                        <Printer className="size-4" aria-hidden="true" />
                        <span>{t(locale, "drawer.viewPrint")}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {submitError && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                  >
                    <AlertCircle
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* 1. Payment Mode 44px Segmented Toggle */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t(locale, "drawer.paymentMode")}
                  </Label>
                  <div
                    role="radiogroup"
                    aria-label="Payment method"
                    className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1 sm:grid-cols-4"
                  >
                    {LEDGER_PAYMENT_METHODS.map((method) => {
                      const active = paymentMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={submitting}
                          onClick={() => {
                            refreshSubmissionKeyOnEdit();
                            setPaymentMethod(method);
                            if (method === "UPI") {
                              setShowQr(false);
                            }
                          }}
                          className={cn(
                            "min-h-11 cursor-pointer rounded-md px-2.5 py-2 text-xs font-semibold transition-[background-color,color,transform,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.98]",
                            active
                              ? "bg-primary text-primary-foreground shadow-xs"
                              : "text-foreground hover:bg-card/80",
                          )}
                        >
                          {locale === "ml"
                            ? t("ml", `payment.${method}`)
                            : PAYMENT_METHOD_LABELS[method].shortEn}
                        </button>
                      );
                    })}
                  </div>

                  {/* UTR Input & Free UPI QR Button */}
                  {paymentMethod !== "CASH" && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="flex-1 space-y-1">
                          <Label htmlFor="drawer-utr" className="text-xs">
                            {paymentMethod === "UPI"
                              ? "UPI UTR / Transaction Ref (optional)"
                              : paymentMethod === "CHEQUE"
                                ? "Cheque Number (optional)"
                                : "Bank NEFT / IMPS Ref (optional)"}
                          </Label>
                          <Input
                            id="drawer-utr"
                            value={utrReference}
                            disabled={submitting}
                            maxLength={64}
                            onChange={(e) => {
                              refreshSubmissionKeyOnEdit();
                              setUtrReference(e.target.value);
                            }}
                            placeholder={
                              paymentMethod === "UPI"
                                ? "e.g. 406512345678"
                                : "Reference number"
                            }
                          />
                        </div>

                        {paymentMethod === "UPI" && (
                          <Button
                            type="button"
                            variant={showQr ? "secondary" : "outline"}
                            onClick={() => setShowQr((prev) => !prev)}
                            className="shrink-0"
                          >
                            <QrCode className="size-4" aria-hidden="true" />
                            <span>
                              {showQr
                                ? t(locale, "drawer.hideQr")
                                : t(locale, "drawer.showQr")}
                            </span>
                          </Button>
                        )}
                      </div>

                      {paymentMethod === "UPI" && showQr && (
                        <div className="motion-fade-up rounded-xl border border-border bg-muted/50 p-3.5 text-center">
                          {upiUri ? (
                            <div className="flex flex-col items-center gap-2.5">
                              <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                                {qrDataUrl ? (
                                  <Image
                                    src={qrDataUrl}
                                    alt="Mahallu UPI payment QR code"
                                    width={200}
                                    height={200}
                                    unoptimized
                                    className="h-[200px] w-[200px]"
                                  />
                                ) : qrError ? (
                                  <p className="py-12 text-xs text-destructive">
                                    {qrError}
                                  </p>
                                ) : (
                                  <div className="flex h-[200px] w-[200px] items-center justify-center">
                                    <Loader2
                                      className="size-6 animate-spin text-primary"
                                      aria-hidden="true"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="space-y-0.5 text-xs">
                                <p className="font-semibold text-foreground">
                                  {orgSettings.upiPayeeName ||
                                    orgSettings.mahalluNameEn}
                                </p>
                                <div className="flex items-center justify-center gap-1.5 text-muted-foreground">
                                  <span className="font-mono">
                                    {orgSettings.upiVpa}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={handleCopyVpa}
                                    aria-label="Copy UPI ID"
                                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-secondary"
                                  >
                                    {copiedVpa ? (
                                      <Check
                                        className="size-3.5 text-success"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Copy
                                        className="size-3.5"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                </div>
                                {liveAllocationPreview.totalPaise > 0 && (
                                  <p className="font-bold text-primary tabular-nums">
                                    Scan to pay{" "}
                                    {formatRupeesIn(
                                      liveAllocationPreview.totalPaise,
                                    )}
                                  </p>
                                )}
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Mahallu UPI VPA is not configured yet. Add your
                              public VPA in Organization Settings to generate
                              free NPCI QR codes.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. V1 Fund Head Pills */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t(locale, "drawer.fundHeads")}
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {fundCategories.map((fund) => {
                      const isOn = Boolean(activeFunds[fund.code]);
                      return (
                        <button
                          key={fund.code}
                          type="button"
                          aria-pressed={isOn}
                          disabled={submitting}
                          onClick={() => handleToggleFund(fund.code)}
                          className={cn(
                            "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            isOn
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-foreground hover:bg-secondary",
                          )}
                        >
                          {isOn && (
                            <Check className="size-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {locale === "ml" ? fund.nameMl : fund.nameEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Monthly Vari Pending Checklist + Partial Inputs + Advance Chips */}
                {activeFunds.MONTHLY_VARI && variFund && (
                  <div className="space-y-2.5 rounded-xl border border-border bg-muted/35 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {locale === "ml" ? variFund.nameMl : variFund.nameEn}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {t(locale, "drawer.monthlyRate")}:{" "}
                          {formatRupeesIn(member.currentMonthlyPaise)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        {([1, 3, 6] as const).map((mo) => (
                          <button
                            key={mo}
                            type="button"
                            disabled={submitting}
                            onClick={() => handleAddAdvanceMonths(mo)}
                            className="inline-flex min-h-9 cursor-pointer items-center gap-0.5 rounded-md border border-primary/40 bg-secondary px-2 py-1 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <Plus className="size-3" aria-hidden="true" />
                            <span>{mo} Mo</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {variLines.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border bg-card px-3 py-2.5 text-xs text-muted-foreground">
                        All past Monthly Vari months are settled. Tap{" "}
                        <strong>+1 Mo / +3 Mo / +6 Mo</strong> above to collect
                        an advance payment, or toggle another fund head.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {variLines.map((line) => (
                          <div
                            key={line.key}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                              line.selected
                                ? "border-primary/50 bg-card"
                                : "border-border/70 bg-muted/40 opacity-80",
                            )}
                          >
                            <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={line.selected}
                                disabled={submitting}
                                onChange={() => handleToggleVariMonth(line.key)}
                                className="size-5 shrink-0 accent-primary"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-foreground">
                                    {line.label}
                                  </span>
                                  {line.isAdvance && (
                                    <Badge variant="info">
                                      {t(locale, "drawer.advance")}
                                    </Badge>
                                  )}
                                  {line.paidPaise > 0 && (
                                    <Badge variant="warning">
                                      {t(locale, "drawer.partial")}
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground tabular-nums">
                                  {t(locale, "drawer.due")}{" "}
                                  {formatRupeesIn(line.remainingPaise)}
                                  {line.paidPaise > 0
                                    ? ` (${formatRupeesIn(line.paidPaise)} paid)`
                                    : ""}
                                </p>
                              </div>
                            </label>

                            <div className="flex w-24 shrink-0 items-center gap-1">
                              <span
                                className="text-xs font-semibold text-muted-foreground"
                                aria-hidden="true"
                              >
                                ₹
                              </span>
                              <Input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Amount in rupees for ${line.label}`}
                                disabled={submitting}
                                value={line.amountRupees}
                                onChange={(e) =>
                                  handleVariAmountChange(
                                    line.key,
                                    e.target.value,
                                  )
                                }
                                className="h-10 px-2 text-right text-sm font-semibold tabular-nums"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 4. Non-Vari Fund Inputs */}
                {nonVariFunds.some((f) => activeFunds[f.code]) && (
                  <div className="space-y-2.5 rounded-xl border border-border bg-muted/35 p-3">
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      {t(locale, "drawer.additionalFunds")}
                    </p>
                    <div className="space-y-2">
                      {nonVariFunds
                        .filter((f) => activeFunds[f.code])
                        .map((fund) => (
                          <div
                            key={fund.code}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                          >
                            <div className="min-w-0">
                              <Label
                                htmlFor={`fund-${fund.code}`}
                                className="text-sm font-semibold"
                              >
                                {locale === "ml" ? fund.nameMl : fund.nameEn}
                              </Label>
                            </div>
                            <div className="flex w-28 shrink-0 items-center gap-1">
                              <span
                                className="text-xs font-semibold text-muted-foreground"
                                aria-hidden="true"
                              >
                                ₹
                              </span>
                              <Input
                                id={`fund-${fund.code}`}
                                type="text"
                                inputMode="decimal"
                                placeholder="500"
                                disabled={submitting}
                                value={otherFundRupees[fund.code] ?? ""}
                                onChange={(e) => {
                                  refreshSubmissionKeyOnEdit();
                                  setOtherFundRupees((prev) => ({
                                    ...prev,
                                    [fund.code]: e.target.value,
                                  }));
                                }}
                                className="h-10 px-2 text-right text-sm font-semibold tabular-nums"
                              />
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* 5. Paid Date (IST) & Optional Remarks */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="drawer-paid-date" className="text-xs">
                      {t(locale, "drawer.collectionDate")}
                    </Label>
                    <Input
                      id="drawer-paid-date"
                      type="date"
                      value={paidDate}
                      max={currentIstDate}
                      disabled={submitting}
                      onChange={(e) => {
                        refreshSubmissionKeyOnEdit();
                        setPaidDate(e.target.value);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="drawer-remarks" className="text-xs">
                      {t(locale, "drawer.remarks")}
                    </Label>
                    <Input
                      id="drawer-remarks"
                      value={remarks}
                      maxLength={300}
                      disabled={submitting}
                      onChange={(e) => {
                        refreshSubmissionKeyOnEdit();
                        setRemarks(e.target.value);
                      }}
                      placeholder="Receipt note"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Sticky 48px Bottom CTA Footer */}
          <div className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
            {savedReceipt ? (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="min-h-12 w-full"
                onClick={() => onOpenChange(false)}
              >
                {t(locale, "common.done")}
              </Button>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {t(locale, "drawer.total")} (
                    {liveAllocationPreview.allocations.length}{" "}
                    {liveAllocationPreview.allocations.length === 1
                      ? "item"
                      : "items"}
                    )
                  </span>
                  <span className="text-lg font-bold text-foreground tabular-nums">
                    {formatRupeesIn(liveAllocationPreview.totalPaise)}
                  </span>
                </div>
                <Button
                  type="button"
                  size="lg"
                  className="min-h-12 w-full text-base font-semibold"
                  disabled={
                    submitting ||
                    liveAllocationPreview.allocations.length === 0 ||
                    Boolean(liveAllocationPreview.parseError)
                  }
                  aria-busy={submitting}
                  onClick={handleSubmit}
                >
                  {submitting ? (
                    <>
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>{t(locale, "drawer.recording")}</span>
                    </>
                  ) : (
                    <span>
                      {t(locale, "drawer.confirm")}{" "}
                      {formatRupeesIn(liveAllocationPreview.totalPaise)} (
                      {locale === "ml"
                        ? t("ml", `payment.${paymentMethod}`)
                        : PAYMENT_METHOD_LABELS[paymentMethod].shortEn}
                      )
                    </span>
                  )}
                </Button>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
