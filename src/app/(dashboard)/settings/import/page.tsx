import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { ExcelImportWizard } from "@/components/settings/ExcelImportWizard";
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
  title: "Import from Excel",
};

export default async function ExcelImportPage() {
  const authResult = await requireSession(["PRESIDENT_ADMIN", "TREASURER"]);

  if (!authResult.ok) {
    if (authResult.error.code === "UNAUTHORIZED") {
      redirect("/login?next=/settings/import");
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
              Excel import is restricted to the President and Treasurer.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Contact the Mahallu President or Treasurer to import historical
            records from spreadsheets.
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

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
          Import from Excel
        </h1>
        <p className="text-sm text-muted-foreground">
          Safely import households, members, and historical receipts from an
          existing spreadsheet with preview validation and duplicate protection.
        </p>
      </div>

      <ExcelImportWizard />
    </div>
  );
}
