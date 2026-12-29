import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, FileSpreadsheet, PenTool, ShieldAlert, Users } from "lucide-react";
import { getOrgSettingsAction } from "@/actions/org.actions";
import { OrgSettingsForm } from "@/components/settings/OrgSettingsForm";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { DEFAULT_ORGANIZATION_SETTINGS } from "@/db/seed-funds";
import type { OrgSettingsDto } from "@/lib/member-validation";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Organization Settings",
};

export default async function OrganizationSettingsPage() {
  const authResult = await requireSession([
    "PRESIDENT_ADMIN",
    "SECRETARY",
    "TREASURER",
  ]);

  if (!authResult.ok) {
    if (authResult.error.code === "UNAUTHORIZED") {
      redirect("/login?next=/settings/organization");
    }

    return (
      <div className="mx-auto max-w-xl py-8">
        <Card>
          <CardHeader>
            <div className="mb-2 inline-flex size-11 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl leading-tight font-semibold tracking-tight">
              Access Restricted
            </h1>
            <CardDescription>
              Organization settings can only be updated by the President,
              Secretary, or Treasurer.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            You can view the published DPDP Privacy Notice or return to the
            Members Register.
          </CardContent>
          <CardFooter className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/members">
                <Users className="size-4" aria-hidden="true" />
                Members Register
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/dashboard">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Overview
              </Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  const settingsResult = await getOrgSettingsAction();
  const initialSettings: OrgSettingsDto = settingsResult.ok
    ? settingsResult.data
    : {
        id: DEFAULT_ORGANIZATION_SETTINGS.id,
        mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
        mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
        addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
        addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
        registrationNo: null,
        receiptBookSize: DEFAULT_ORGANIZATION_SETTINGS.receiptBookSize,
        upiVpa: null,
        upiPayeeName: null,
        grievanceOfficerName:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
        grievanceOfficerContact:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
        privacyPolicyVersion:
          DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
        presidentSignatureDataUrl: null,
        presidentSignatoryName: null,
        presidentSignatoryTitle: "President",
        presidentSignatureUpdatedAt: null,
        updatedByUserId: null,
        updatedAt: null,
      };

  const canImportExcel =
    authResult.actor.role === "PRESIDENT_ADMIN" ||
    authResult.actor.role === "TREASURER";
  const isPresident = authResult.actor.role === "PRESIDENT_ADMIN";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            Organization Settings
          </h1>
          <p className="text-sm text-muted-foreground">
            Update Mahallu name, address, receipt book size, UPI details, and
            privacy contact.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPresident && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/settings/security#president-signature">
                <PenTool className="size-4" aria-hidden="true" />
                <span>President Signature</span>
              </Link>
            </Button>
          )}
          {canImportExcel && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/settings/import">
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                <span>Import from Excel</span>
              </Link>
            </Button>
          )}
        </div>
      </div>

      <OrgSettingsForm initialSettings={initialSettings} />
    </div>
  );
}
