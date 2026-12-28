import Link from "next/link";
import { BookOpenCheck, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-center gap-8 px-4 py-12 sm:px-6">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Mahallu Fund v2</Badge>
          <Badge variant="secondary">Asia/Kolkata (IST)</Badge>
          <Badge variant="outline">Audit-Grade Ledger</Badge>
        </div>

        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Mahallu Fund &amp; Community Treasury
          </h1>
          <p className="lang-ml text-lg font-medium text-primary">
            മഹല്ല് ഫണ്ട് — പ്രതിമാസ വരി &amp; കമ്മിറ്റി കണക്കുപുസ്തകം
          </p>
          <p className="max-w-2xl text-base text-muted-foreground">
            Transparent, append-only collection receipts, monthly vari dues
            tracking, and bilingual English / Malayalam financial statements
            built for Kerala Mahallu committees.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button size="lg" asChild>
            <Link href="/login">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Committee Sign In
            </Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/users">
              <Users className="size-4" aria-hidden="true" />
              Committee &amp; User Roles
            </Link>
          </Button>
        </div>
      </section>

      <section
        aria-label="Core governance guarantees"
        className="grid gap-4 md:grid-cols-3"
      >
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Verified Security Posture
            </CardTitle>
            <CardDescription>
              Strict CSP, HSTS, verified PostgreSQL TLS, and 5-role committee
              RBAC.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Every mutation requires an authenticated session and writes an
            immutable audit trail.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpenCheck
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Exact Paisa Accounting
            </CardTitle>
            <CardDescription>
              All balances stored as integer paise with monotonic receipt
              sequences.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Zero floating-point rounding drift and rupee-for-rupee cashbook
            reconciliation.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" aria-hidden="true" />
              Bilingual &amp; Accessible
            </CardTitle>
            <CardDescription>
              English and Malayalam typography tuned for crisp readability.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Designed to WCAG 2.2 AA contrast standards across light and dark
            themes.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
