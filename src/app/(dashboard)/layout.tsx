import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Building2,
  ClipboardList,
  FileBarChart2,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  Receipt,
  Scale,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Badge } from "@/components/ui/badge";
import { ALL_ROLES, ROLE_LABELS, type Role } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

interface NavItem {
  href: string;
  label: string;
  roles: readonly Role[];
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    roles: ALL_ROLES,
    icon: LayoutDashboard,
  },
  {
    href: "/collections",
    label: "Collections",
    roles: ALL_ROLES,
    icon: HandCoins,
  },
  {
    href: "/members",
    label: "Members",
    roles: ALL_ROLES,
    icon: Users,
  },
  {
    href: "/expenses",
    label: "Expenses",
    roles: ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "AUDITOR"],
    icon: Receipt,
  },
  {
    href: "/reports",
    label: "Reports",
    roles: ALL_ROLES,
    icon: FileBarChart2,
  },
  {
    href: "/audit",
    label: "Audit Log",
    roles: ["PRESIDENT_ADMIN", "TREASURER", "AUDITOR"],
    icon: ClipboardList,
  },
  {
    href: "/settings/organization",
    label: "Org Settings",
    roles: ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],
    icon: Building2,
  },
  {
    href: "/users",
    label: "Users",
    roles: ["PRESIDENT_ADMIN"],
    icon: UserCog,
  },
  {
    href: "/settings/security",
    label: "Security",
    roles: ALL_ROLES,
    icon: KeyRound,
  },
  {
    href: "/privacy",
    label: "Privacy Notice",
    roles: ALL_ROLES,
    icon: Scale,
  },
];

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
  const visibleNavItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(actor.role),
  );

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-xs print:hidden">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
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

          <nav
            aria-label="Committee navigation"
            className="flex flex-wrap items-center gap-1 border-t border-border/70 pt-2"
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:text-sm"
                >
                  <Icon
                    className="size-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
