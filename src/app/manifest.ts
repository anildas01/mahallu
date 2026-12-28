import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mahallu Fund — Community Treasury & Vari Ledger",
    short_name: "Mahallu Fund",
    description:
      "Bilingual Mahallu fund, monthly vari collection, cashbook, and dues management platform.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#047857",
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
