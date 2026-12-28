import Link from "next/link";
import { redirect } from "next/navigation";
import {
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Users,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authResult = await requireSession();
  if (!authResult.ok) {
    redirect("/login");
  }

  const { actor } = authResult;
  const roleLabel = ROLE_LABELS[actor.role];

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-xs">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/dashboard"
              className="flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-2xs">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-sm font-bold tracking-tight text-foreground sm:text-base">
                  Mahallu Fund
                </span>
                <span className="lang-ml text-xs font-medium text-primary">
                  മഹല്ല് ഫണ്ട്
                </span>
              </span>
            </Link>

            <nav
              aria-label="Committee navigation"
              className="flex flex-wrap items-center gap-1"
            >
              <Link
                href="/dashboard"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <LayoutDashboard className="size-4 text-primary" aria-hidden="true" />
                <span>Overview</span>
              </Link>

              {actor.role === "PRESIDENT_ADMIN" && (
                <Link
                  href="/users"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Users className="size-4 text-primary" aria-hidden="true" />
                  <span>Users &amp; Roles</span>
                </Link>
              )}

              <Link
                href="/settings/security"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <KeyRound className="size-4 text-primary" aria-hidden="true" />
                <span>Security</span>
              </Link>
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-col items-end leading-tight">
              <span className="text-sm font-semibold text-foreground">
                {actor.name}
              </span>
              <div className="flex items-center gap-1.5">
                <Badge variant="secondary">{roleLabel.en}</Badge>
                {actor.collectorCode && (
                  <Badge variant="outline" className="tabular-nums">
                    {actor.collectorCode}
                  </Badge>
                )}
              </div>
            </div>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
