"use client";

import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

interface RootErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RootError({ error, reset }: RootErrorProps) {
  const { locale } = usePreferences();

  return (
    <main className="motion-fade-up flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12 text-center">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-destructive/15 text-destructive">
          <AlertTriangle className="size-6" aria-hidden="true" />
        </span>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-foreground">
            {t(locale, "common.errorTitle")}
          </h1>
          <p className="lang-ml text-sm font-medium text-primary">
            {locale === "ml"
              ? "Something went wrong"
              : "എന്തോ പിശക് സംഭവിച്ചു"}
          </p>
          <p className="text-sm text-muted-foreground">
            {t(locale, "common.errorDesc")}
          </p>
          {error.digest && (
            <p className="pt-1 font-mono text-xs text-muted-foreground">
              Ref: {error.digest}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button type="button" onClick={reset} className="min-h-11">
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>{t(locale, "common.retry")}</span>
          </Button>
          <Button variant="outline" asChild className="min-h-11">
            <Link href="/dashboard">
              <Home className="size-4" aria-hidden="true" />
              <span>{t(locale, "common.goHome")}</span>
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
