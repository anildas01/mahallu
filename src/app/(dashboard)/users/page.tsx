import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, KeyRound, ShieldAlert } from "lucide-react";
import { listUsersAction } from "@/actions/user.actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { UserManagementClient } from "@/components/users/UserManagementClient";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Committee Users & Roles",
};

export default async function UsersPage() {
  const authResult = await requireSession(["PRESIDENT_ADMIN"]);

  if (!authResult.ok) {
    if (authResult.error.code === "UNAUTHORIZED") {
      redirect("/login?next=/users");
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
              പ്രവേശനാനുമതിയില്ല — പ്രസിഡന്റ് / അഡ്മിൻ മാത്രം
            </p>
            <CardDescription>
              Committee user provisioning and role assignments are restricted to
              the Mahallu President / Admin role.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            You can still update your own login password and review your account
            security settings at any time.
          </CardContent>
          <CardFooter className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/settings/security">
                <KeyRound className="size-4" aria-hidden="true" />
                Change My Password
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

  const usersResult = await listUsersAction();
  const initialUsers = usersResult.ok ? usersResult.data : [];

  return (
    <UserManagementClient
      initialUsers={initialUsers}
      currentActor={authResult.actor}
    />
  );
}
