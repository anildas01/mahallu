"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ExternalLink,
  Home,
  Loader2,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { createHouseholdAndMemberAction } from "@/actions/member.actions";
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
import { CONSENT_PURPOSES, type ConsentPurpose } from "@/db/schema";
import {
  CONSENT_CHANNELS,
  CONSENT_PURPOSE_LABELS,
  type ConsentChannel,
  type HouseholdOptionDto,
} from "@/lib/member-validation";

interface AddMemberDialogProps {
  households: HouseholdOptionDto[];
  defaultJoinedDateIst: string;
  onCreated: () => void;
}

const CHANNEL_LABELS: Record<ConsentChannel, string> = {
  PAPER_FORM: "Signed Paper Enrollment Form",
  IN_PERSON_VERBAL: "In-Person Committee Verification",
  DIGITAL: "Digital / Online Submission",
};

export function AddMemberDialog({
  households,
  defaultJoinedDateIst,
  onCreated,
}: AddMemberDialogProps) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  // Household mode
  const [householdMode, setHouseholdMode] = useState<"new" | "existing">("new");
  const [existingHouseholdId, setExistingHouseholdId] = useState<string>("");
  const [wardNo, setWardNo] = useState("");
  const [houseNo, setHouseNo] = useState("");
  const [houseNameEn, setHouseNameEn] = useState("");
  const [houseNameMl, setHouseNameMl] = useState("");
  const [address, setAddress] = useState("");

  // Member fields
  const [nameEn, setNameEn] = useState("");
  const [nameMl, setNameMl] = useState("");
  const [memberCode, setMemberCode] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const [monthlyRupees, setMonthlyRupees] = useState("250");
  const [joinedDate, setJoinedDate] = useState(defaultJoinedDateIst);
  const [isHeadOfHousehold, setIsHeadOfHousehold] = useState(true);

  // DPDP Act 2023 compliance state
  const [isAdultAttested, setIsAdultAttested] = useState(false);
  const [consentChannel, setConsentChannel] =
    useState<ConsentChannel>("PAPER_FORM");
  const [selectedConsents, setSelectedConsents] = useState<ConsentPurpose[]>([
    "CORE_LEDGER",
  ]);

  function resetForm() {
    setHouseholdMode("new");
    setExistingHouseholdId("");
    setWardNo("");
    setHouseNo("");
    setHouseNameEn("");
    setHouseNameMl("");
    setAddress("");
    setNameEn("");
    setNameMl("");
    setMemberCode("");
    setPhoneInput("");
    setMonthlyRupees("250");
    setJoinedDate(defaultJoinedDateIst);
    setIsHeadOfHousehold(true);
    setIsAdultAttested(false);
    setConsentChannel("PAPER_FORM");
    setSelectedConsents(["CORE_LEDGER"]);
    setFormError(null);
    setFieldErrors({});
  }

  function toggleConsent(purpose: ConsentPurpose) {
    setSelectedConsents((prev) =>
      prev.includes(purpose)
        ? prev.filter((item) => item !== purpose)
        : [...prev, purpose],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const payload = {
        existingHouseholdId:
          householdMode === "existing" && existingHouseholdId
            ? Number(existingHouseholdId)
            : null,
        wardNo: householdMode === "new" ? wardNo : null,
        houseNo: householdMode === "new" ? houseNo : null,
        houseNameEn: householdMode === "new" ? houseNameEn : null,
        houseNameMl: householdMode === "new" ? houseNameMl : null,
        address: householdMode === "new" ? address : null,
        memberCode: memberCode || null,
        nameEn,
        nameMl: nameMl || null,
        phoneE164: phoneInput || null,
        isHeadOfHousehold,
        isAdultAttested,
        monthlyRupees,
        joinedDate,
        consents: selectedConsents,
        consentChannel,
      };

      const result = await createHouseholdAndMemberAction(payload);
      if (!result.ok) {
        setFormError(result.error.message);
        setFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        return;
      }

      toast.success(
        `Enrolled ${result.data.nameEn} with monthly vari schedule from ${result.data.initialEffectiveFrom}.`,
      );
      resetForm();
      setOpen(false);
      onCreated();
    } catch {
      const fallback = "Unable to register household and member.";
      setFormError(fallback);
      toast.error(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          resetForm();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus className="size-4" aria-hidden="true" />
          <span>Add Household &amp; Member</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Enroll Household &amp; Mahallu Member</DialogTitle>
          <DialogDescription>
            Creates a household record (or links an existing house), sets the
            initial effective-dated monthly vari fee schedule, and records DPDP
            Act 2023 consent.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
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

          {/* Section 1: Household */}
          <fieldset className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
            <legend className="flex items-center gap-1.5 px-1 text-sm font-semibold text-foreground">
              <Home className="size-4 text-primary" aria-hidden="true" />
              <span>Household Details</span>
              <span className="lang-ml text-xs font-normal text-muted-foreground">
                (കുടുംബ വിവരങ്ങൾ)
              </span>
            </legend>

            {households.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={householdMode === "new" ? "default" : "outline"}
                  onClick={() => setHouseholdMode("new")}
                  disabled={submitting}
                >
                  Create New Household
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={householdMode === "existing" ? "default" : "outline"}
                  onClick={() => setHouseholdMode("existing")}
                  disabled={submitting}
                >
                  Link Existing Household ({households.length})
                </Button>
              </div>
            )}

            {householdMode === "existing" ? (
              <div className="space-y-1.5">
                <Label htmlFor="am-existing-hh">Select Household</Label>
                <Select
                  value={existingHouseholdId}
                  onValueChange={setExistingHouseholdId}
                  disabled={submitting}
                >
                  <SelectTrigger id="am-existing-hh">
                    <SelectValue placeholder="Choose an existing household" />
                  </SelectTrigger>
                  <SelectContent>
                    {households.map((hh) => (
                      <SelectItem key={hh.id} value={String(hh.id)}>
                        {hh.wardNo ? `W-${hh.wardNo} · ` : ""}
                        {hh.houseNo ? `#${hh.houseNo} · ` : ""}
                        {hh.houseNameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.existingHouseholdId && (
                  <p className="text-xs text-destructive">
                    {fieldErrors.existingHouseholdId[0]}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="am-ward">Ward No</Label>
                    <Input
                      id="am-ward"
                      value={wardNo}
                      onChange={(e) => setWardNo(e.target.value)}
                      placeholder="01"
                      disabled={submitting}
                      aria-invalid={Boolean(fieldErrors.wardNo)}
                    />
                    {fieldErrors.wardNo && (
                      <p className="text-xs text-destructive">
                        {fieldErrors.wardNo[0]}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="am-house-no">House No</Label>
                    <Input
                      id="am-house-no"
                      value={houseNo}
                      onChange={(e) => setHouseNo(e.target.value)}
                      placeholder="104A"
                      disabled={submitting}
                      aria-invalid={Boolean(fieldErrors.houseNo)}
                    />
                    {fieldErrors.houseNo && (
                      <p className="text-xs text-destructive">
                        {fieldErrors.houseNo[0]}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="am-house-en">
                      House Name (English) *
                    </Label>
                    <Input
                      id="am-house-en"
                      required
                      value={houseNameEn}
                      onChange={(e) => setHouseNameEn(e.target.value)}
                      placeholder="Palm Grove Manzil"
                      disabled={submitting}
                      aria-invalid={Boolean(fieldErrors.houseNameEn)}
                    />
                    {fieldErrors.houseNameEn && (
                      <p className="text-xs text-destructive">
                        {fieldErrors.houseNameEn[0]}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="am-house-ml">
                      House Name (Malayalam)
                    </Label>
                    <Input
                      id="am-house-ml"
                      className="lang-ml"
                      value={houseNameMl}
                      onChange={(e) => setHouseNameMl(e.target.value)}
                      placeholder="പാം ഗ്രോവ് മൻസിൽ"
                      disabled={submitting}
                      aria-invalid={Boolean(fieldErrors.houseNameMl)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="am-address">Address / Locality</Label>
                  <Input
                    id="am-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Masjid Lane, Ward 01, Kerala"
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.address)}
                  />
                </div>
              </div>
            )}
          </fieldset>

          {/* Section 2: Member Details */}
          <fieldset className="space-y-3 rounded-lg border border-border p-4">
            <legend className="px-1 text-sm font-semibold text-foreground">
              Member &amp; Monthly Vari{" "}
              <span className="lang-ml text-xs font-normal text-muted-foreground">
                (അംഗവും മാസവരിയും)
              </span>
            </legend>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="am-name-en">Full Name (English) *</Label>
                <Input
                  id="am-name-en"
                  required
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="Muhammed Ameen K."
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
                <Label htmlFor="am-name-ml">Full Name (Malayalam)</Label>
                <Input
                  id="am-name-ml"
                  className="lang-ml"
                  value={nameMl}
                  onChange={(e) => setNameMl(e.target.value)}
                  placeholder="മുഹമ്മദ് അമീൻ കെ."
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.nameMl)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="am-phone">
                  Mobile Number{" "}
                  <span className="font-normal text-muted-foreground">
                    (India +91)
                  </span>
                </Label>
                <Input
                  id="am-phone"
                  type="tel"
                  className="tabular-nums"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="9847012345 or +919847012345"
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
                <Label htmlFor="am-code">
                  Member Code{" "}
                  <span className="font-normal text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <Input
                  id="am-code"
                  className="tabular-nums uppercase"
                  value={memberCode}
                  onChange={(e) => setMemberCode(e.target.value)}
                  placeholder="MH-0118"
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
                <Label htmlFor="am-fee">Monthly Vari (₹) *</Label>
                <Input
                  id="am-fee"
                  type="number"
                  step="0.01"
                  min="1"
                  max="100000"
                  required
                  className="tabular-nums"
                  value={monthlyRupees}
                  onChange={(e) => setMonthlyRupees(e.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.monthlyRupees)}
                />
                {fieldErrors.monthlyRupees && (
                  <p className="text-xs text-destructive">
                    {fieldErrors.monthlyRupees[0]}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="am-joined">Joined Date (IST) *</Label>
                <Input
                  id="am-joined"
                  type="date"
                  required
                  className="tabular-nums"
                  value={joinedDate}
                  onChange={(e) => setJoinedDate(e.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.joinedDate)}
                />
                {fieldErrors.joinedDate && (
                  <p className="text-xs text-destructive">
                    {fieldErrors.joinedDate[0]}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/20 px-3 py-2.5">
              <div className="space-y-0.5">
                <Label htmlFor="am-head" className="text-sm font-medium">
                  Head of Household
                </Label>
                <p className="text-xs text-muted-foreground">
                  Primary Mahallu vari account holder for this house.
                </p>
              </div>
              <Switch
                id="am-head"
                checked={isHeadOfHousehold}
                onCheckedChange={setIsHeadOfHousehold}
                disabled={submitting}
              />
            </div>
          </fieldset>

          {/* Section 3: DPDP Act 2023 Consent & 18+ Attestation */}
          <fieldset className="space-y-3 rounded-lg border border-primary/30 bg-secondary/40 p-4">
            <legend className="flex items-center gap-1.5 px-1 text-sm font-semibold text-secondary-foreground">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              <span>DPDP Act 2023 Attestation &amp; Consent</span>
            </legend>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Inform the member of their rights under the bilingual Privacy
                Notice before saving personal data.
              </span>
              <Link
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline"
              >
                <span>View Privacy Notice (EN | മല)</span>
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </div>

            <label
              htmlFor="am-adult-attested"
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-border bg-card p-3"
            >
              <input
                id="am-adult-attested"
                type="checkbox"
                checked={isAdultAttested}
                onChange={(e) => setIsAdultAttested(e.target.checked)}
                disabled={submitting}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span className="space-y-0.5 text-sm">
                <span className="block font-semibold text-foreground">
                  18+ / Head of Household Attestation (Required — DPDP Sec 9) *
                </span>
                <span className="block text-xs text-muted-foreground">
                  I confirm this member is an adult (18 years or older) or head
                  of household; no minor&apos;s personal data is being
                  registered.
                </span>
              </span>
            </label>
            {fieldErrors.isAdultAttested && (
              <p className="text-xs text-destructive">
                {fieldErrors.isAdultAttested[0]}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="am-consent-channel">Consent Capture Channel</Label>
              <Select
                value={consentChannel}
                onValueChange={(v) => setConsentChannel(v as ConsentChannel)}
                disabled={submitting}
              >
                <SelectTrigger id="am-consent-channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONSENT_CHANNELS.map((ch) => (
                    <SelectItem key={ch} value={ch}>
                      {CHANNEL_LABELS[ch]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold tracking-wide text-foreground uppercase">
                Consent Purposes
              </span>
              {CONSENT_PURPOSES.map((purpose) => {
                const meta = CONSENT_PURPOSE_LABELS[purpose];
                const checked = selectedConsents.includes(purpose);
                const isCore = purpose === "CORE_LEDGER";
                return (
                  <label
                    key={purpose}
                    htmlFor={`am-consent-${purpose}`}
                    className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-border bg-card p-3"
                  >
                    <input
                      id={`am-consent-${purpose}`}
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleConsent(purpose)}
                      disabled={submitting}
                      className="mt-0.5 size-4 shrink-0 accent-primary"
                    />
                    <span className="space-y-0.5 text-sm">
                      <span className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                        <span>{meta.en}</span>
                        {isCore && (
                          <span className="text-xs font-semibold text-primary">
                            (Mandatory)
                          </span>
                        )}
                      </span>
                      <span className="lang-ml block text-xs text-primary">
                        {meta.ml}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {meta.descriptionEn}
                      </span>
                    </span>
                  </label>
                );
              })}
              {fieldErrors.consents && (
                <p className="text-xs text-destructive">
                  {fieldErrors.consents[0]}
                </p>
              )}
            </div>
          </fieldset>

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
                  Saving Member…
                </>
              ) : (
                "Save Household & Member"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
