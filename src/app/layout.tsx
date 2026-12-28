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
  applicationName: "Mahallu Fund",
  title: {
    default: "Mahallu Fund",
    template: "%s | Mahallu Fund",
  },
  description:
    "Mahallu community treasury, monthly vari ledger, receipts, and financial reports.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico" }],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "Mahallu Fund",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "Mahallu Fund",
    description:
      "Mahallu community treasury, monthly vari ledger, receipts, and financial reports.",
    siteName: "Mahallu Fund",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#047857" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1120" },
  ],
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
