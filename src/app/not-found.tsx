import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function RootNotFound() {
  return (
    <main className="motion-fade-up flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12 text-center">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
          <Compass className="size-6" aria-hidden="true" />
        </span>

        <div className="space-y-1.5">
          <p className="text-xs font-bold tracking-widest text-primary uppercase tabular-nums">
            404
          </p>
          <h1 className="text-xl font-bold text-foreground">Page Not Found</h1>
          <p className="lang-ml text-sm font-medium text-primary">
            പേജ് കണ്ടെത്താനായില്ല
          </p>
          <p className="text-sm text-muted-foreground">
            The page you requested does not exist or has been moved.
          </p>
        </div>

        <Button asChild className="min-h-11">
          <Link href="/dashboard">
            <Home className="size-4" aria-hidden="true" />
            <span>Go to Dashboard / ഡാഷ്‌ബോർഡ്</span>
          </Link>
        </Button>
      </div>
    </main>
  );
}
