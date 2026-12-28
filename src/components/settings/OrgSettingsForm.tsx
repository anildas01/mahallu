"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookMarked,
  Building2,
  ExternalLink,
  Loader2,
  Save,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { updateOrgSettingsAction } from "@/actions/org.actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OrgSettingsDto } from "@/lib/member-validation";

interface OrgSettingsFormProps {
  initialSettings: OrgSettingsDto;
}

export function OrgSettingsForm({ initialSettings }: OrgSettingsFormProps) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const [mahalluNameEn, setMahalluNameEn] = useState(
    initialSettings.mahalluNameEn,
  );
  const [mahalluNameMl, setMahalluNameMl] = useState(
    initialSettings.mahalluNameMl,
  );
  const [addressEn, setAddressEn] = useState(initialSettings.addressEn);
  const [addressMl, setAddressMl] = useState(initialSettings.addressMl);
  const [registrationNo, setRegistrationNo] = useState(
    initialSettings.registrationNo ?? "",
  );
  const [receiptBookSize, setReceiptBookSize] = useState(
    String(initialSettings.receiptBookSize),
  );
  const [upiVpa, setUpiVpa] = useState(initialSettings.upiVpa ?? "");
  const [upiPayeeName, setUpiPayeeName] = useState(
    initialSettings.upiPayeeName ?? "",
  );
  const [grievanceOfficerName, setGrievanceOfficerName] = useState(
    initialSettings.grievanceOfficerName,
  );
  const [grievanceOfficerContact, setGrievanceOfficerContact] = useState(
    initialSettings.grievanceOfficerContact,
  );
  const [privacyPolicyVersion, setPrivacyPolicyVersion] = useState(
    initialSettings.privacyPolicyVersion,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSaving(true);

    try {
      const result = await updateOrgSettingsAction({
        mahalluNameEn,
        mahalluNameMl,
        addressEn,
        addressMl,
        registrationNo: registrationNo || null,
        receiptBookSize: Number(receiptBookSize),
        upiVpa: upiVpa || null,
        upiPayeeName: upiPayeeName || null,
        grievanceOfficerName,
        grievanceOfficerContact,
        privacyPolicyVersion,
      });

      if (!result.ok) {
        setFormError(result.error.message);
        setFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        return;
      }

      toast.success(
        "Organization branding and DPDP governance settings updated.",
      );
      router.refresh();
    } catch {
      const fallback = "Unable to save organization settings.";
      setFormError(fallback);
      toast.error(fallback);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {formError && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      {/* Section 1: Mahallu Identity & Bilingual Address */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Building2 className="size-5 text-primary" aria-hidden="true" />
            Mahallu Branding &amp; Official Identity
          </CardTitle>
          <CardDescription>
            Displayed on bilingual receipts, committee PDF statements, and the
            public DPDP Privacy Notice.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="org-name-en">Mahallu Name (English) *</Label>
              <Input
                id="org-name-en"
                required
                value={mahalluNameEn}
                onChange={(e) => setMahalluNameEn(e.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.mahalluNameEn)}
              />
              {fieldErrors.mahalluNameEn && (
                <p className="text-xs text-destructive">
                  {fieldErrors.mahalluNameEn[0]}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="org-name-ml">Mahallu Name (Malayalam) *</Label>
              <Input
                id="org-name-ml"
                required
                className="lang-ml"
                value={mahalluNameMl}
                onChange={(e) => setMahalluNameMl(e.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.mahalluNameMl)}
              />
              {fieldErrors.mahalluNameMl && (
                <p className="text-xs text-destructive">
                  {fieldErrors.mahalluNameMl[0]}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="org-addr-en">Address (English) *</Label>
              <Input
                id="org-addr-en"
                required
                value={addressEn}
                onChange={(e) => setAddressEn(e.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.addressEn)}
              />
              {fieldErrors.addressEn && (
                <p className="text-xs text-destructive">
                  {fieldErrors.addressEn[0]}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="org-addr-ml">Address (Malayalam) *</Label>
              <Input
                id="org-addr-ml"
                required
                className="lang-ml"
                value={addressMl}
                onChange={(e) => setAddressMl(e.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.addressMl)}
              />
              {fieldErrors.addressMl && (
                <p className="text-xs text-destructive">
                  {fieldErrors.addressMl[0]}
                </p>
              )}
            </div>
          </div>

          <div className="max-w-md space-y-1.5">
            <Label htmlFor="org-reg-no">
              Waqf / Society Registration Number{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </Label>
            <Input
              id="org-reg-no"
              className="tabular-nums"
              value={registrationNo}
              onChange={(e) => setRegistrationNo(e.target.value)}
              placeholder="e.g., KWB-REG-4092/2018"
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.registrationNo)}
            />
            {fieldErrors.registrationNo && (
              <p className="text-xs text-destructive">
                {fieldErrors.registrationNo[0]}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Receipt Book & UPI */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <BookMarked className="size-5 text-primary" aria-hidden="true" />
            Receipt Book &amp; UPI QR Configuration
          </CardTitle>
          <CardDescription>
            Controls automatic Book/Page numbering for new receipts and optional
            committee UPI QR payment links.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="org-book-size">Receipts per Book (10–500) *</Label>
            <Input
              id="org-book-size"
              type="number"
              min={10}
              max={500}
              required
              className="tabular-nums"
              value={receiptBookSize}
              onChange={(e) => setReceiptBookSize(e.target.value)}
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.receiptBookSize)}
            />
            {fieldErrors.receiptBookSize && (
              <p className="text-xs text-destructive">
                {fieldErrors.receiptBookSize[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="org-upi-vpa">Official Mahallu UPI VPA</Label>
            <Input
              id="org-upi-vpa"
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
              placeholder="mahallufund@sbi"
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.upiVpa)}
            />
            {fieldErrors.upiVpa && (
              <p className="text-xs text-destructive">
                {fieldErrors.upiVpa[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="org-upi-payee">UPI Payee Display Name</Label>
            <Input
              id="org-upi-payee"
              value={upiPayeeName}
              onChange={(e) => setUpiPayeeName(e.target.value)}
              placeholder="Mahallu Jama-ath Committee"
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.upiPayeeName)}
            />
            {fieldErrors.upiPayeeName && (
              <p className="text-xs text-destructive">
                {fieldErrors.upiPayeeName[0]}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 3: DPDP Act 2023 Governance */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
              DPDP Act 2023 Grievance Officer &amp; Policy Version
            </CardTitle>
            <CardDescription>
              Published live on the bilingual public Privacy Notice (
              <code>/privacy</code>) and stamped onto every new member consent
              record.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" asChild>
            <Link href="/privacy" target="_blank" rel="noopener noreferrer">
              <span>Preview /privacy</span>
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="org-go-name">Grievance Officer Name *</Label>
            <Input
              id="org-go-name"
              required
              value={grievanceOfficerName}
              onChange={(e) => setGrievanceOfficerName(e.target.value)}
              placeholder="General Secretary"
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.grievanceOfficerName)}
            />
            {fieldErrors.grievanceOfficerName && (
              <p className="text-xs text-destructive">
                {fieldErrors.grievanceOfficerName[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="org-go-contact">
              Grievance Officer Contact (Email / Office Phone) *
            </Label>
            <Input
              id="org-go-contact"
              required
              value={grievanceOfficerContact}
              onChange={(e) => setGrievanceOfficerContact(e.target.value)}
              placeholder="grievance@mahallu.org / +91 495..."
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.grievanceOfficerContact)}
            />
            {fieldErrors.grievanceOfficerContact && (
              <p className="text-xs text-destructive">
                {fieldErrors.grievanceOfficerContact[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="org-policy-ver">Privacy Policy Version *</Label>
            <Input
              id="org-policy-ver"
              required
              className="tabular-nums"
              value={privacyPolicyVersion}
              onChange={(e) => setPrivacyPolicyVersion(e.target.value)}
              placeholder="1.0"
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.privacyPolicyVersion)}
            />
            {fieldErrors.privacyPolicyVersion && (
              <p className="text-xs text-destructive">
                {fieldErrors.privacyPolicyVersion[0]}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Button type="button" variant="outline" asChild disabled={saving}>
          <Link href="/members">Back to Members</Link>
        </Button>
        <Button type="submit" disabled={saving} aria-busy={saving}>
          {saving ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Saving Settings…
            </>
          ) : (
            <>
              <Save className="size-4" aria-hidden="true" />
              Save Organization Settings
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
