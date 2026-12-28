"use client";

import { useMemo, useState, type FormEvent } from "react";
import { AlertCircle, CalendarClock, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateMemberAction } from "@/actions/member.actions";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { MEMBER_STATUSES, type MemberStatus } from "@/db/schema";
import { formatInrFromPaise, rupeesToPaise } from "@/lib/dates";
import {
  MEMBER_STATUS_LABELS,
  type MemberLedgerDto,
} from "@/lib/member-validation";
import type { Role } from "@/lib/rbac";

interface EditMemberDialogProps {
  member: MemberLedgerDto["member"];
  household: MemberLedgerDto["household"];
  latestScheduleEffectiveFrom: string | null;
  defaultNextMonthIso: string; // e.g., "2026-03"
  actorRole: Role;
  onUpdated: () => void;
}

function formatPaiseForInput(paise: number): string {
  const whole = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, "0")}`;
}

export function EditMemberDialog({
  member,
  household,
  latestScheduleEffectiveFrom,
  defaultNextMonthIso,
  actorRole,
  onUpdated,
}: EditMemberDialogProps) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const initialRupees = formatPaiseForInput(member.currentMonthlyPaise);

  const [nameEn, setNameEn] = useState(member.nameEn);
  const [nameMl, setNameMl] = useState(member.nameMl ?? "");
  const [phoneInput, setPhoneInput] = useState(member.phoneE164 ?? "");
  const [memberCode, setMemberCode] = useState(member.memberCode ?? "");
  const [isHeadOfHousehold, setIsHeadOfHousehold] = useState(
    member.isHeadOfHousehold,
  );
  const [status, setStatus] = useState<MemberStatus>(member.status);
  const [newMonthlyRupees, setNewMonthlyRupees] = useState(initialRupees);
  const [feeEffectiveMonth, setFeeEffectiveMonth] =
    useState(defaultNextMonthIso);

  const [houseNameEn, setHouseNameEn] = useState(household.houseNameEn);
  const [houseNameMl, setHouseNameMl] = useState(household.houseNameMl ?? "");
  const [wardNo, setWardNo] = useState(household.wardNo ?? "");
  const [houseNo, setHouseNo] = useState(household.houseNo ?? "");

  const canChangeArchiveStatus =
    actorRole === "PRESIDENT_ADMIN" || actorRole === "SECRETARY";

  const feeChanged = useMemo(() => {
    try {
      const parsedPaise = rupeesToPaise(newMonthlyRupees);
      return parsedPaise !== BigInt(member.currentMonthlyPaise);
    } catch {
      return newMonthlyRupees.trim() !== initialRupees;
    }
  }, [newMonthlyRupees, member.currentMonthlyPaise, initialRupees]);

  function resetToCurrent() {
    setNameEn(member.nameEn);
    setNameMl(member.nameMl ?? "");
    setPhoneInput(member.phoneE164 ?? "");
    setMemberCode(member.memberCode ?? "");
    setIsHeadOfHousehold(member.isHeadOfHousehold);
    setStatus(member.status);
    setNewMonthlyRupees(formatPaiseForInput(member.currentMonthlyPaise));
    setFeeEffectiveMonth(defaultNextMonthIso);
    setHouseNameEn(household.houseNameEn);
    setHouseNameMl(household.houseNameMl ?? "");
    setWardNo(household.wardNo ?? "");
    setHouseNo(household.houseNo ?? "");
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const result = await updateMemberAction({
        memberId: member.id,
        nameEn,
        nameMl: nameMl || null,
        phoneE164: phoneInput || null,
        memberCode: memberCode || null,
        isHeadOfHousehold,
        status: canChangeArchiveStatus ? status : undefined,
        newMonthlyRupees: feeChanged ? newMonthlyRupees : undefined,
        feeEffectiveFrom:
          feeChanged && feeEffectiveMonth
            ? `${feeEffectiveMonth}-01`
            : undefined,
        houseNameEn,
        houseNameMl: houseNameMl || null,
        wardNo: wardNo || null,
        houseNo: houseNo || null,
      });

      if (!result.ok) {
        setFormError(result.error.message);
        setFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        return;
      }

      toast.success(
        result.data.feeChanged
          ? `Updated ${result.data.nameEn} and added new monthly vari schedule effective ${result.data.feeEffectiveFrom}.`
          : `Updated ${result.data.nameEn}.`,
      );
      setOpen(false);
      onUpdated();
    } catch {
      const fallback = "Unable to update member details.";
      setFormError(fallback);
      toast.error(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  const isAnonymized = member.anonymizedAt !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          resetToCurrent();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" disabled={isAnonymized}>
          <Pencil className="size-4" aria-hidden="true" />
          <span>Edit Member &amp; Fee</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Member &amp; Effective-Dated Fee</DialogTitle>
          <DialogDescription>
            Update member contact info, household labels, or schedule a monthly
            vari rate change without altering historical paid or pending months.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formError && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="em-name-en">Full Name (English) *</Label>
              <Input
                id="em-name-en"
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.nameEn)}
              />
              {fieldErrors.nameEn && (
                <p className="text-xs text-destructive">
                  {fieldErrors.nameEn[0]}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="em-name-ml">Full Name (Malayalam)</Label>
              <Input
                id="em-name-ml"
                className="lang-ml"
                value={nameMl}
                onChange={(e) => setNameMl(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="em-phone">Mobile Number (+91)</Label>
              <Input
                id="em-phone"
                type="tel"
                className="tabular-nums"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="9847012345"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.phoneE164)}
              />
              {fieldErrors.phoneE164 && (
                <p className="text-xs text-destructive">
                  {fieldErrors.phoneE164[0]}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="em-code">Member Code</Label>
              <Input
                id="em-code"
                className="tabular-nums uppercase"
                value={memberCode}
                onChange={(e) => setMemberCode(e.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.memberCode)}
              />
              {fieldErrors.memberCode && (
                <p className="text-xs text-destructive">
                  {fieldErrors.memberCode[0]}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="em-house-en">House Name (English)</Label>
              <Input
                id="em-house-en"
                value={houseNameEn}
                onChange={(e) => setHouseNameEn(e.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.houseNameEn)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="em-house-ml">House Name (Malayalam)</Label>
              <Input
                id="em-house-ml"
                className="lang-ml"
                value={houseNameMl}
                onChange={(e) => setHouseNameMl(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="em-ward">Ward No</Label>
              <Input
                id="em-ward"
                value={wardNo}
                onChange={(e) => setWardNo(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="em-house-no">House No</Label>
              <Input
                id="em-house-no"
                value={houseNo}
                onChange={(e) => setHouseNo(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="em-status">Status</Label>
              <Select
                value={status}
                onValueChange={(val) => setStatus(val as MemberStatus)}
                disabled={submitting || !canChangeArchiveStatus}
              >
                <SelectTrigger id="em-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEMBER_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {MEMBER_STATUS_LABELS[st].en}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/20 px-3 py-2.5">
            <Label htmlFor="em-head" className="text-sm font-medium">
              Head of Household
            </Label>
            <Switch
              id="em-head"
              checked={isHeadOfHousehold}
              onCheckedChange={setIsHeadOfHousehold}
              disabled={submitting}
            />
          </div>

          {/* Effective-Dated Fee Schedule Change */}
          <div className="space-y-3 rounded-lg border border-primary/30 bg-secondary/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-secondary-foreground">
                <CalendarClock
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                <span>Effective-Dated Monthly Vari</span>
              </div>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                Current: {formatInrFromPaise(member.currentMonthlyPaise)}/mo
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="em-fee">Monthly Vari (₹)</Label>
                <Input
                  id="em-fee"
                  type="number"
                  step="0.01"
                  min="1"
                  max="100000"
                  className="tabular-nums"
                  value={newMonthlyRupees}
                  onChange={(e) => setNewMonthlyRupees(e.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.newMonthlyRupees)}
                />
                {fieldErrors.newMonthlyRupees && (
                  <p className="text-xs text-destructive">
                    {fieldErrors.newMonthlyRupees[0]}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="em-fee-month">
                  Effective From (1st of Month) {feeChanged ? "*" : ""}
                </Label>
                <Input
                  id="em-fee-month"
                  type="month"
                  className="tabular-nums"
                  value={feeEffectiveMonth}
                  onChange={(e) => setFeeEffectiveMonth(e.target.value)}
                  disabled={submitting || !feeChanged}
                  required={feeChanged}
                  aria-invalid={Boolean(fieldErrors.feeEffectiveFrom)}
                />
                {fieldErrors.feeEffectiveFrom && (
                  <p className="text-xs text-destructive">
                    {fieldErrors.feeEffectiveFrom[0]}
                  </p>
                )}
              </div>
            </div>

            {feeChanged && (
              <div className="rounded-md border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  Retroactive Protection Active:
                </p>
                <p>
                  This will close the prior schedule{" "}
                  {latestScheduleEffectiveFrom
                    ? `(started ${latestScheduleEffectiveFrom})`
                    : ""}{" "}
                  on the last day of the prior month and apply{" "}
                  <span className="font-semibold text-primary tabular-nums">
                    ₹{newMonthlyRupees}
                  </span>{" "}
                  strictly from{" "}
                  <span className="font-semibold text-foreground tabular-nums">
                    {feeEffectiveMonth}-01
                  </span>{" "}
                  onward. Past paid &amp; due months will never change.
                </p>
                <p className="lang-ml mt-1 text-primary">
                  പുതിയ മാസവരി തിരഞ്ഞെടുത്ത മാസം മുതൽ മാത്രം പ്രാബല്യത്തിൽ വരും.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} aria-busy={submitting}>
              {submitting ? (
                <>
                  <Loader2
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  Saving Changes…
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
