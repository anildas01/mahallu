import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getOrgSettingsAction } from "@/actions/org.actions";
import { PresidentSignatureManager } from "@/components/settings/PresidentSignatureManager";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChangePasswordForm } from "@/components/users/ChangePasswordForm";
import { ALL_ROLES, ROLE_LABELS } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Account Security",
};

export default async function SecuritySettingsPage() {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    redirect("/login?next=/settings/security");
  }

  const { actor } = authResult;
  const roleMeta = ROLE_LABELS[actor.role];
  const isPresident = actor.role === "PRESIDENT_ADMIN";
  const orgResult = isPresident ? await getOrgSettingsAction() : null;
  const org = orgResult && orgResult.ok ? orgResult.data : null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
          Account Security
        </h1>
        <p className="text-sm text-muted-foreground">
          Review your profile, digital signature, and login password.
        </p>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Signed-In Committee Profile
          </CardTitle>
          <CardDescription>
            Review your committee role and update your password regularly to
            keep Mahallu records protected.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Name</p>
            <p className="font-semibold text-foreground">{actor.name}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Username / Email
            </p>
            <p className="font-medium text-foreground">
              {actor.username ? `@${actor.username}` : actor.email}
            </p>
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Assigned Role
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">{roleMeta.en}</Badge>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {roleMeta.descriptionEn}
            </p>
          </div>
        </CardContent>
      </Card>

      {isPresident && (
        <PresidentSignatureManager
          initialSignatureDataUrl={org?.presidentSignatureDataUrl ?? null}
          initialSignatoryName={org?.presidentSignatoryName ?? null}
          initialSignatoryTitle={org?.presidentSignatoryTitle ?? "President"}
          initialUpdatedAt={org?.presidentSignatureUpdatedAt ?? null}
          defaultName={actor.name}
        />
      )}

      <ChangePasswordForm actorName={actor.name} />
    </div>
  );
}
