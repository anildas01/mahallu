"use client";

import { Moon, Sun } from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface ThemeLangControlsProps {
  className?: string;
}

export function ThemeLangControls({ className }: ThemeLangControlsProps) {
  const { locale, setLocale, theme, toggleTheme, mounted } = usePreferences();
  const isDark = mounted && theme === "dark";

  return (
    <div className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      {/* Accessible EN | മല Segmented Toggle */}
      <div
        role="group"
        aria-label={t(locale, "controls.language")}
        className="inline-flex min-h-10 items-center rounded-lg border border-border bg-muted/70 p-0.5"
      >
        <button
          type="button"
          onClick={() => setLocale("en")}
          aria-pressed={locale === "en"}
          aria-label={t(locale, "controls.switchToEn")}
          className={cn(
            "inline-flex min-h-9 min-w-10 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.97]",
            locale === "en"
              ? "bg-primary text-primary-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          EN
        </button>
        <button
          type="button"
          onClick={() => setLocale("ml")}
          aria-pressed={locale === "ml"}
          aria-label={t(locale, "controls.switchToMl")}
          className={cn(
            "lang-ml inline-flex min-h-9 min-w-10 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.97]",
            locale === "ml"
              ? "bg-primary text-primary-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          മല
        </button>
      </div>

      {/* Light / Dark Theme Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-pressed={isDark}
        aria-label={
          isDark
            ? t(locale, "controls.lightMode")
            : t(locale, "controls.darkMode")
        }
        title={
          isDark
            ? t(locale, "controls.lightMode")
            : t(locale, "controls.darkMode")
        }
        className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-2xs transition-[background-color,color,transform] duration-150 hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.97]"
      >
        {isDark ? (
          <Sun className="size-4 text-accent" aria-hidden="true" />
        ) : (
          <Moon className="size-4 text-primary" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
