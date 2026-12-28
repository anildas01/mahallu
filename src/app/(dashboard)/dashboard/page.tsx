import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ALL_ROLES, ROLE_LABELS } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Committee Overview",
};

export default async function DashboardPage() {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    redirect("/login?next=/dashboard");
  }

  const { actor } = authResult;
  const roleMeta = ROLE_LABELS[actor.role];

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">{roleMeta.en}</Badge>
          <Badge variant="outline" className="lang-ml">
            {roleMeta.ml}
          </Badge>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Welcome, {actor.name}
        </h1>
        <p className="lang-ml text-base font-medium text-primary">
          സ്വാഗതം — മഹല്ല് ഫണ്ട് കമ്മിറ്റി ഡാഷ്‌ബോർഡ്
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {roleMeta.descriptionEn}
        </p>
      </section>

      <section
        aria-label="Account and governance shortcuts"
        className="grid gap-4 md:grid-cols-2"
      >
        {actor.role === "PRESIDENT_ADMIN" && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="size-4 text-primary" aria-hidden="true" />
                Committee Users &amp; Roles
              </CardTitle>
              <CardDescription>
                Provision office-bearer accounts, assign 5-role permissions, or
                revoke active sessions immediately.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/users">Manage Committee Users</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              Account Security &amp; Password
            </CardTitle>
            <CardDescription>
              Update your committee password and automatically sign out all
              other active sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" asChild>
              <Link href="/settings/security">Manage My Security</Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Active Session Verification
            </CardTitle>
            <CardDescription>
              Signed in as{" "}
              <span className="font-medium text-foreground">
                {actor.username ? `@${actor.username}` : actor.email}
              </span>
              . Every server mutation checks your active status, role
              permissions, and server-side session token in PostgreSQL.
            </CardDescription>
          </CardHeader>
        </Card>
      </section>
    </div>
  );
}
