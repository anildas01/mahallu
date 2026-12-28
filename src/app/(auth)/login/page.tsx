import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Committee Sign In",
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedParams = await searchParams;
  const rawNext = Array.isArray(resolvedParams.next)
    ? resolvedParams.next[0]
    : resolvedParams.next;
  const safeNext = sanitizeRedirectPath(rawNext, "/dashboard");

  const existingSession = await requireSession().catch(() => null);
  if (existingSession?.ok) {
    redirect(safeNext);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10 sm:px-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="inline-flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
          <ShieldCheck className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-center gap-2">
            <Badge variant="secondary">Mahallu Fund v2</Badge>
            <Badge variant="outline">5-Role RBAC</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Committee Sign In
          </h1>
          <p className="lang-ml text-base font-medium text-primary">
            കമ്മിറ്റി ലോഗിൻ — മഹല്ല് ഫണ്ട്
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Authorized Office-Bearers</CardTitle>
          <CardDescription>
            Sign in with your assigned committee username or email to access the
            Mahallu ledger and vari collection register.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm nextPath={safeNext} />
        </CardContent>
        <CardFooter className="flex-col items-start gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <p>
            Protected by database-backed rate limiting (5 attempts per 15
            minutes) and 8-hour server-verified sessions.
          </p>
          <p>
            Need access or a password reset? Contact your Mahallu President /
            Admin.
          </p>
        </CardFooter>
      </Card>

      <div className="text-center">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to overview
        </Link>
      </div>
    </main>
  );
}
