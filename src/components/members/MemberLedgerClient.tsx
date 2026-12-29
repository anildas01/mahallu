"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  Home,
  Loader2,
  Phone,
  Printer,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import {
  anonymizeMemberPiiAction,
  getMemberLedgerAction,
  updateMemberConsentAction,
} from "@/actions/member.actions";
import { ArchiveMemberDialog } from "@/components/members/ArchiveMemberDialog";
import { EditMemberDialog } from "@/components/members/EditMemberDialog";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExportPdfButton } from "@/components/ui/ExportPdfButton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CONSENT_PURPOSES,
  type ConsentPurpose,
  type MemberStatus,
} from "@/db/schema";
import { formatDateIst, formatInrFromPaise } from "@/lib/dates";
import {
  CONSENT_PURPOSE_LABELS,
  MEMBER_STATUS_LABELS,
  type MemberLedgerDto,
  type MemberLedgerMonthStatus,
} from "@/lib/member-validation";
import type { AuthenticatedActor } from "@/lib/session";

interface MemberLedgerClientProps {
  initialLedger: MemberLedgerDto;
  currentActor: AuthenticatedActor;
}

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatMonthLabel(year: number, month: number): string {
  const short = MONTH_SHORT_NAMES[month - 1] ?? String(month);
  return `${short} ${year}`;
}

function getMemberStatusBadge(
  status: MemberStatus,
): "success" | "warning" | "secondary" | "outline" | "destructive" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "INACTIVE":
      return "warning";
    case "MOVED":
      return "secondary";
    case "DECEASED":
      return "outline";
    case "ARCHIVED":
      return "destructive";
  }
}

function getTimelineStatusMeta(status: MemberLedgerMonthStatus): {
  labelEn: string;
  labelMl: string;
  variant: "success" | "warning" | "destructive" | "info";
} {
  switch (status) {
    case "PAID":
      return { labelEn: "Paid", labelMl: "അടച്ചു", variant: "success" };
    case "PARTIAL":
      return { labelEn: "Partial", labelMl: "ഭാഗികം", variant: "warning" };
    case "PENDING":
      return { labelEn: "Pending", labelMl: "കുടിശ്ശിക", variant: "destructive" };
    case "ADVANCE":
      return { labelEn: "Advance", labelMl: "മുൻകൂർ", variant: "info" };
  }
}

export function MemberLedgerClient({
  initialLedger,
  currentActor,
}: MemberLedgerClientProps) {
  const router = useRouter();
  const { locale } = usePreferences();
  const [ledger, setLedger] = useState<MemberLedgerDto>(initialLedger);
  const [refreshing, setRefreshing] = useState(false);
  const [consentPending, setConsentPending] = useState<ConsentPurpose | null>(
    null,
  );
  const [timelineOrder, setTimelineOrder] = useState<"desc" | "asc">("desc");

  // PA-only DPDP Anonymize PII dialog state
  const [anonOpen, setAnonOpen] = useState(false);
  const [anonSubmitting, setAnonSubmitting] = useState(false);
  const [anonConfirmText, setAnonConfirmText] = useState("");
  const [anonReason, setAnonReason] = useState("");
  const [anonError, setAnonError] = useState<string | null>(null);
  const [anonFieldErrors, setAnonFieldErrors] = useState<
    Record<string, string[]>
  >({});

  const canEdit =
    currentActor.role === "PRESIDENT_ADMIN" ||
    currentActor.role === "SECRETARY" ||
    currentActor.role === "TREASURER";
  const canArchive =
    currentActor.role === "PRESIDENT_ADMIN" ||
    currentActor.role === "SECRETARY";
  const canAnonymize = currentActor.role === "PRESIDENT_ADMIN";

  const isAnonymized = ledger.member.anonymizedAt !== null;

  const defaultNextMonthIso = useMemo(() => {
    const nextYear =
      ledger.summary.currentIstMonth === 12
        ? ledger.summary.currentIstYear + 1
        : ledger.summary.currentIstYear;
    const nextMonth =
      ledger.summary.currentIstMonth === 12
        ? 1
        : ledger.summary.currentIstMonth + 1;
    return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
  }, [ledger.summary.currentIstYear, ledger.summary.currentIstMonth]);

  const latestScheduleEffectiveFrom = useMemo(() => {
    if (ledger.feeSchedules.length === 0) {
      return null;
    }
    return (
      ledger.feeSchedules[ledger.feeSchedules.length - 1]?.effectiveFrom ?? null
    );
  }, [ledger.feeSchedules]);

  const orderedTimeline = useMemo(() => {
    if (timelineOrder === "asc") {
      return ledger.monthlyTimeline;
    }
    return [...ledger.monthlyTimeline].reverse();
  }, [ledger.monthlyTimeline, timelineOrder]);

  const advanceMonthsCount = useMemo(
    () =>
      ledger.monthlyTimeline.filter((row) => row.status === "ADVANCE").length,
    [ledger.monthlyTimeline],
  );

  const reloadLedger = useCallback(async () => {
    setRefreshing(true);
    try {
      const result = await getMemberLedgerAction({
        memberId: ledger.member.id,
      });
      if (result.ok) {
        setLedger(result.data);
      } else {
        toast.error(result.error.message);
      }
      router.refresh();
    } catch {
      toast.error("Unable to refresh member ledger.");
    } finally {
      setRefreshing(false);
    }
  }, [ledger.member.id, router]);

  async function handleConsentToggle(
    purpose: ConsentPurpose,
    nextGranted: boolean,
  ) {
    setConsentPending(purpose);
    try {
      const result = await updateMemberConsentAction({
        memberId: ledger.member.id,
        purpose,
        granted: nextGranted,
        channel: "IN_PERSON_VERBAL",
      });

      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }

      toast.success(
        nextGranted
          ? `Granted ${CONSENT_PURPOSE_LABELS[purpose].en} consent.`
          : `Withdrew ${CONSENT_PURPOSE_LABELS[purpose].en} consent.`,
      );
      await reloadLedger();
    } catch {
      toast.error("Unable to update consent.");
    } finally {
      setConsentPending(null);
    }
  }

  async function handleAnonymizeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAnonError(null);
    setAnonFieldErrors({});
    setAnonSubmitting(true);

    try {
      const result = await anonymizeMemberPiiAction({
        memberId: ledger.member.id,
        confirmationText: anonConfirmText,
        reason: anonReason,
      });

      if (!result.ok) {
        setAnonError(result.error.message);
        setAnonFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        return;
      }

      toast.success(
        `PII anonymized as "${result.data.nameEn}". 100% of financial receipts and totals preserved.`,
      );
      setAnonConfirmText("");
      setAnonReason("");
      setAnonOpen(false);
      await reloadLedger();
    } catch {
      const fallback = "Unable to anonymize member PII.";
      setAnonError(fallback);
      toast.error(fallback);
    } finally {
      setAnonSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <Button variant="ghost" size="sm" className="-ml-2" asChild>
            <Link href="/members">
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>Back to Members Directory</span>
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={getMemberStatusBadge(ledger.member.status)}>
              {locale === "ml"
                ? MEMBER_STATUS_LABELS[ledger.member.status].ml
                : MEMBER_STATUS_LABELS[ledger.member.status].en}
            </Badge>
            {ledger.member.memberCode && (
              <Badge variant="secondary" className="tabular-nums">
                {ledger.member.memberCode}
              </Badge>
            )}
            {isAnonymized && (
              <Badge variant="destructive">Anonymized</Badge>
            )}
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            {locale === "ml" && ledger.member.nameMl
              ? ledger.member.nameMl
              : ledger.member.nameEn}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentActor.role !== "COLLECTOR" && (
            <>
              <ExportPdfButton
                href={`/api/exports/pdf?type=member&memberId=${ledger.member.id}&lang=${locale}`}
                filename={`mahallu-member-${ledger.member.memberCode ?? ledger.member.id}-${locale}.pdf`}
                label={locale === "ml" ? "PDF ഡൗൺലോഡ്" : "Download PDF"}
                variant="outline"
                size="sm"
                onPrintFallback={() => window.print()}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="size-4" aria-hidden="true" />
                <span>{locale === "ml" ? "പ്രിന്റ്" : "Print"}</span>
              </Button>
            </>
          )}

          {canEdit && (
            <EditMemberDialog
              member={ledger.member}
              household={ledger.household}
              latestScheduleEffectiveFrom={latestScheduleEffectiveFrom}
              defaultNextMonthIso={defaultNextMonthIso}
              actorRole={currentActor.role}
              onUpdated={reloadLedger}
            />
          )}

          {canArchive && (
            <ArchiveMemberDialog
              memberId={ledger.member.id}
              memberNameEn={ledger.member.nameEn}
              disabled={isAnonymized}
              onArchived={reloadLedger}
            />
          )}

          {canAnonymize && !isAnonymized && (
            <Dialog
              open={anonOpen}
              onOpenChange={(nextOpen) => {
                setAnonOpen(nextOpen);
                if (!nextOpen) {
                  setAnonConfirmText("");
                  setAnonReason("");
                  setAnonError(null);
                  setAnonFieldErrors({});
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="destructive">
                  <UserX className="size-4" aria-hidden="true" />
                  <span>Anonymize PII (DPDP)</span>
                </Button>
              </DialogTrigger>

              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-destructive">
                    <ShieldAlert className="size-5" aria-hidden="true" />
                    <span>Permanent DPDP Section 12 PII Erasure</span>
                  </DialogTitle>
                  <DialogDescription>
                    Irreversibly replaces the member&apos;s name with{" "}
                    <span className="font-semibold text-foreground">
                      Archived Member #{ledger.member.id}
                    </span>
                    , clears Malayalam name &amp; mobile number, withdraws all
                    active consents, and preserves 100% of financial receipts
                    and committee ledger sums.
                  </DialogDescription>
                </DialogHeader>

                <form
                  onSubmit={handleAnonymizeSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      This action is restricted to President / Admin and cannot
                      be undone. Financial receipts and totals remain untouched
                      for statutory audit reconciliation.
                    </span>
                  </div>

                  {anonError && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                    >
                      <AlertCircle
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{anonError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="anon-confirm">
                      Type <code className="font-bold">ANONYMIZE</code> to
                      confirm *
                    </Label>
                    <Input
                      id="anon-confirm"
                      required
                      value={anonConfirmText}
                      onChange={(e) => setAnonConfirmText(e.target.value)}
                      placeholder="ANONYMIZE"
                      disabled={anonSubmitting}
                      aria-invalid={Boolean(anonFieldErrors.confirmationText)}
                    />
                    {anonFieldErrors.confirmationText && (
                      <p className="text-xs text-destructive">
                        {anonFieldErrors.confirmationText[0]}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="anon-reason">
                      Written Erasure Request Reference / Reason *
                    </Label>
                    <Input
                      id="anon-reason"
                      required
                      minLength={10}
                      maxLength={500}
                      value={anonReason}
                      onChange={(e) => setAnonReason(e.target.value)}
                      placeholder="e.g., DPDP Sec 12 written erasure request received by Secretary on..."
                      disabled={anonSubmitting}
                      aria-invalid={Boolean(anonFieldErrors.reason)}
                    />
                    <p className="text-xs text-muted-foreground">
                      Minimum 10 characters. Logged without raw PII in
                      audit_logs.
                    </p>
                    {anonFieldErrors.reason && (
                      <p className="text-xs text-destructive">
                        {anonFieldErrors.reason[0]}
                      </p>
                    )}
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setAnonOpen(false)}
                      disabled={anonSubmitting}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      variant="destructive"
                      disabled={anonSubmitting}
                      aria-busy={anonSubmitting}
                    >
                      {anonSubmitting ? (
                        <>
                          <Loader2
                            className="size-4 animate-spin"
                            aria-hidden="true"
                          />
                          Anonymizing…
                        </>
                      ) : (
                        "Permanently Anonymize PII"
                      )}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {refreshing && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 text-xs font-medium text-primary"
        >
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          <span>Refreshing member ledger…</span>
        </div>
      )}

      {/* Member & Household Metadata Card */}
      <Card>
        <CardContent className="grid gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Home className="size-3.5 text-primary" aria-hidden="true" />
              Household
            </span>
            <p className="font-semibold text-foreground">
              {locale === "ml" && ledger.household.houseNameMl
                ? ledger.household.houseNameMl
                : ledger.household.houseNameEn}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {ledger.household.wardNo
                ? `Ward ${ledger.household.wardNo}`
                : "Ward —"}
              {ledger.household.houseNo
                ? ` · House #${ledger.household.houseNo}`
                : ""}
            </p>
          </div>

          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Phone className="size-3.5 text-primary" aria-hidden="true" />
              Contact Mobile
            </span>
            <p className="font-semibold text-foreground tabular-nums">
              {ledger.member.phoneMasked ?? "Not recorded"}
            </p>
            <p className="text-xs text-muted-foreground">
              {ledger.member.isHeadOfHousehold
                ? "Head of Household"
                : "Household Member"}{" "}
              · {ledger.member.isAdultAttested ? "18+ Attested" : "Unverified"}
            </p>
          </div>

          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <CalendarClock
                className="size-3.5 text-primary"
                aria-hidden="true"
              />
              Current Monthly Vari
            </span>
            <p className="text-lg font-bold text-primary tabular-nums">
              {formatInrFromPaise(ledger.member.currentMonthlyPaise)}
              <span className="text-xs font-normal text-muted-foreground">
                {" "}
                / month
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Joined {formatDateIst(ledger.member.joinedDate, "en")}
            </p>
          </div>

          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <ShieldCheck
                className="size-3.5 text-primary"
                aria-hidden="true"
              />
              DPDP Consent Status
            </span>
            <p className="font-semibold text-foreground tabular-nums">
              {ledger.activeConsentPurposes.length} / {CONSENT_PURPOSES.length}{" "}
              Active
            </p>
            <p className="text-xs text-muted-foreground">
              {isAnonymized
                ? `Anonymized ${formatDateIst(ledger.member.anonymizedAt!, "en")}`
                : ledger.member.archivedAt
                  ? `Archived ${formatDateIst(ledger.member.archivedAt, "en")}`
                  : "Active committee register"}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Financial Summary KPI Cards */}
      <section
        aria-label="Member financial summary"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Monthly Vari Paid</CardDescription>
            <CardTitle className="text-2xl font-bold text-success tabular-nums">
              {formatInrFromPaise(ledger.summary.totalVariPaidPaise)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {ledger.summary.totalAdvanceVariPaise > 0 ? (
              <span className="font-medium text-info tabular-nums">
                Includes{" "}
                {formatInrFromPaise(ledger.summary.totalAdvanceVariPaise)} in
                advance ({advanceMonthsCount}{" "}
                {advanceMonthsCount === 1 ? "month" : "months"})
              </span>
            ) : (
              "Posted monthly vari collections"
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Pending Vari Arrears (to Date)</CardDescription>
            <CardTitle className="text-2xl font-bold text-destructive tabular-nums">
              {formatInrFromPaise(ledger.summary.totalPendingVariPaise)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Calculated through{" "}
            {formatMonthLabel(
              ledger.summary.currentIstYear,
              ledger.summary.currentIstMonth,
            )}{" "}
            (IST)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Other Funds &amp; Donations</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground tabular-nums">
              {formatInrFromPaise(ledger.summary.totalOtherFundsPaidPaise)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Zakat, Sadaqah, Ramadan/Eid &amp; Welfare
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Paid (All Funds)</CardDescription>
            <CardTitle className="text-2xl font-bold text-primary tabular-nums">
              {formatInrFromPaise(ledger.summary.totalPaidAllFundsPaise)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {ledger.receipts.filter((r) => r.status === "POSTED").length} posted
            receipts ·{" "}
            {ledger.receipts.filter((r) => r.status === "VOIDED").length} voided
          </CardContent>
        </Card>
      </section>

      {/* Advance Payment Callout Banner */}
      {ledger.summary.totalAdvanceVariPaise > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-info/35 bg-info/10 px-4 py-3 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <Sparkles
              className="mt-0.5 size-4 shrink-0 text-info"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-foreground">
                Advance Monthly Vari Recorded (
                <span className="tabular-nums">
                  {formatInrFromPaise(ledger.summary.totalAdvanceVariPaise)}
                </span>
                )
              </p>
              <p className="text-xs text-muted-foreground">
                Future months paid beyond{" "}
                {formatMonthLabel(
                  ledger.summary.currentIstYear,
                  ledger.summary.currentIstMonth,
                )}{" "}
                are highlighted as <strong>Advance</strong> below and
                included in Total Vari Paid.
              </p>
            </div>
          </div>
          <Badge variant="info" className="tabular-nums">
            {advanceMonthsCount} Advance{" "}
            {advanceMonthsCount === 1 ? "Month" : "Months"}
          </Badge>
        </div>
      )}

      {/* Monthly Vari Timeline */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">
              Monthly Vari Ledger Timeline
            </CardTitle>
            <CardDescription>
              Historical dues resolved strictly from effective-dated fee
              schedules. Advance future-month payments always remain visible.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setTimelineOrder((o) => (o === "desc" ? "asc" : "desc"))
            }
          >
            Sort: {timelineOrder === "desc" ? "Newest First" : "Oldest First"}
          </Button>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Billing Month</TableHead>
                <TableHead className="text-right">Scheduled Due</TableHead>
                <TableHead className="text-right">Paid (Posted)</TableHead>
                <TableHead className="text-right">Pending</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orderedTimeline.map((row) => {
                const statusMeta = getTimelineStatusMeta(row.status);
                return (
                  <TableRow
                    key={row.monthStart}
                    className={row.isFutureMonth ? "bg-info/5" : undefined}
                  >
                    <TableCell className="font-medium tabular-nums">
                      <span>{formatMonthLabel(row.year, row.month)}</span>
                      {row.isFutureMonth && (
                        <span className="ml-2 text-xs font-normal text-info">
                          (Future Month)
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInrFromPaise(row.duePaise)}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-success tabular-nums">
                      {formatInrFromPaise(row.paidPaise)}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-destructive tabular-nums">
                      {row.pendingPaise > 0
                        ? formatInrFromPaise(row.pendingPaise)
                        : "₹0"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusMeta.variant}>
                        {locale === "ml"
                          ? statusMeta.labelMl
                          : statusMeta.labelEn}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Two-column Governance Row: Fee Schedules + DPDP Consent Ledger */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Effective-Dated Fee Schedules */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Effective-Dated Fee Schedules
            </CardTitle>
            <CardDescription>
              Non-overlapping monthly vari history protecting past periods from
              retroactive fee changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {ledger.feeSchedules.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No fee schedules recorded.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Effective From</TableHead>
                    <TableHead>Effective To</TableHead>
                    <TableHead className="text-right">Monthly Rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.feeSchedules.map((sched) => (
                    <TableRow key={sched.id}>
                      <TableCell className="tabular-nums">
                        {formatDateIst(sched.effectiveFrom, "en")}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {sched.effectiveTo ? (
                          formatDateIst(sched.effectiveTo, "en")
                        ) : (
                          <Badge variant="success">Current</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatInrFromPaise(sched.monthlyAmountPaise)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* DPDP Act 2023 Consent Management */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck
                className="size-4 text-primary"
                aria-hidden="true"
              />
              DPDP Act 2023 Consent Ledger
            </CardTitle>
            <CardDescription>
              Granular purpose consents (Sec 6). Granting or withdrawing writes
              an immutable audit trail.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {CONSENT_PURPOSES.map((purpose) => {
              const meta = CONSENT_PURPOSE_LABELS[purpose];
              const isActive = ledger.activeConsentPurposes.includes(purpose);
              const latestRow = ledger.consents.find(
                (c) => c.purpose === purpose,
              );
              const isPending = consentPending === purpose;

              return (
                <div
                  key={purpose}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-foreground">
                        {locale === "ml" ? meta.ml : meta.en}
                      </span>
                      <Badge variant={isActive ? "success" : "outline"}>
                        {isActive ? "Granted" : "Not Granted"}
                      </Badge>
                    </div>
                    {latestRow && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Policy v{latestRow.policyVersion} · {latestRow.channel}{" "}
                        ·{" "}
                        {latestRow.withdrawnAt
                          ? `Withdrawn ${formatDateIst(latestRow.withdrawnAt, "en")}`
                          : `Granted ${formatDateIst(latestRow.grantedAt, "en")}`}
                      </p>
                    )}
                  </div>

                  {canEdit && (
                    <Switch
                      checked={isActive}
                      disabled={isAnonymized || isPending}
                      onCheckedChange={(checked) =>
                        handleConsentToggle(purpose, checked)
                      }
                      aria-label={`Toggle ${meta.en} consent`}
                    />
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Non-Vari Fund Donations */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <HeartHandshake
              className="size-5 text-primary"
              aria-hidden="true"
            />
            Other Fund Contributions (Non-Vari)
          </CardTitle>
          <CardDescription>
            Zakat, Sadaqah, Ramadan/Eid, Masjid Maintenance, and Nikah/Burial
            contributions by this member.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ledger.otherFundDonations.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No non-vari fund contributions recorded yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Receipt #</TableHead>
                  <TableHead>Fund Category</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.otherFundDonations.map((don) => (
                  <TableRow key={don.allocationId}>
                    <TableCell className="tabular-nums">
                      {formatDateIst(don.paidDate, "en")}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {don.receiptNo ? `#${don.receiptNo}` : "Legacy"}
                    </TableCell>
                    <TableCell>
                      <span className="font-medium">
                        {locale === "ml" ? don.fundNameMl : don.fundNameEn}
                      </span>
                    </TableCell>
                    <TableCell>{don.paymentMethod}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          don.receiptStatus === "POSTED"
                            ? "success"
                            : "destructive"
                        }
                      >
                        {don.receiptStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatInrFromPaise(don.allocatedPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Complete Receipt History (POSTED & VOIDED) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Receipt className="size-5 text-primary" aria-hidden="true" />
            Receipt &amp; Allocation History (Append-Only)
          </CardTitle>
          <CardDescription>
            Every posted and voided receipt issued to this member is permanently
            preserved for audit verification.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ledger.receipts.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No receipts issued to this member yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt #</TableHead>
                  <TableHead>Paid Date (IST)</TableHead>
                  <TableHead>Allocations</TableHead>
                  <TableHead>Method &amp; Collector</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.receipts.map((rcpt) => (
                  <TableRow
                    key={rcpt.id}
                    className={
                      rcpt.status === "VOIDED" ? "opacity-75" : undefined
                    }
                  >
                    <TableCell className="tabular-nums">
                      <div className="font-semibold">
                        {rcpt.receiptNo ? `#${rcpt.receiptNo}` : "Legacy"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Book {rcpt.bookNo} · Pg {rcpt.pageNo}
                      </div>
                    </TableCell>

                    <TableCell className="tabular-nums">
                      {formatDateIst(rcpt.paidDate, "en")}
                    </TableCell>

                    <TableCell>
                      <ul className="space-y-1 text-xs">
                        {rcpt.allocations.map((alloc) => (
                          <li
                            key={alloc.id}
                            className="flex flex-wrap items-center gap-1.5"
                          >
                            <CheckCircle2
                              className="size-3 text-primary"
                              aria-hidden="true"
                            />
                            <span className="font-medium">
                              {alloc.fundNameEn}
                            </span>
                            {alloc.billingYear && alloc.billingMonth && (
                              <span className="text-muted-foreground tabular-nums">
                                ({formatMonthLabel(
                                  alloc.billingYear,
                                  alloc.billingMonth,
                                )}
                                )
                              </span>
                            )}
                            <span className="font-semibold tabular-nums">
                              — {formatInrFromPaise(alloc.allocatedPaise)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {rcpt.voidReason && (
                        <p className="mt-1.5 text-xs text-destructive">
                          Voided by {rcpt.voidedByName ?? "Officer"}:{" "}
                          {rcpt.voidReason}
                        </p>
                      )}
                    </TableCell>

                    <TableCell>
                      <div className="text-xs">
                        <div className="font-medium">{rcpt.paymentMethod}</div>
                        <div className="text-muted-foreground">
                          {rcpt.collectedByName}
                        </div>
                        {rcpt.utrReference && (
                          <div className="text-muted-foreground tabular-nums">
                            Ref: {rcpt.utrReference}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge
                        variant={
                          rcpt.status === "POSTED" ? "success" : "destructive"
                        }
                      >
                        {rcpt.status}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right font-semibold tabular-nums">
                      <span
                        className={
                          rcpt.status === "VOIDED" ? "line-through" : undefined
                        }
                      >
                        {formatInrFromPaise(rcpt.totalAmountPaise)}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
