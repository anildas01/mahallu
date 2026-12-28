export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Mahallu Fund workspace"
      className="mx-auto flex min-h-[60dvh] w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6"
    >
      <div className="h-9 w-56 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="h-28 animate-pulse rounded-xl border border-border bg-card" />
        <div className="h-28 animate-pulse rounded-xl border border-border bg-card" />
        <div className="h-28 animate-pulse rounded-xl border border-border bg-card" />
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
      <span className="sr-only">Loading content, please wait…</span>
    </div>
  );
}
