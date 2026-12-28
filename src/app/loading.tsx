import { Loader2 } from "lucide-react";
import { MahalluBrandMark } from "@/components/layout/MahalluBrandMark";

export default function RootLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4 text-center"
    >
      <MahalluBrandMark className="motion-pulse-subtle size-11" />
      <p className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Loader2
          className="size-4 animate-spin text-primary"
          aria-hidden="true"
        />
        <span>Loading…</span>
      </p>
    </div>
  );
}
