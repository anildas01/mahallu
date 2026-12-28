import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert, Users } from "lucide-react";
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
  title: "Organization & DPDP Settings",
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
              Access Restricted (403 Forbidden)
            </h1>
            <p className="lang-ml text-sm font-medium text-destructive">
              പ്രവേശനാനുമതിയില്ല — പ്രസിഡന്റ് / സെക്രട്ടറി / ട്രഷറർ മാത്രം
            </p>
            <CardDescription>
              Mahallu organization branding, receipt book configuration, and
              DPDP Grievance Officer details can only be modified by the
              President / Admin, Secretary, or Treasurer.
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
        updatedByUserId: null,
        updatedAt: null,
      };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Organization &amp; DPDP Settings
        </h1>
        <p className="lang-ml text-base font-medium text-primary">
          മഹല്ല് സ്ഥാപന വിവരങ്ങളും ഡി.പി.ഡി.പി. സ്വകാര്യതാ ക്രമീകരണങ്ങളും
        </p>
        <p className="text-sm text-muted-foreground">
          Configure official bilingual Mahallu branding, receipt book size,
          committee UPI details, and the DPDP Act 2023 Grievance Officer.
        </p>
      </div>

      <OrgSettingsForm initialSettings={initialSettings} />
    </div>
  );
}
