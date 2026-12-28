import { Loader2, ShieldCheck } from "lucide-react";

export default function RootLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4 text-center"
    >
      <span className="motion-pulse-subtle inline-flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <ShieldCheck className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
          <Loader2
            className="size-4 animate-spin text-primary"
            aria-hidden="true"
          />
          <span>Loading Mahallu Fund…</span>
        </p>
        <p className="lang-ml text-xs font-medium text-primary">
          മഹല്ല് ഫണ്ട് ലോഡ് ചെയ്യുന്നു…
        </p>
      </div>
    </div>
  );
}
