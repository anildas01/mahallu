import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mahallu Fund — Community Treasury & Vari Ledger",
    short_name: "Mahallu Fund",
    description:
      "Audit-grade bilingual Mahallu fund, monthly vari collection, cashbook, and dues management platform.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#F7FAF8",
    theme_color: "#065F46",
    lang: "en-IN",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
