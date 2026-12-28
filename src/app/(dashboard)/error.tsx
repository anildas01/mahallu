"use client";

import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

interface DashboardErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function DashboardError({ error, reset }: DashboardErrorProps) {
  const { locale } = usePreferences();

  return (
    <div className="motion-fade-up mx-auto my-8 max-w-lg rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
      <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-full bg-destructive/15 text-destructive">
        <AlertTriangle className="size-6" aria-hidden="true" />
      </span>

      <h1 className="text-xl font-bold text-foreground">
        {t(locale, "common.errorTitle")}
      </h1>
      <p className="lang-ml mt-1 text-sm font-medium text-primary">
        {locale === "ml" ? "Something went wrong" : "എന്തോ പിശക് സംഭവിച്ചു"}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(locale, "common.errorDesc")}
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-muted-foreground">
          Ref: {error.digest}
        </p>
      )}

      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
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
  );
}
