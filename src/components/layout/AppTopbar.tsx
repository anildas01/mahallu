"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { CommandSearchDialog } from "@/components/layout/CommandSearchDialog";
import { InstallAppButton } from "@/components/layout/InstallAppButton";
import { MahalluBrandMark } from "@/components/layout/MahalluBrandMark";
import { ThemeLangControls } from "@/components/layout/ThemeLangControls";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import { t, type TranslationKey } from "@/lib/i18n";
import { canRolePerform, type Role } from "@/lib/rbac";

interface AppTopbarProps {
  actor: {
    name: string;
    role: Role;
    collectorCode: string | null;
  };
}

function resolvePageTitleKey(pathname: string): TranslationKey {
  if (pathname === "/dashboard") return "nav.dashboard";
  if (pathname.startsWith("/collections")) return "nav.collections";
  if (pathname.startsWith("/members")) return "nav.members";
  if (pathname.startsWith("/expenses")) return "nav.expenses";
  if (pathname.startsWith("/reports")) return "nav.reports";
  if (pathname.startsWith("/audit")) return "nav.audit";
  if (pathname.startsWith("/settings/organization")) return "nav.orgSettings";
  if (pathname.startsWith("/settings/security")) return "nav.security";
  if (pathname.startsWith("/users")) return "nav.users";
  if (pathname.startsWith("/privacy")) return "nav.privacy";
  return "nav.dashboard";
}

export function AppTopbar({ actor }: AppTopbarProps) {
  const pathname = usePathname();
  const { locale } = usePreferences();
  const titleKey = resolvePageTitleKey(pathname);
  const canRecordCollection = canRolePerform(actor.role, "receipts.create");

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center border-b border-border bg-card/95 backdrop-blur-xs print:hidden">
      <div className="mx-auto flex w-full max-w-[1360px] items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
        {/* Left: Mobile Brand Mark + Dynamic Page Title */}
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href="/dashboard"
            aria-label={t(locale, "brand.name")}
            className="flex shrink-0 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:hidden"
          >
            <MahalluBrandMark className="size-8" />
          </Link>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold tracking-tight text-foreground sm:text-[17px]">
              {t(locale, titleKey)}
            </p>
          </div>
        </div>

        {/* Right: Quick Search + EN/ML + Theme + Record Collection CTA */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <CommandSearchDialog />
          <ThemeLangControls />

          {canRecordCollection && (
            <Button
              size="sm"
              className="hidden h-10 px-3.5 text-xs font-semibold sm:inline-flex"
              asChild
            >
              <Link href="/collections?action=collect">
                <Plus className="size-4" aria-hidden="true" />
                <span>{t(locale, "topbar.recordCollection")}</span>
              </Link>
            </Button>
          )}

          {/* Compact mobile install & sign-out controls */}
          <div className="flex items-center gap-1 md:hidden">
            <InstallAppButton variant="compact" />
            <SignOutButton compact />
          </div>
        </div>
      </div>
    </header>
  );
}
