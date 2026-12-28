"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  Database,
  FileCheck2,
  Scale,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { ThemeLangControls } from "@/components/layout/ThemeLangControls";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDateIst } from "@/lib/dates";
import { t } from "@/lib/i18n";
import type { PublicPrivacyNoticeDto } from "@/lib/member-validation";

interface PrivacyNoticeClientProps {
  org: PublicPrivacyNoticeDto;
}

export function PrivacyNoticeClient({ org }: PrivacyNoticeClientProps) {
  const { locale } = usePreferences();

  return (
    <main className="motion-fade-up mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      {/* Top Navigation, Instant EN | മല + Theme Toggle & Jump Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" asChild>
          <Link href="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>{t(locale, "common.home")}</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <nav
            aria-label="Privacy notice language sections"
            className="hidden flex-wrap items-center gap-1.5 sm:flex"
          >
            <a
              href="#notice-en"
              className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              English
            </a>
            <a
              href="#notice-ml"
              className="lang-ml rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              മലയാളം
            </a>
          </nav>
          <ThemeLangControls />
        </div>
      </div>

      {/* Live Mahallu Data Fiduciary & Grievance Officer Banner */}
      <Card className="border-primary/30 bg-card">
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">{t(locale, "privacy.compliant")}</Badge>
            <Badge variant="secondary" className="tabular-nums">
              Policy v{org.privacyPolicyVersion}
            </Badge>
            {org.updatedAt && (
              <Badge variant="outline" className="tabular-nums">
                Updated {formatDateIst(org.updatedAt, locale)}
              </Badge>
            )}
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t(locale, "privacy.title")}
            </h1>
            <p className="lang-ml text-base font-semibold text-primary sm:text-lg">
              {locale === "ml"
                ? "Digital Personal Data Protection Privacy Notice"
                : "ഡിജിറ്റൽ വ്യക്തിഗത വിവര സംരക്ഷണ നിയമം (DPDP Act 2023) — സ്വകാര്യതാ അറിയിപ്പ്"}
            </p>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Building2 className="size-3.5 text-primary" aria-hidden="true" />
              {t(locale, "privacy.dataFiduciary")}
            </span>
            <p className="font-semibold text-foreground">{org.mahalluNameEn}</p>
            <p className="lang-ml text-sm font-medium text-primary">
              {org.mahalluNameMl}
            </p>
            <p className="text-xs text-muted-foreground">{org.addressEn}</p>
            <p className="lang-ml text-xs text-muted-foreground">
              {org.addressMl}
            </p>
            {org.registrationNo && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Registration No: {org.registrationNo}
              </p>
            )}
          </div>

          <div className="space-y-1.5 rounded-lg border border-primary/25 bg-secondary/40 p-3.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-secondary-foreground uppercase">
              <UserCheck className="size-3.5 text-primary" aria-hidden="true" />
              {t(locale, "privacy.grievanceOfficer")}
            </span>
            <p className="font-semibold text-foreground">
              {org.grievanceOfficerName}
            </p>
            <p className="text-sm font-medium text-primary">
              {org.grievanceOfficerContact}
            </p>
            <p className="text-xs text-muted-foreground">
              {locale === "ml"
                ? "DPDP നിയമം 2023 വകുപ്പുകൾ 6, 11–14 പ്രകാരം വിവര പരിശോധന, തിരുത്തൽ, സമ്മതം പിൻവലിക്കൽ, പരാതി പരിഹാരം എന്നിവയ്ക്കായി ബന്ധപ്പെടുക."
                : "Contact for access, correction, consent withdrawal, nomination, or erasure requests under Sections 6 & 11–14 of the DPDP Act, 2023."}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* ENGLISH FIRST WHEN EN, MALAYALAM FIRST WHEN ML — BOTH ALWAYS ACCESSIBLE */}
      <div className="flex flex-col gap-6">
        <section
          id="notice-en"
          aria-labelledby="heading-en"
          className={
            locale === "ml"
              ? "order-2 space-y-4 scroll-mt-6"
              : "order-1 space-y-4 scroll-mt-6"
          }
        >
          <h2
            id="heading-en"
            className="text-xl font-bold tracking-tight text-foreground"
          >
            English Privacy Notice (Sections 5, 6 &amp; 11–14)
          </h2>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="motion-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="size-4 text-primary" aria-hidden="true" />
                  1. Itemized Personal Data Collected
                </CardTitle>
                <CardDescription>
                  Strict data minimization — only essential household vari
                  records are collected.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong className="text-foreground">
                      Household Details:
                    </strong>{" "}
                    Ward number, house number, house name (English/Malayalam),
                    and locality address.
                  </li>
                  <li>
                    <strong className="text-foreground">
                      Adult Member Identity:
                    </strong>{" "}
                    Full name (English/Malayalam), optional member code, and
                    18+/Head-of-Household attestation (no minor/children data is
                    collected per Section 9).
                  </li>
                  <li>
                    <strong className="text-foreground">Contact Number:</strong>{" "}
                    Indian mobile number (+91 E.164), masked in bulk committee
                    directory views.
                  </li>
                  <li>
                    <strong className="text-foreground">
                      Contribution &amp; Consent Records:
                    </strong>{" "}
                    Effective-dated monthly vari rate, official receipt &amp;
                    donation allocations, and timestamped consent history.
                  </li>
                </ul>
                <p className="pt-1 text-xs font-medium text-foreground">
                  We do NOT collect Aadhaar numbers, biometric data, bank PINs,
                  or minors&apos; personal information.
                </p>
              </CardContent>
            </Card>

            <Card className="motion-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileCheck2
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  2. Specified Purposes of Processing (Sec 5 &amp; 6)
                </CardTitle>
                <CardDescription>
                  Personal data is processed strictly for the purposes to which
                  you consent.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm text-muted-foreground">
                <div>
                  <p className="font-semibold text-foreground">
                    Core Vari &amp; Fund Ledger (Mandatory)
                  </p>
                  <p>
                    Maintaining the Mahallu household register, calculating
                    monthly vari dues, issuing numbered official receipts, and
                    preparing audited committee financial statements.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    WhatsApp Digital Receipts (Optional Opt-In)
                  </p>
                  <p>
                    Sending official payment receipt summaries to your
                    registered WhatsApp number when you opt in.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    Monthly Vari Reminders (Optional Opt-In)
                  </p>
                  <p>
                    Sending polite reminders regarding pending monthly vari dues
                    only when explicitly opted in.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="motion-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                3. Your Rights as a Data Principal &amp; Consent Withdrawal (Sec
                6, 11–14)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-foreground">
                    Right to Withdraw Consent (Sec 6):
                  </strong>{" "}
                  You may withdraw optional WhatsApp receipt or reminder consent
                  at any time by contacting the Grievance Officer or Committee
                  Secretary. Withdrawal takes effect promptly and is recorded in
                  our audit ledger.
                </li>
                <li>
                  <strong className="text-foreground">
                    Right to Access Information (Sec 11):
                  </strong>{" "}
                  You may request a summary of your personal data, active
                  consents, and official vari payment history held by the
                  Mahallu.
                </li>
                <li>
                  <strong className="text-foreground">
                    Right to Correction &amp; Erasure (Sec 12):
                  </strong>{" "}
                  You may request correction of inaccurate names/phone numbers
                  or erasure of personal identifiers. Upon approved erasure,
                  your name and mobile number are permanently pseudonymized
                  (replaced with an anonymized member reference) while
                  preserving immutable financial receipt totals required for
                  statutory Waqf/society audits.
                </li>
                <li>
                  <strong className="text-foreground">
                    Right of Grievance Redressal (Sec 13) &amp; Right to
                    Nominate (Sec 14):
                  </strong>{" "}
                  You may submit grievances to the Grievance Officer named above
                  and nominate another individual to exercise your rights in the
                  event of death or incapacity.
                </li>
              </ul>

              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3.5 text-xs">
                <Scale
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-foreground">
                    Complaint to the Data Protection Board of India (DPBI)
                  </p>
                  <p>
                    If your grievance is not satisfactorily resolved by the
                    Mahallu Grievance Officer within a reasonable period, you
                    have the statutory right under the Digital Personal Data
                    Protection Act, 2023 to lodge a complaint with the{" "}
                    <strong className="text-foreground">
                      Data Protection Board of India (DPBI)
                    </strong>
                    .
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        <section
          id="notice-ml"
          aria-labelledby="heading-ml"
          lang="ml"
          className={
            locale === "ml"
              ? "lang-ml order-1 space-y-4 scroll-mt-6"
              : "lang-ml order-2 space-y-4 scroll-mt-6"
          }
        >
          <h2
            id="heading-ml"
            className="text-xl font-bold tracking-tight text-primary"
          >
            മലയാളം സ്വകാര്യതാ അറിയിപ്പ് (DPDP നിയമം 2023 — വകുപ്പുകൾ 5, 6,
            11–14)
          </h2>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="motion-card">
              <CardHeader>
                <CardTitle className="text-base">
                  1. ശേഖരിക്കുന്ന വ്യക്തിഗത വിവരങ്ങൾ
                </CardTitle>
                <CardDescription>
                  മഹല്ല് കണക്കുപരിപാലനത്തിന് അത്യാവശ്യമായ വിവരങ്ങൾ മാത്രമാണ്
                  ശേഖരിക്കുന്നത്.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong className="text-foreground">
                      കുടുംബ വിവരങ്ങൾ:
                    </strong>{" "}
                    വാർഡ് നമ്പർ, വീട്ടുനമ്പർ, വീട്ടുപേര് (ഇംഗ്ലീഷ്/മലയാളം),
                    മേൽവിലാസം.
                  </li>
                  <li>
                    <strong className="text-foreground">
                      മുതിർന്ന അംഗത്തിന്റെ വിവരങ്ങൾ:
                    </strong>{" "}
                    പേര്, അംഗത്വ കോഡ്, 18 വയസ്സിന് മുകളിലുള്ള അംഗം/കുടുംബനാഥൻ
                    ആണെന്ന സാക്ഷ്യപ്പെടുത്തൽ (വകുപ്പ് 9 പ്രകാരം കുട്ടികളുടെ
                    വിവരങ്ങൾ ശേഖരിക്കുന്നില്ല).
                  </li>
                  <li>
                    <strong className="text-foreground">മൊബൈൽ നമ്പർ:</strong>{" "}
                    ഇന്ത്യൻ മൊബൈൽ നമ്പർ (+91). പൊതു പട്ടികകളിൽ നമ്പറിന്റെ
                    മധ്യഭാഗം മറച്ചുവെക്കും.
                  </li>
                  <li>
                    <strong className="text-foreground">
                      വരിയും സമ്മത രേഖകളും:
                    </strong>{" "}
                    മാസവരി നിരക്ക്, രസീത് &amp; സംഭാവന വിവരങ്ങൾ, സമ്മതം
                    നൽകിയതും പിൻവലിച്ചതുമായ തീയതികൾ.
                  </li>
                </ul>
                <p className="pt-1 text-xs font-medium text-foreground">
                  ആധാർ നമ്പർ, ബയോമെട്രിക് വിവരങ്ങൾ, ബാങ്ക് പിൻ എന്നിവ
                  ഒരിക്കലും ശേഖരിക്കുന്നതല്ല.
                </p>
              </CardContent>
            </Card>

            <Card className="motion-card">
              <CardHeader>
                <CardTitle className="text-base">
                  2. വിവരങ്ങൾ ഉപയോഗിക്കുന്ന ഉദ്ദേശ്യങ്ങൾ (വകുപ്പ് 5 &amp; 6)
                </CardTitle>
                <CardDescription>
                  നിങ്ങളുടെ വ്യക്തമായ സമ്മതമുള്ള ഉദ്ദേശ്യങ്ങൾക്ക് മാത്രമേ
                  വിവരങ്ങൾ ഉപയോഗിക്കൂ.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm text-muted-foreground">
                <div>
                  <p className="font-semibold text-foreground">
                    മാസവരി &amp; ഫണ്ട് ലെഡ്ജർ പരിപാലനം (നിർബന്ധം)
                  </p>
                  <p>
                    മഹല്ല് അംഗത്വ രജിസ്റ്റർ സൂക്ഷിക്കുന്നതിനും മാസവരി കുടിശ്ശിക
                    കണക്കാക്കുന്നതിനും ഔദ്യോഗിക രസീതുകളും ഓഡിറ്റ് റിപ്പോർട്ടുകളും
                    തയ്യാറാക്കുന്നതിനും.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    വാട്സ്ആപ്പ് ഡിജിറ്റൽ രസീതുകൾ (ഐച്ഛികം)
                  </p>
                  <p>
                    സമ്മതം നൽകിയ അംഗങ്ങൾക്ക് മാത്രം പണമടച്ച രസീത് വിവരങ്ങൾ
                    വാട്സ്ആപ്പ് വഴി അയക്കുന്നതിന്.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    മാസവരി ഓർമ്മപ്പെടുത്തലുകൾ (ഐച്ഛികം)
                  </p>
                  <p>
                    സമ്മതം നൽകിയ അംഗങ്ങൾക്ക് മാത്രം ബാക്കിയുള്ള മാസവരിയെക്കുറിച്ച്
                    ഓർമ്മപ്പെടുത്തുന്നതിന്.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="motion-card">
            <CardHeader>
              <CardTitle className="text-base">
                3. അംഗങ്ങളുടെ അവകാശങ്ങളും സമ്മതം പിൻവലിക്കലും (വകുപ്പുകൾ 6,
                11–14)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-foreground">
                    സമ്മതം പിൻവലിക്കാനുള്ള അവകാശം (വകുപ്പ് 6):
                  </strong>{" "}
                  വാട്സ്ആപ്പ് രസീത് അല്ലെങ്കിൽ കുടിശ്ശിക ഓർമ്മപ്പെടുത്തൽ സമ്മതം
                  എപ്പോൾ വേണമെങ്കിലും പരാതി പരിഹാര ഉദ്യോഗസ്ഥനെയോ കമ്മിറ്റി
                  സെക്രട്ടറിയെയോ അറിയിച്ച് പിൻവലിക്കാവുന്നതാണ്.
                </li>
                <li>
                  <strong className="text-foreground">
                    വിവരങ്ങൾ അറിയാനുള്ള അവകാശം (വകുപ്പ് 11):
                  </strong>{" "}
                  മഹല്ല് സൂക്ഷിക്കുന്ന നിങ്ങളുടെ വ്യക്തിഗത വിവരങ്ങളും മാസവരി
                  രേഖകളും പരിശോധിക്കാൻ ആവശ്യപ്പെടാം.
                </li>
                <li>
                  <strong className="text-foreground">
                    തിരുത്തലിനും നീക്കം ചെയ്യലിനുമുള്ള അവകാശം (വകുപ്പ് 12):
                  </strong>{" "}
                  തെറ്റായ പേര്/ഫോൺ നമ്പർ തിരുത്താനും വ്യക്തിഗത വിവരങ്ങൾ മറച്ചു
                  നീക്കം ചെയ്യാനും (അനോണിമൈസേഷൻ) അപേക്ഷിക്കാം. നിയമപരമായ ഓഡിറ്റ്
                  ആവശ്യങ്ങൾക്കായി സാമ്പത്തിക രസീത് തുകകൾ സുരക്ഷിതമായി നിലനിർത്തി
                  വ്യക്തിഗത പേരും ഫോൺ നമ്പറും സ്ഥിരമായി നീക്കം ചെയ്യുന്നതാണ്.
                </li>
                <li>
                  <strong className="text-foreground">
                    പരാതി പരിഹാരവും നോമിനേഷനും (വകുപ്പുകൾ 13 &amp; 14):
                  </strong>{" "}
                  പരാതികൾ മുകളിൽ സൂചിപ്പിച്ച പരാതി പരിഹാര ഉദ്യോഗസ്ഥന്
                  സമർപ്പിക്കാനും നിങ്ങളുടെ അഭാവത്തിൽ അവകാശങ്ങൾ വിനിയോഗിക്കാൻ
                  മറ്റൊരാളെ നാമനിർദ്ദേശം ചെയ്യാനും അവകാശമുണ്ട്.
                </li>
              </ul>

              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3.5 text-xs">
                <Scale
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-foreground">
                    ഡാറ്റാ പ്രൊട്ടക്ഷൻ ബോർഡ് ഓഫ് ഇന്ത്യ (DPBI) പരാതി അറിയിപ്പ്
                  </p>
                  <p>
                    മഹല്ല് പരാതി പരിഹാര ഉദ്യോഗസ്ഥൻ നിങ്ങളുടെ പരാതി തൃപ്തികരമായി
                    പരിഹരിച്ചില്ലെങ്കിൽ, ഡിജിറ്റൽ വ്യക്തിഗത വിവര സംരക്ഷണ നിയമം
                    2023 പ്രകാരം{" "}
                    <strong className="text-foreground">
                      ഡാറ്റാ പ്രൊട്ടക്ഷൻ ബോർഡ് ഓഫ് ഇന്ത്യ (DPBI)
                    </strong>{" "}
                    മുമ്പാകെ പരാതി സമർപ്പിക്കാൻ നിങ്ങൾക്ക് നിയമപരമായ അവകാശമുണ്ട്.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
        <span>
          {org.mahalluNameEn} · Privacy Policy v{org.privacyPolicyVersion}
        </span>
        <Link
          href="/login"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t(locale, "privacy.committeeSignIn")}
        </Link>
      </footer>
    </main>
  );
}
