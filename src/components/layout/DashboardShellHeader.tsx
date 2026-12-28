"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { CommandSearchDialog } from "@/components/layout/CommandSearchDialog";
import { ThemeLangControls } from "@/components/layout/ThemeLangControls";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { t, type TranslationKey } from "@/lib/i18n";
import { ALL_ROLES, ROLE_LABELS, type Role } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  labelKey: TranslationKey;
  roles: readonly Role[];
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/dashboard",
    labelKey: "nav.dashboard",
    roles: ALL_ROLES,
    icon: LayoutDashboard,
  },
  {
    href: "/collections",
    labelKey: "nav.collections",
    roles: ALL_ROLES,
    icon: HandCoins,
  },
  {
    href: "/members",
    labelKey: "nav.members",
    roles: ALL_ROLES,
    icon: Users,
  },
  {
    href: "/expenses",
    labelKey: "nav.expenses",
    roles: ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "AUDITOR"],
    icon: Receipt,
  },
  {
    href: "/reports",
    labelKey: "nav.reports",
    roles: ALL_ROLES,
    icon: FileBarChart2,
  },
  {
    href: "/audit",
    labelKey: "nav.audit",
    roles: ["PRESIDENT_ADMIN", "TREASURER", "AUDITOR"],
    icon: ClipboardList,
  },
  {
    href: "/settings/organization",
    labelKey: "nav.orgSettings",
    roles: ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],
    icon: Building2,
  },
  {
    href: "/users",
    labelKey: "nav.users",
    roles: ["PRESIDENT_ADMIN"],
    icon: UserCog,
  },
  {
    href: "/settings/security",
    labelKey: "nav.security",
    roles: ALL_ROLES,
    icon: KeyRound,
  },
  {
    href: "/privacy",
    labelKey: "nav.privacy",
    roles: ALL_ROLES,
    icon: Scale,
  },
];

interface DashboardShellHeaderProps {
  actor: {
    name: string;
    role: Role;
    collectorCode: string | null;
  };
}

export function DashboardShellHeader({ actor }: DashboardShellHeaderProps) {
  const pathname = usePathname();
  const { locale } = usePreferences();

  const roleLabel = ROLE_LABELS[actor.role];
  const visibleNavItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(actor.role),
  );

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-xs print:hidden">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-3 py-2.5 sm:px-6 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <Link
            href="/dashboard"
            className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-2xs">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-bold tracking-tight text-foreground sm:text-base">
                {locale === "ml" ? "മഹല്ല് ഫണ്ട്" : "Mahallu Fund"}
              </span>
              <span className="lang-ml truncate text-[11px] font-medium text-primary">
                {locale === "ml" ? "Mahallu Fund" : "മഹല്ല് ഫണ്ട്"}
              </span>
            </span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <CommandSearchDialog />
            <ThemeLangControls />

            <div className="hidden flex-col items-end leading-tight lg:flex">
              <span className="text-sm font-semibold text-foreground">
                {actor.name}
              </span>
              <div className="flex items-center gap-1.5">
                <Badge variant="secondary">
                  {locale === "ml" ? roleLabel.ml : roleLabel.en}
                </Badge>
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

        {/* Desktop horizontal nav (hidden on small mobile where MobileBottomNav handles thumb-zone nav) */}
        <nav
          aria-label={t(locale, "nav.committeeNav")}
          className="hidden flex-wrap items-center gap-1 border-t border-border/70 pt-2 md:flex"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" &&
                pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:text-sm",
                  active
                    ? "bg-secondary font-semibold text-primary"
                    : "text-foreground hover:bg-secondary hover:text-secondary-foreground",
                )}
              >
                <Icon
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>{t(locale, item.labelKey)}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
