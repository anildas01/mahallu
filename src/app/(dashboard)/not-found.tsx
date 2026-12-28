import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardNotFound() {
  return (
    <div className="motion-fade-up mx-auto my-8 max-w-lg rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
      <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-full bg-secondary text-primary">
        <Compass className="size-6" aria-hidden="true" />
      </span>

      <p className="text-xs font-bold tracking-widest text-primary uppercase tabular-nums">
        404
      </p>
      <h1 className="mt-1 text-xl font-bold text-foreground">Page Not Found</h1>
      <p className="lang-ml mt-1 text-sm font-medium text-primary">
        പേജ് കണ്ടെത്താനായില്ല
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        This ledger page does not exist or may have been moved.
      </p>

      <div className="mt-5">
        <Button asChild className="min-h-11">
          <Link href="/dashboard">
            <Home className="size-4" aria-hidden="true" />
            <span>Go to Dashboard / ഡാഷ്‌ബോർഡ്</span>
          </Link>
        </Button>
      </div>
    </div>
  );
}
