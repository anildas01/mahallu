export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading dashboard content"
      className="space-y-6"
    >
      <div className="flex flex-col gap-2">
        <div className="motion-pulse-subtle h-7 w-60 max-w-full rounded-md bg-muted" />
        <div className="motion-pulse-subtle h-4 w-44 max-w-full rounded-md bg-muted/80" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((slot) => (
          <div
            key={slot}
            className="motion-pulse-subtle h-28 rounded-xl border border-border bg-card p-4"
          >
            <div className="h-3.5 w-24 rounded bg-muted" />
            <div className="mt-4 h-7 w-32 rounded bg-muted" />
            <div className="mt-3 h-3 w-20 rounded bg-muted/70" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="motion-pulse-subtle h-64 rounded-xl border border-border bg-card" />
        <div className="motion-pulse-subtle h-64 rounded-xl border border-border bg-card" />
      </div>

      <span className="sr-only">Loading… ലോഡ് ചെയ്യുന്നു…</span>
    </div>
  );
}
