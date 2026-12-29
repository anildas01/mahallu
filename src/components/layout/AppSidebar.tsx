"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  Receipt,
  Scale,
  UserCog,
  Users,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { InstallAppButton } from "@/components/layout/InstallAppButton";
import { MahalluBrandMark } from "@/components/layout/MahalluBrandMark";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { t, type TranslationKey } from "@/lib/i18n";
import { ALL_ROLES, ROLE_LABELS, type Role } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface SidebarNavItem {
  href: string;
  labelKey: TranslationKey;
  roles: readonly Role[];
  icon: typeof LayoutDashboard;
}

interface SidebarNavGroup {
  id: string;
  labelKey: TranslationKey;
  items: readonly SidebarNavItem[];
}

const SIDEBAR_GROUPS: readonly SidebarNavGroup[] = [
  {
    id: "overview",
    labelKey: "nav.group.overview",
    items: [
      {
        href: "/dashboard",
        labelKey: "nav.dashboard",
        roles: ALL_ROLES,
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: "operations",
    labelKey: "nav.group.operations",
    items: [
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
    ],
  },
  {
    id: "finance",
    labelKey: "nav.group.finance",
    items: [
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
    ],
  },
  {
    id: "admin",
    labelKey: "nav.group.admin",
    items: [
      {
        href: "/settings/organization",
        labelKey: "nav.orgSettings",
        roles: ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],
        icon: Building2,
      },
      {
        href: "/settings/import",
        labelKey: "nav.importExcel",
        roles: ["PRESIDENT_ADMIN", "TREASURER"],
        icon: FileSpreadsheet,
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
    ],
  },
];

function getInitials(name: string): string {
  const cleaned = name.replace(/\(.*?\)/g, "").trim();
  const parts = cleaned
    .split(/\s+/)
    .filter((token) => token.length > 0 && !/^\d+$/.test(token));
  if (parts.length === 0) return "MF";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export interface SidebarActor {
  name: string;
  role: Role;
  collectorCode: string | null;
}

interface AppSidebarProps {
  actor: SidebarActor;
}

export function AppSidebar({ actor }: AppSidebarProps) {
  const pathname = usePathname();
  const { locale } = usePreferences();
  const roleLabel = ROLE_LABELS[actor.role];

  const visibleGroups = SIDEBAR_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.roles.includes(actor.role)),
  })).filter((group) => group.items.length > 0);

  return (
    <aside
      aria-label={t(locale, "nav.committeeNav")}
      className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-border bg-card md:flex print:hidden"
    >
      {/* Top 64px Brand Header */}
      <div className="flex h-16 shrink-0 items-center border-b border-border px-4">
        <Link
          href="/dashboard"
          className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <MahalluBrandMark className="size-9" />
          <span className="truncate text-[15px] font-bold tracking-tight text-foreground">
            {locale === "ml" ? "മഹല്ല് ഫണ്ട്" : "Mahallu Fund"}
          </span>
        </Link>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {visibleGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground/85 uppercase">
              {t(locale, group.labelKey)}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  (item.href !== "/dashboard" &&
                    pathname.startsWith(`${item.href}/`));
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        active
                          ? "bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "font-medium text-muted-foreground hover:bg-muted/80 hover:text-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          active
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-muted-foreground/85",
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{t(locale, item.labelKey)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom PWA Install + Signed-in User Card */}
      <div className="shrink-0 space-y-2 border-t border-border p-3">
        <InstallAppButton variant="sidebar" />
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/40 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-emerald-200/80 bg-emerald-50 text-xs font-bold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/70 dark:text-emerald-300"
            >
              {getInitials(actor.name)}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-xs font-semibold text-foreground">
                {actor.name}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {locale === "ml" ? roleLabel.ml : roleLabel.en}
                {actor.collectorCode ? ` · ${actor.collectorCode}` : ""}
              </p>
            </div>
          </div>

          <SignOutButton compact />
        </div>
      </div>
    </aside>
  );
}
