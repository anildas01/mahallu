"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  Building2,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  MoreHorizontal,
  Receipt,
  Scale,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { InstallAppButton } from "@/components/layout/InstallAppButton";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { t, type TranslationKey } from "@/lib/i18n";
import { ALL_ROLES, type Role } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface MoreNavItem {
  href: string;
  labelKey: TranslationKey;
  roles: readonly Role[];
  icon: typeof Receipt;
}

const MORE_NAV_ITEMS: readonly MoreNavItem[] = [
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
];

interface MobileBottomNavProps {
  role: Role;
}

export function MobileBottomNav({ role }: MobileBottomNavProps) {
  const pathname = usePathname();
  const { locale } = usePreferences();
  const [moreOpen, setMoreOpen] = useState(false);

  const allowedMoreItems = MORE_NAV_ITEMS.filter((item) =>
    item.roles.includes(role),
  );

  const isHomeActive = pathname === "/dashboard";
  const isCollectActive = pathname.startsWith("/collections");
  const isMembersActive = pathname.startsWith("/members");
  const isMoreActive = allowedMoreItems.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );

  return (
    <>
      <nav
        aria-label={t(locale, "nav.committeeNav")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs md:hidden print:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 gap-0.5 px-1 py-1">
          <Link
            href="/dashboard"
            aria-current={isHomeActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isHomeActive
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <LayoutDashboard className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t(locale, "nav.home")}</span>
          </Link>

          <Link
            href="/collections"
            aria-current={isCollectActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isCollectActive
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <HandCoins className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t(locale, "nav.collect")}</span>
          </Link>

          <Link
            href="/members"
            aria-current={isMembersActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isMembersActive
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Users className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t(locale, "nav.members")}</span>
          </Link>

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={cn(
              "flex min-h-11 min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isMoreActive || moreOpen
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MoreHorizontal className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t(locale, "common.more")}</span>
          </button>
        </div>
      </nav>

      {/* Accessible More Drawer / Bottom Sheet */}
      <DialogPrimitive.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] md:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="motion-sheet fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-card px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] text-card-foreground shadow-2xl outline-none md:hidden"
          >
            <div
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border"
              aria-hidden="true"
            />
            <div className="mb-3 flex items-center justify-between gap-2">
              <DialogPrimitive.Title className="text-base font-bold text-foreground">
                {t(locale, "nav.moreMenu")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label={t(locale, "common.close")}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-5" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {allowedMoreItems.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      active
                        ? "border-primary/40 bg-secondary text-primary"
                        : "border-border bg-background text-foreground hover:bg-secondary",
                    )}
                  >
                    <Icon
                      className="size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="truncate">{t(locale, item.labelKey)}</span>
                  </Link>
                );
              })}
            </div>
            <div className="mt-3 border-t border-border pt-3">
              <InstallAppButton variant="mobile-menu" />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
