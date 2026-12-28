import type { Metadata, Viewport } from "next";
import { Noto_Sans_Malayalam, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { OfflineBanner } from "@/components/layout/OfflineBanner";
import { PreferencesProvider } from "@/components/providers/PreferencesProvider";
import { PwaInstallProvider } from "@/components/providers/PwaInstallProvider";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

const notoSansMalayalam = Noto_Sans_Malayalam({
  subsets: ["malayalam", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans-malayalam",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Mahallu Fund — Community Treasury & Vari Ledger",
    template: "%s | Mahallu Fund",
  },
  description:
    "Bilingual Mahallu fund, monthly vari collection, cashbook, and dues management platform.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#047857",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${notoSansMalayalam.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <PreferencesProvider>
          <PwaInstallProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
            >
              Skip to main content
            </a>
            <OfflineBanner />
            <div id="main-content" tabIndex={-1} className="min-h-dvh outline-none">
              {children}
            </div>
            <Toaster position="bottom-right" richColors closeButton />
          </PwaInstallProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
