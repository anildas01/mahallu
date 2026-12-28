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
    descEn:
      "Sequential numbered receipts with instant print and WhatsApp sharing for every household.",
    descMl:
      "ഓരോ കുടുംബത്തിനും ക്രമനമ്പറുള്ള രസീതുകളും പ്രിന്റ്, വാട്സ്ആപ്പ് സൗകര്യവും.",
  },
  {
    icon: BookOpenCheck,
    titleEn: "Monthly Vari Tracking",
    titleMl: "മാസവരി കണക്കുപരിപാലനം",
    descEn:
      "Clear household register tracking monthly dues, partial payments, and advance balances.",
    descMl:
      "മാസവരി കുടിശ്ശികയും ഭാഗിക അടവുകളും മുൻകൂർ തുകയും കൃത്യമായി രേഖപ്പെടുത്താം.",
  },
  {
    icon: FileSpreadsheet,
    titleEn: "Bilingual Reports",
    titleMl: "ദ്വിഭാഷാ റിപ്പോർട്ടുകൾ",
    descEn:
      "Cashbook, fund-wise summaries, and committee statements ready in English and Malayalam.",
    descMl:
      "ക്യാഷ്ബുക്കും ഫണ്ട് വിവരണങ്ങളും ഇംഗ്ലീഷിലും മലയാളത്തിലും തയ്യാറാക്കാം.",
  },
] as const;

export function LoginPageShell({ nextPath }: LoginPageShellProps) {
  const { locale } = usePreferences();

  return (
    <main className="grid min-h-dvh w-full bg-background lg:grid-cols-12">
      {/* Left Brand Panel (Desktop) — Deep Kerala Emerald Gradient + Subtle Geometric Lattice */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#065F46] to-[#044736] px-10 py-12 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:px-14">
        {/* Subtle Geometric Islamic / Architectural SVG Lattice Watermark */}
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
              <path
                d="M0 0L72 72M72 0L0 72"
                stroke="currentColor"
                strokeWidth="0.4"
                strokeDasharray="3 5"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#mahallu-lattice)" />
        </svg>

        {/* Soft Ambient Top Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-emerald-400/15 blur-3xl"
        />

        {/* Brand Header */}
        <div className="relative z-10 flex items-center gap-3.5">
          <MahalluBrandMark inverted className="size-11 rounded-xl" />
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-tight text-white">
              Mahallu Fund
            </p>
            <p className="lang-ml text-xs font-medium text-emerald-100/90">
              മഹല്ല് ഫണ്ട് — കമ്മിറ്റി അക്കൗണ്ട്സ്
            </p>
          </div>
        </div>

        {/* Hero Value Proposition & 3 Benefits */}
        <div className="relative z-10 my-auto space-y-8 py-10">
          <div className="space-y-3">
            <h2 className="text-3xl leading-tight font-bold tracking-tight text-white xl:text-[34px]">
              {locale === "ml"
                ? "മഹല്ല് കമ്മിറ്റിക്ക് വിശ്വസനീയമായ ഡിജിറ്റൽ കണക്കുപുസ്തകം."
                : "Clear, trustworthy treasury records for your community."}
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-emerald-100/85">
              {locale === "ml"
                ? "പ്രതിമാസ വരി പിരിവ്, രസീത് വിതരണം, ക്യാഷ്ബുക്ക് റിപ്പോർട്ടുകൾ എന്നിവ ഒരുമിച്ച് എളുപ്പത്തിൽ കൈകാര്യം ചെയ്യാം."
                : "Manage household monthly vari, special funds, expenses, and committee reports in one calm, reliable workspace."}
            </p>
          </div>

          <ul className="space-y-4">
            {BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.titleEn} className="flex items-start gap-3.5">
                  <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-emerald-100">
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

        {/* Bottom Legal / Privacy Link */}
        <div className="relative z-10 flex items-center justify-between border-t border-white/15 pt-5 text-xs text-emerald-100/80">
          <span>Mahallu Committee Treasury</span>
          <Link
            href="/privacy"
            className="font-medium text-white underline-offset-4 transition-opacity hover:underline"
          >
            {locale === "ml" ? "സ്വകാര്യതാ അറിയിപ്പ്" : "Privacy Notice"}
          </Link>
        </div>
      </section>

      {/* Right Sign-In Panel — Pure White Canvas */}
      <section className="flex min-h-dvh flex-col justify-between bg-card px-5 py-6 sm:px-10 lg:col-span-7 lg:px-16">
        {/* Top Corner Switcher */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:invisible">
            <MahalluBrandMark className="size-9" />
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-tight text-foreground">
                Mahallu Fund
              </p>
              <p className="lang-ml text-[11px] font-medium text-primary">
                മഹല്ല് ഫണ്ട്
              </p>
            </div>
          </div>

          <ThemeLangControls />
        </div>

        {/* Centered Sign-In Form */}
        <div className="motion-fade-up mx-auto my-auto w-full max-w-[400px] py-10">
          <div className="mb-7 space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
              {locale === "ml" ? "കമ്മിറ്റി ലോഗിൻ" : "Welcome back"}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {locale === "ml"
                ? "മഹല്ല് അക്കൗണ്ട്സിലേക്ക് പ്രവേശിക്കാൻ നിങ്ങളുടെ യൂസർനെയിമും പാസ്‌വേഡും നൽകുക."
                : "Sign in with your committee username or email to access the Mahallu treasury."}
            </p>
          </div>

          <LoginForm nextPath={nextPath} />

          <div className="mt-7 border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
            <p>
              {locale === "ml"
                ? "ലോഗിൻ വിവരങ്ങൾക്കോ പാസ്‌വേഡ് മാറ്റാനോ മഹല്ല് പ്രസിഡന്റിനെയോ സെക്രട്ടറിയെയോ ബന്ധപ്പെടുക."
                : "Need committee access or a password reset? Please contact your Mahallu President or Secretary."}
            </p>
          </div>
        </div>

        {/* Mobile Privacy Link Footer */}
        <div className="flex items-center justify-between text-xs text-muted-foreground lg:justify-end">
          <Link
            href="/privacy"
            className="font-medium text-primary underline-offset-4 hover:underline lg:hidden"
          >
            {locale === "ml" ? "സ്വകാര്യതാ അറിയിപ്പ്" : "Privacy Notice"}
          </Link>
          <span>© {new Date().getFullYear()} Mahallu Fund</span>
        </div>
      </section>
    </main>
  );
}
