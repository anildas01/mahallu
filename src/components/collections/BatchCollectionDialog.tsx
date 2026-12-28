"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Layers,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { recordBatchReceiptsAction } from "@/actions/receipt.actions";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { rupeesToPaise } from "@/lib/dates";
import { formatRupeesIn, t } from "@/lib/i18n";
import {
  formatBillingPeriodLabel,
  LEDGER_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type BatchReceiptResultDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type PendingCollectionMemberDto,
} from "@/lib/ledger-validation";

const MAX_BATCH_ROWS = 60;

interface BatchDraftRow {
  rowKey: string;
  memberId: number;
  memberNameEn: string;
  houseNameEn: string;
  fundCategoryCode: string;
  billingYear: number | null;
  billingMonth: number | null;
  allowAdvance: boolean;
  amountRupees: string;
  paymentMethod: LedgerPaymentMethod;
  utrReference: string;
}

interface BatchCollectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: PendingCollectionMemberDto[];
  fundCategories: FundCategoryDto[];
  currentIstDate: string;
  onBatchCommitted: (result: BatchReceiptResultDto) => void;
}

function paiseToRupeesString(paise: number): string {
  const whole = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, "0")}`;
}

function createDraftRowFromMember(
  member: PendingCollectionMemberDto,
): BatchDraftRow {
  const firstPending = member.pendingMonths[0];
  if (firstPending) {
    return {
      rowKey: `${member.memberId}-${globalThis.crypto.randomUUID()}`,
      memberId: member.memberId,
      memberNameEn: member.nameEn,
      houseNameEn: member.houseNameEn,
      fundCategoryCode: "MONTHLY_VARI",
      billingYear: firstPending.year,
      billingMonth: firstPending.month,
      allowAdvance: false,
      amountRupees: paiseToRupeesString(firstPending.remainingPaise),
      paymentMethod: "CASH",
      utrReference: "",
    };
  }

  return {
    rowKey: `${member.memberId}-${globalThis.crypto.randomUUID()}`,
    memberId: member.memberId,
    memberNameEn: member.nameEn,
    houseNameEn: member.houseNameEn,
    fundCategoryCode: "MONTHLY_VARI",
    billingYear: member.nextAdvanceYear,
    billingMonth: member.nextAdvanceMonth,
    allowAdvance: true,
    amountRupees: paiseToRupeesString(member.currentMonthlyPaise),
    paymentMethod: "CASH",
    utrReference: "",
  };
}

export function BatchCollectionDialog({
  open,
  onOpenChange,
  members,
  fundCategories,
  currentIstDate,
  onBatchCommitted,
}: BatchCollectionDialogProps) {
  const { locale } = usePreferences();
  const [paidDate, setPaidDate] = useState(currentIstDate);
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    members[0] ? String(members[0].memberId) : "",
  );
  const [rows, setRows] = useState<BatchDraftRow[]>([]);
  const [batchIdempotencyKey, setBatchIdempotencyKey] = useState<string>(() =>
    globalThis.crypto.randomUUID(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchReceiptResultDto | null>(
    null,
  );

  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.memberId, m])),
    [members],
  );

  const runningTotals = useMemo(() => {
    let cash = 0n;
    let upi = 0n;
    let bank = 0n;
    let cheque = 0n;
    let invalidCount = 0;

    for (const row of rows) {
      try {
        const paise = rupeesToPaise(row.amountRupees);
        if (paise <= 0n) {
          invalidCount += 1;
          continue;
        }
        switch (row.paymentMethod) {
          case "CASH":
            cash += paise;
            break;
          case "UPI":
            upi += paise;
            break;
          case "BANK_TRANSFER":
            bank += paise;
            break;
          case "CHEQUE":
            cheque += paise;
            break;
        }
      } catch {
        invalidCount += 1;
      }
    }

    return {
      cashPaise: Number(cash),
      upiPaise: Number(upi),
      bankChequePaise: Number(bank + cheque),
      grandTotalPaise: Number(cash + upi + bank + cheque),
      invalidCount,
    };
  }, [rows]);

  function resetDialogState() {
    setRows([]);
    setErrorMessage(null);
    setBatchResult(null);
    setBatchIdempotencyKey(globalThis.crypto.randomUUID());
  }

  function handleAddSelectedMember() {
    if (rows.length >= MAX_BATCH_ROWS) {
      toast.error(`Maximum ${MAX_BATCH_ROWS} receipts per atomic batch.`);
      return;
    }
    const id = Number(selectedMemberId);
    const member = memberMap.get(id);
    if (!member) {
      return;
    }
    setErrorMessage(null);
    setBatchIdempotencyKey(globalThis.crypto.randomUUID());
    setRows((prev) => [...prev, createDraftRowFromMember(member)]);
  }

  function handleAddAllPending() {
    const existingMemberIds = new Set(rows.map((r) => r.memberId));
    const pendingCandidates = members.filter(
      (m) => m.totalPendingPaise > 0 && !existingMemberIds.has(m.memberId),
    );
    const remainingCapacity = MAX_BATCH_ROWS - rows.length;
    if (remainingCapacity <= 0 || pendingCandidates.length === 0) {
      return;
    }
    const toAdd = pendingCandidates
      .slice(0, remainingCapacity)
      .map(createDraftRowFromMember);
    setErrorMessage(null);
    setBatchIdempotencyKey(globalThis.crypto.randomUUID());
    setRows((prev) => [...prev, ...toAdd]);
  }

  function updateRow(rowKey: string, patch: Partial<BatchDraftRow>) {
    setErrorMessage(null);
    setBatchIdempotencyKey(globalThis.crypto.randomUUID());
    setRows((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)),
    );
  }

  function removeRow(rowKey: string) {
    setErrorMessage(null);
    setBatchIdempotencyKey(globalThis.crypto.randomUUID());
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  }

  async function handleCommitBatch() {
    if (submitting || rows.length === 0) {
      return;
    }
    if (runningTotals.invalidCount > 0) {
      setErrorMessage("Please enter valid positive rupee amounts for all rows.");
      return;
    }

    setErrorMessage(null);
    setSubmitting(true);

    try {
      const items = rows.map((row) => {
        const amountPaise = Number(rupeesToPaise(row.amountRupees));
        const fund = fundCategories.find(
          (f) => f.code === row.fundCategoryCode,
        );
        const needsPeriod = fund?.requiresBillingPeriod ?? false;

        return {
          memberId: row.memberId,
          paymentMethod: row.paymentMethod,
          utrReference:
            row.paymentMethod === "CASH"
              ? null
              : row.utrReference.trim() || null,
          paidDate,
          allowAdvance: needsPeriod ? row.allowAdvance : false,
          allocations: [
            {
              fundCategoryCode: row.fundCategoryCode,
              billingYear: needsPeriod ? row.billingYear : null,
              billingMonth: needsPeriod ? row.billingMonth : null,
              amountPaise,
            },
          ],
        };
      });

      const result = await recordBatchReceiptsAction({
        batchIdempotencyKey,
        items,
      });

      if (!result.ok) {
        setErrorMessage(result.error.message);
        toast.error(result.error.message);
        return;
      }

      setBatchResult(result.data);
      toast.success(
        `Committed ${result.data.count} receipts (${formatRupeesIn(result.data.grandTotalPaise)}).`,
      );
      onBatchCommitted(result.data);
    } catch {
      const fallback = "Unable to commit batch collection. No receipts saved.";
      setErrorMessage(fallback);
      toast.error(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) {
          resetDialogState();
        }
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="size-5 text-primary" aria-hidden="true" />
            <span>{t(locale, "batch.title")}</span>
          </DialogTitle>
          <DialogDescription>{t(locale, "batch.subtitle")}</DialogDescription>
        </DialogHeader>

        {batchResult ? (
          <div className="motion-fade-up space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-success/35 bg-success/10 p-4">
              <CheckCircle2
                className="mt-0.5 size-6 shrink-0 text-success"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-base font-bold text-foreground">
                  {batchResult.count} Receipts Committed Atomically
                </p>
                <p className="text-sm text-muted-foreground tabular-nums">
                  Receipt range:{" "}
                  <strong className="text-foreground">
                    #{batchResult.minReceiptNo ?? "—"} – #
                    {batchResult.maxReceiptNo ?? "—"}
                  </strong>
                  {batchResult.deduplicatedCount > 0
                    ? ` (${batchResult.deduplicatedCount} deduplicated)`
                    : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">
                  {t(locale, "batch.cashTotal")}
                </p>
                <p className="text-base font-bold text-foreground tabular-nums">
                  {formatRupeesIn(batchResult.cashTotalPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">
                  {t(locale, "batch.upiTotal")}
                </p>
                <p className="text-base font-bold text-foreground tabular-nums">
                  {formatRupeesIn(batchResult.upiTotalPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">
                  {t(locale, "batch.bankCheque")}
                </p>
                <p className="text-base font-bold text-foreground tabular-nums">
                  {formatRupeesIn(
                    batchResult.bankTotalPaise + batchResult.chequeTotalPaise,
                  )}
                </p>
              </div>
              <div className="rounded-lg border border-primary/35 bg-secondary p-3">
                <p className="text-xs text-secondary-foreground">
                  {t(locale, "batch.grandTotal")}
                </p>
                <p className="text-base font-bold text-primary tabular-nums">
                  {formatRupeesIn(batchResult.grandTotalPaise)}
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={resetDialogState}
              >
                {t(locale, "batch.startAnother")}
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)}>
                {t(locale, "common.done")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Controls bar */}
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
              <div className="space-y-1">
                <Label htmlFor="batch-member-select" className="text-xs">
                  {t(locale, "batch.addMember")} ({rows.length}/{MAX_BATCH_ROWS})
                </Label>
                <Select
                  value={selectedMemberId}
                  onValueChange={setSelectedMemberId}
                  disabled={submitting || members.length === 0}
                >
                  <SelectTrigger id="batch-member-select">
                    <SelectValue placeholder="Choose member..." />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((m) => (
                      <SelectItem key={m.memberId} value={String(m.memberId)}>
                        {m.nameEn} · {m.houseNameEn}
                        {m.totalPendingPaise > 0
                          ? ` (${formatRupeesIn(m.totalPendingPaise)} due)`
                          : ` (${t(locale, "collections.settled")})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={
                    submitting ||
                    !selectedMemberId ||
                    rows.length >= MAX_BATCH_ROWS
                  }
                  onClick={handleAddSelectedMember}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t(locale, "batch.add")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting || rows.length >= MAX_BATCH_ROWS}
                  onClick={handleAddAllPending}
                >
                  {t(locale, "batch.addPending")}
                </Button>
              </div>

              <div className="space-y-1">
                <Label htmlFor="batch-date" className="text-xs">
                  {t(locale, "batch.date")}
                </Label>
                <Input
                  id="batch-date"
                  type="date"
                  value={paidDate}
                  max={currentIstDate}
                  disabled={submitting}
                  onChange={(e) => setPaidDate(e.target.value)}
                />
              </div>
            </div>

            {/* Live running Cash vs UPI totals */}
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/45 p-3 sm:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(locale, "payment.CASH")}
                </p>
                <p className="text-sm font-bold text-foreground tabular-nums">
                  {formatRupeesIn(runningTotals.cashPaise)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(locale, "payment.UPI")}
                </p>
                <p className="text-sm font-bold text-foreground tabular-nums">
                  {formatRupeesIn(runningTotals.upiPaise)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(locale, "batch.bankCheque")}
                </p>
                <p className="text-sm font-bold text-foreground tabular-nums">
                  {formatRupeesIn(runningTotals.bankChequePaise)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(locale, "batch.grandTotal")} ({rows.length})
                </p>
                <p className="text-sm font-bold text-primary tabular-nums">
                  {formatRupeesIn(runningTotals.grandTotalPaise)}
                </p>
              </div>
            </div>

            {/* Batch rows */}
            {rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
                {t(locale, "batch.empty")}
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {rows.map((row, idx) => (
                  <div
                    key={row.rowKey}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-[1.2fr_1fr_0.75fr_0.9fr_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {idx + 1}. {row.memberNameEn}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {row.houseNameEn}
                        {row.fundCategoryCode === "MONTHLY_VARI" &&
                        row.billingYear &&
                        row.billingMonth
                          ? ` · ${formatBillingPeriodLabel(row.billingYear, row.billingMonth)}`
                          : ""}
                        {row.allowAdvance
                          ? ` (${t(locale, "drawer.advance")})`
                          : ""}
                      </p>
                    </div>

                    <Select
                      value={row.fundCategoryCode}
                      disabled={submitting}
                      onValueChange={(code) =>
                        updateRow(row.rowKey, { fundCategoryCode: code })
                      }
                    >
                      <SelectTrigger
                        aria-label={`Fund head for ${row.memberNameEn}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {fundCategories.map((f) => (
                          <SelectItem key={f.code} value={f.code}>
                            {locale === "ml" ? f.nameMl : f.nameEn}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <div className="flex items-center gap-1">
                      <span className="text-xs text-muted-foreground">₹</span>
                      <Input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Rupees for ${row.memberNameEn}`}
                        disabled={submitting}
                        value={row.amountRupees}
                        onChange={(e) =>
                          updateRow(row.rowKey, {
                            amountRupees: e.target.value,
                          })
                        }
                        className="text-right font-semibold tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <Select
                        value={row.paymentMethod}
                        disabled={submitting}
                        onValueChange={(val) =>
                          updateRow(row.rowKey, {
                            paymentMethod: val as LedgerPaymentMethod,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Payment mode for ${row.memberNameEn}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {LEDGER_PAYMENT_METHODS.map((m) => (
                            <SelectItem key={m} value={m}>
                              {locale === "ml"
                                ? t("ml", `payment.${m}`)
                                : PAYMENT_METHOD_LABELS[m].shortEn}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {row.paymentMethod !== "CASH" && (
                        <Input
                          type="text"
                          placeholder="UTR / Ref"
                          maxLength={64}
                          disabled={submitting}
                          value={row.utrReference}
                          onChange={(e) =>
                            updateRow(row.rowKey, {
                              utrReference: e.target.value,
                            })
                          }
                          className="h-9 text-xs"
                        />
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={submitting}
                      aria-label={`Remove ${row.memberNameEn} from batch`}
                      onClick={() => removeRow(row.rowKey)}
                    >
                      <Trash2
                        className="size-4 text-destructive"
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                {t(locale, "common.cancel")}
              </Button>
              <Button
                type="button"
                disabled={
                  submitting ||
                  rows.length === 0 ||
                  runningTotals.invalidCount > 0
                }
                aria-busy={submitting}
                onClick={handleCommitBatch}
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>{t(locale, "batch.committing")}</span>
                  </>
                ) : (
                  <span>
                    {t(locale, "batch.commit")} {rows.length} (
                    {formatRupeesIn(runningTotals.grandTotalPaise)})
                  </span>
                )}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
