import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { listAuditLogsAction } from "@/actions/report.actions";
import { AuditLogClient } from "@/components/audit/AuditLogClient";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Immutable Audit Log",
};

export default async function AuditLogPage() {
  const authResult = await requireSession([
    "PRESIDENT_ADMIN",
    "TREASURER",
    "AUDITOR",
  ]);

  if (!authResult.ok) {
    if (authResult.error.code === "UNAUTHORIZED") {
      redirect("/login?next=/audit");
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
              പ്രവേശനാനുമതിയില്ല — പ്രസിഡന്റ് / ട്രഷറർ / ഓഡിറ്റർ മാത്രം
            </p>
            <CardDescription>
              The immutable audit trail is restricted to President / Admin,
              Treasurer, and Internal Auditor roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            All financial mutations and exports continue to be recorded
            automatically for statutory Mahallu verification.
          </CardContent>
          <CardFooter>
            <Button variant="outline" asChild>
              <Link href="/dashboard">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Dashboard
              </Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  const logsResult = await listAuditLogsAction({ page: 1, pageSize: 25 });
  const initialResult = logsResult.ok
    ? logsResult.data
    : { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 };

  return <AuditLogClient initialResult={initialResult} />;
}
