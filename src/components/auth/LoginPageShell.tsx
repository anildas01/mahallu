"use client";

import Link from "next/link";
import { BookOpenCheck, FileSpreadsheet, ReceiptText } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { MahalluBrandMark } from "@/components/layout/MahalluBrandMark";
import { ThemeLangControls } from "@/components/layout/ThemeLangControls";
import { usePreferences } from "@/components/providers/PreferencesProvider";

interface LoginPageShellProps {
  nextPath: string;
}

const BENEFITS = [
  {
    icon: ReceiptText,
    titleEn: "Transparent Receipts",
    titleMl: "സുതാര്യമായ രസീതുകൾ",
    descEn: "Numbered receipts with instant print and WhatsApp sharing.",
    descMl: "ക്രമനമ്പറുള്ള രസീതുകളും പ്രിന്റ്, വാട്സ്ആപ്പ് സൗകര്യവും.",
  },
  {
    icon: BookOpenCheck,
    titleEn: "Monthly Vari Tracking",
    titleMl: "മാസവരി കണക്കുപരിപാലനം",
    descEn: "Household register with clear dues, partial, and advance balances.",
    descMl: "മാസവരി കുടിശ്ശികയും ഭാഗിക, മുൻകൂർ തുകയും കൃത്യമായി രേഖപ്പെടുത്താം.",
  },
  {
    icon: FileSpreadsheet,
    titleEn: "Bilingual Reports",
    titleMl: "ദ്വിഭാഷാ റിപ്പോർട്ടുകൾ",
    descEn: "Cashbook and dues statements ready in English or Malayalam.",
    descMl: "ക്യാഷ്ബുക്കും കുടിശ്ശിക റിപ്പോർട്ടുകളും എപ്പോൾ വേണമെങ്കിലും തയ്യാറാക്കാം.",
  },
] as const;

export function LoginPageShell({ nextPath }: LoginPageShellProps) {
  const { locale } = usePreferences();

  return (
    <main className="grid min-h-dvh w-full bg-background lg:grid-cols-12">
      {/* Left Brand Panel (Desktop) */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#065F46] to-[#044736] px-10 py-12 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:px-14">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="mahallu-lattice"
              width="72"
              height="72"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M36 4L44 28L68 36L44 44L36 68L28 44L4 36L28 28Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <circle
                cx="36"
                cy="36"
                r="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.75"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#mahallu-lattice)" />
        </svg>

        <div className="relative z-10 flex items-center gap-3">
          <MahalluBrandMark inverted className="size-10 rounded-xl" />
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-tight text-white">
              {locale === "ml" ? "മഹല്ല് ഫണ്ട്" : "Mahallu Fund"}
            </p>
            <p className="text-xs text-emerald-100/85">
              {locale === "ml" ? "കമ്മിറ്റി അക്കൗണ്ട്സ്" : "Committee Accounts"}
            </p>
          </div>
        </div>

        <div className="relative z-10 my-auto space-y-8 py-10">
          <div className="space-y-2.5">
            <h2 className="text-3xl leading-tight font-bold tracking-tight text-white">
              {locale === "ml"
                ? "മഹല്ല് കമ്മിറ്റിക്ക് ലളിതവും സുതാര്യവുമായ കണക്കുപുസ്തകം."
                : "Simple, transparent treasury accounts for your community."}
            </h2>
          </div>

          <ul className="space-y-4">
            {BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.titleEn} className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-emerald-100">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-white">
                      {locale === "ml" ? item.titleMl : item.titleEn}
                    </p>
                    <p className="text-xs leading-relaxed text-emerald-100/80">
                      {locale === "ml" ? item.descMl : item.descEn}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/15 pt-5 text-xs text-emerald-100/80">
          <span>{locale === "ml" ? "മഹല്ല് ട്രഷറി" : "Mahallu Treasury"}</span>
          <Link
            href="/privacy"
            className="font-medium text-white underline-offset-4 hover:underline"
          >
            {locale === "ml" ? "സ്വകാര്യതാ അറിയിപ്പ്" : "Privacy"}
          </Link>
        </div>
      </section>

      {/* Right Sign-In Panel — Minimal Pure White Canvas */}
      <section className="flex min-h-dvh flex-col justify-between bg-card px-5 py-6 sm:px-10 lg:col-span-7 lg:px-16">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:invisible">
            <MahalluBrandMark className="size-8" />
            <p className="text-sm font-bold tracking-tight text-foreground">
              {locale === "ml" ? "മഹല്ല് ഫണ്ട്" : "Mahallu Fund"}
            </p>
          </div>

          <ThemeLangControls />
        </div>

        <div className="motion-fade-up mx-auto my-auto w-full max-w-[380px] py-10">
          <div className="mb-7 space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {locale === "ml" ? "ലോഗിൻ" : "Sign in"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {locale === "ml"
                ? "നിങ്ങളുടെ യൂസർനെയിമും പാസ്‌വേഡും നൽകുക."
                : "Enter your username or email to continue."}
            </p>
          </div>

          <LoginForm nextPath={nextPath} />
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground lg:justify-end">
          <Link
            href="/privacy"
            className="font-medium text-primary underline-offset-4 hover:underline lg:hidden"
          >
            {locale === "ml" ? "സ്വകാര്യതാ അറിയിപ്പ്" : "Privacy"}
          </Link>
          <span>© {new Date().getFullYear()} Mahallu Fund</span>
        </div>
      </section>
    </main>
  );
}
