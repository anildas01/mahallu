import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import { PAYMENT_METHODS } from "@/db/schema";
import { formatDateIst, formatInrFromPaise } from "@/lib/dates";
import {
  PAYMENT_METHOD_LABELS,
  type CashbookEntryRow,
  type CashbookSummary,
  type DuesRegisterReport,
  type MemberLedgerExportData,
  type OrganizationSettingsDto,
  type ReceiptExportData,
  type YearlyCashbookReport,
} from "@/lib/reporting-engine";

export type PdfExportType = "receipt" | "cashbook" | "dues" | "member";
export type PdfLang = "en" | "ml" | "bilingual";

export interface CashbookPdfPayload {
  organization: OrganizationSettingsDto;
  periodLabel: string;
  summary: CashbookSummary;
  yearly?: YearlyCashbookReport | null;
  entries: CashbookEntryRow[];
}

export interface DuesPdfPayload {
  organization: OrganizationSettingsDto;
  dues: DuesRegisterReport;
}

export type PdfPayloadMap = {
  receipt: ReceiptExportData;
  cashbook: CashbookPdfPayload;
  dues: DuesPdfPayload;
  member: MemberLedgerExportData;
};

export interface PdfRenderDiagnostics {
  buffer: Buffer;
  loadedFontFamilies: string[];
  malayalamBoundingBox: { width: number; height: number } | null;
}

// Unicode ranges copied directly from @fontsource/noto-sans-malayalam and @fontsource/plus-jakarta-sans
const NOTO_ML_UNICODE_RANGE =
  "U+0, U+D, U+20, U+A0, U+307, U+323, U+951-952, U+964-965, U+D00-D0C, U+D0E-D10, U+D12-D44, U+D46-D48, U+D4A-D4F, U+D54-D63, U+D66-D7F, U+1CDA, U+200B-200D, U+20B9, U+25CC, U+A830-A832";
const NOTO_LATIN_UNICODE_RANGE =
  "U+0, U+D, U+20-7E, U+A0-A3, U+A5, U+A7-AB, U+AD-B0, U+B4, U+B6-B8, U+BA-BB, U+BF-FF, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+300-301, U+303-304, U+308, U+323, U+200B, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2039-203A, U+20AC, U+2122, U+2212";
const JAKARTA_LATIN_UNICODE_RANGE =
  "U+D, U+20-7E, U+A0-AC, U+AE-FF, U+131, U+152-153, U+1FA-1FB, U+22A-22D, U+2C6, U+2DA, U+2DC, U+300-304, U+308-30A, U+323, U+327, U+1E08-1E09, U+1E2E-1E2F, U+1E4C-1E4F, U+1EA0-1EA1, U+1EA4-1EAD, U+1EB8-1EB9, U+1EBE-1EC7, U+1ECC-1ECD, U+1ED0-1ED9, U+2002, U+2009, U+200B, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2032-2033, U+2039-203A, U+2044, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215";

let cachedEmbeddedFontsCss: string | null = null;

function resolveFontPackageDir(pkgName: string): string {
  const segments = pkgName.split("/");
  const candidates = [
    path.join(process.cwd(), "node_modules", ...segments),
    path.resolve(process.cwd(), "..", "node_modules", ...segments),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Unable to resolve local font package "${pkgName}". Ensure it is installed in node_modules.`,
  );
}

function readFontAsDataUri(pkgDir: string, relFile: string): string {
  const fullPath = path.join(pkgDir, "files", relFile);
  if (!existsSync(fullPath)) {
    throw new Error(`Expected offline font asset not found: ${fullPath}`);
  }
  const base64 = readFileSync(fullPath).toString("base64");
  return `data:font/woff2;base64,${base64}`;
}

/**
 * Builds self-contained `@font-face` rules with inline Base64 `.woff2` font
 * binaries read from local `node_modules/@fontsource/*` (100% offline, zero CDN).
 */
export function buildEmbeddedFontFaceCss(): string {
  if (cachedEmbeddedFontsCss) {
    return cachedEmbeddedFontsCss;
  }

  const notoDir = resolveFontPackageDir("@fontsource/noto-sans-malayalam");
  const jakartaDir = resolveFontPackageDir("@fontsource/plus-jakarta-sans");

  const rules: string[] = [];
  for (const weight of [400, 600, 700] as const) {
    const notoMlUri = readFontAsDataUri(
      notoDir,
      `noto-sans-malayalam-malayalam-${weight}-normal.woff2`,
    );
    const notoLatinUri = readFontAsDataUri(
      notoDir,
      `noto-sans-malayalam-latin-${weight}-normal.woff2`,
    );
    const jakartaLatinUri = readFontAsDataUri(
      jakartaDir,
      `plus-jakarta-sans-latin-${weight}-normal.woff2`,
    );

    rules.push(`
@font-face {
  font-family: 'Noto Sans Malayalam';
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url(${notoMlUri}) format('woff2');
  unicode-range: ${NOTO_ML_UNICODE_RANGE};
}
@font-face {
  font-family: 'Noto Sans Malayalam';
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url(${notoLatinUri}) format('woff2');
  unicode-range: ${NOTO_LATIN_UNICODE_RANGE};
}
@font-face {
  font-family: 'Plus Jakarta Sans';
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url(${jakartaLatinUri}) format('woff2');
  unicode-range: ${JAKARTA_LATIN_UNICODE_RANGE};
}`);
  }

  cachedEmbeddedFontsCss = rules.join("\n");
  return cachedEmbeddedFontsCss;
}

export class PdfRendererUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfRendererUnavailableError";
  }
}

/**
 * Resolves Chromium executable + launch args for both local dev (Chrome/Edge)
 * and Vercel Serverless Linux (`@sparticuz/chromium`).
 */
export async function resolveChromiumLaunchConfig(): Promise<{
  executablePath: string;
  args: string[];
}> {
  const defaultArgs = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-extensions",
    "--disable-background-networking",
    "--font-render-hinting=none",
  ];

  // 1. Explicit environment override
  const envCandidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.EDGE_PATH,
  ];
  for (const candidate of envCandidates) {
    if (candidate && candidate.trim() && existsSync(candidate.trim())) {
      return { executablePath: candidate.trim(), args: defaultArgs };
    }
  }

  // 2. Vercel / Linux serverless runtime -> @sparticuz/chromium
  if (
    process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_VERSION ||
    process.platform === "linux"
  ) {
    try {
      const sparticuz = await import("@sparticuz/chromium");
      const chromiumPkg = sparticuz.default ?? sparticuz;
      // Disable WebGL/SwiftShader extraction for faster cold start & lower RAM in serverless PDF rendering.
      if ("setGraphicsMode" in chromiumPkg) {
        chromiumPkg.setGraphicsMode = false;
      }

      let serverlessPath: string | null = null;
      try {
        serverlessPath = await chromiumPkg.executablePath();
      } catch {
        const explicitBinDir = path.join(
          process.cwd(),
          "node_modules",
          "@sparticuz",
          "chromium",
          "bin",
        );
        if (existsSync(/*turbopackIgnore: true*/ explicitBinDir)) {
          serverlessPath = await chromiumPkg.executablePath(explicitBinDir);
        }
      }

      if (serverlessPath && existsSync(/*turbopackIgnore: true*/ serverlessPath)) {
        // Strip `--headless=...` from @sparticuz/chromium args because playwright-core injects its own headless flag.
        const safeSparticuzArgs = (chromiumPkg.args ?? []).filter(
          (arg) => !arg.startsWith("--headless"),
        );
        return {
          executablePath: serverlessPath,
          args: Array.from(
            new Set([
              ...safeSparticuzArgs,
              ...defaultArgs,
              "--disable-gpu",
            ]),
          ),
        };
      }
    } catch (err) {
      console.error(
        "[pdf-export] @sparticuz/chromium resolution failed:",
        err instanceof Error ? err.message : String(err),
      );
      // Fall through to local Linux browser paths below
    }
  }

  // 3. Local Chrome / Edge / Chromium installations
  const platformCandidates: string[] = [];
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? "";
    platformCandidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    );
    if (localAppData) {
      platformCandidates.push(
        path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(localAppData, "Chromium", "Application", "chrome.exe"),
      );
    }
  } else if (process.platform === "darwin") {
    platformCandidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    platformCandidates.push(
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/microsoft-edge",
    );
  }

  for (const candidate of platformCandidates) {
    if (existsSync(candidate)) {
      return { executablePath: candidate, args: defaultArgs };
    }
  }

  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) {
      return { executablePath: bundled, args: defaultArgs };
    }
  } catch {
    // Fall through to descriptive unavailable error
  }

  throw new PdfRendererUnavailableError(
    "Server PDF rendering is unavailable in this environment. Use the browser Print A5 / Thermal option instead.",
  );
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function bilingualLabel(en: string, ml: string, lang: PdfLang): string {
  if (lang === "en") {
    return escapeHtml(en);
  }
  if (lang === "ml") {
    return `<span class="ml">${escapeHtml(ml)}</span>`;
  }
  return `${escapeHtml(en)} <span class="ml sep">/ ${escapeHtml(ml)}</span>`;
}

function baseDocumentHtml(title: string, bodyHtml: string, isA5: boolean): string {
  const fontsCss = buildEmbeddedFontFaceCss();
  return `<!DOCTYPE html>
<html lang="ml">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    ${fontsCss}

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0d1f1a;
      font-family: 'Plus Jakarta Sans', 'Noto Sans Malayalam', sans-serif;
      font-size: ${isA5 ? "10.5px" : "11px"};
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ml {
      font-family: 'Noto Sans Malayalam', 'Plus Jakarta Sans', sans-serif;
      line-height: 1.55;
    }
    .num {
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .sep {
      color: #475e56;
      font-weight: 400;
    }
    .sheet {
      border: 1px solid #d2e0d9;
      border-radius: 8px;
      overflow: hidden;
    }
    .crest-header {
      background: #065f46;
      color: #ffffff;
      padding: ${isA5 ? "12px 14px" : "16px 20px"};
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .crest-title {
      font-size: ${isA5 ? "15px" : "17px"};
      font-weight: 700;
      margin: 0;
      letter-spacing: -0.01em;
    }
    .crest-subtitle {
      font-size: ${isA5 ? "12.5px" : "14px"};
      font-weight: 600;
      margin: 2px 0 0 0;
      color: #d1fae5;
    }
    .crest-addr {
      font-size: 9.5px;
      margin: 4px 0 0 0;
      color: #e7f3ee;
    }
    .badge {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .badge-posted {
      background: #d1fae5;
      color: #064e3b;
    }
    .badge-void {
      background: #fee2e2;
      color: #991b1b;
    }
    .badge-outline {
      background: #e7f3ee;
      color: #064e3b;
      border: 1px solid #a7f3d0;
    }
    .content {
      padding: ${isA5 ? "12px 14px" : "16px 20px"};
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 14px;
      background: #f7faf8;
      border: 1px solid #d2e0d9;
      border-radius: 6px;
      padding: 9px 11px;
      margin-bottom: 12px;
    }
    .meta-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 14px;
    }
    .kpi-box {
      background: #f7faf8;
      border: 1px solid #d2e0d9;
      border-radius: 6px;
      padding: 9px 10px;
    }
    .kpi-label {
      font-size: 9px;
      color: #475e56;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .kpi-value {
      font-size: 14px;
      font-weight: 700;
      color: #065f46;
      margin-top: 3px;
      font-variant-numeric: tabular-nums;
    }
    .meta-label {
      font-size: 9px;
      color: #475e56;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      font-weight: 600;
    }
    .meta-value {
      font-size: 11px;
      font-weight: 600;
      color: #0d1f1a;
      margin-top: 1px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0;
    }
    th {
      background: #065f46;
      color: #ffffff;
      font-weight: 600;
      text-align: left;
      padding: 6px 8px;
      font-size: 9.5px;
      border: 1px solid #064e3b;
    }
    th.num { text-align: right; }
    td {
      padding: 6px 8px;
      border: 1px solid #d2e0d9;
      vertical-align: top;
      font-size: 10px;
    }
    tr:nth-child(even) td {
      background: #f7faf8;
    }
    tr.total-row td {
      background: #e7f3ee !important;
      font-weight: 700;
      color: #064e3b;
      border-top: 2px solid #065f46;
    }
    .words-box {
      background: #f7faf8;
      border-left: 3px solid #065f46;
      border-top: 1px solid #d2e0d9;
      border-right: 1px solid #d2e0d9;
      border-bottom: 1px solid #d2e0d9;
      border-radius: 4px;
      padding: 8px 10px;
      margin: 10px 0;
    }
    .section-title {
      font-size: 12px;
      font-weight: 700;
      color: #065f46;
      margin: 14px 0 6px 0;
      border-bottom: 1px solid #d2e0d9;
      padding-bottom: 3px;
    }
    .void-banner {
      background: #fef2f2;
      border: 1.5px solid #b91c1c;
      color: #991b1b;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-weight: 600;
    }
    .footer {
      border-top: 1px solid #d2e0d9;
      margin-top: 12px;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      font-size: 9px;
      color: #475e56;
    }
    .sig-box {
      text-align: right;
      min-width: 165px;
    }
    .sig-img {
      display: block;
      margin-left: auto;
      margin-bottom: 4px;
      max-height: 44px;
      max-width: 165px;
      object-fit: contain;
    }
    .sig-line {
      border-top: 1px dashed #64748b;
      margin-top: 26px;
      padding-top: 4px;
      font-weight: 600;
      color: #0d1f1a;
    }
    .sig-line-signed {
      border-top: 1px solid #0d1f1a;
      margin-top: 2px;
      padding-top: 3px;
      font-weight: 700;
      color: #0d1f1a;
    }
    .sig-title {
      font-size: 8.5px;
      font-weight: 500;
      color: #475e56;
    }
    .dpdp-note {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed #d2e0d9;
      font-size: 8.5px;
      color: #475e56;
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;
}

function isSafeSignatureDataUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(url.trim());
}

function buildSignatoryBlockHtml(
  org: OrganizationSettingsDto,
  lang: PdfLang,
): string {
  const sigTitle = org.presidentSignatoryTitle?.trim() || "President";
  const sigName = org.presidentSignatoryName?.trim() || "";

  if (isSafeSignatureDataUrl(org.presidentSignatureDataUrl)) {
    return `<div class="sig-box">
      <img src="${org.presidentSignatureDataUrl.trim()}" alt="${escapeHtml(sigName || sigTitle)}" class="sig-img" />
      <div class="sig-line-signed">${escapeHtml(sigName || sigTitle)}</div>
      <div class="sig-title">${escapeHtml(sigTitle)}${sigName ? ` · ${bilingualLabel("Authorized Signatory", "അംഗീകൃത ഒപ്പ്", lang)}` : ""}</div>
    </div>`;
  }

  return `<div class="sig-box">
    <div class="sig-line">${escapeHtml(sigName || sigTitle)}</div>
    <div class="sig-title">${bilingualLabel("Authorized Signatory", "അംഗീകൃത ഒപ്പ്", lang)}</div>
  </div>`;
}

function buildReceiptHtml(receipt: ReceiptExportData, lang: PdfLang): string {
  const org = receipt.organization;
  const receiptDisplay =
    receipt.receiptNo !== null
      ? `#${receipt.receiptNo}`
      : `Legacy #${receipt.id}`;
  const modeMeta = PAYMENT_METHOD_LABELS[receipt.paymentMethod];

  const rowsHtml = receipt.allocations
    .map((a, idx) => {
      const fundText =
        lang === "ml"
          ? `<span class="ml">${escapeHtml(a.fundNameMl)}</span>`
          : lang === "en"
            ? escapeHtml(a.fundNameEn)
            : `${escapeHtml(a.fundNameEn)}<br /><span class="ml" style="color:#475e56;font-size:9.5px">${escapeHtml(a.fundNameMl)}</span>`;
      const periodText =
        lang === "ml"
          ? `<span class="ml">${escapeHtml(a.periodLabelMl)}</span>`
          : lang === "en"
            ? escapeHtml(a.periodLabelEn)
            : `${escapeHtml(a.periodLabelEn)}${a.billingMonth ? ` <span class="ml sep">(${escapeHtml(a.periodLabelMl)})</span>` : ""}`;
      return `<tr>
        <td>${idx + 1}</td>
        <td>${fundText}</td>
        <td>${periodText}</td>
        <td class="num">${escapeHtml(formatInrFromPaise(a.allocatedPaise, { showDecimals: true }))}</td>
      </tr>`;
    })
    .join("");

  const voidBanner =
    receipt.status === "VOIDED"
      ? `<div class="void-banner">
          VOIDED RECEIPT / <span class="ml">റദ്ദാക്കിയ രസീത്</span>
          ${receipt.voidReason ? ` — ${escapeHtml(receipt.voidReason)}` : ""}
          ${receipt.voidedByName ? ` (By ${escapeHtml(receipt.voidedByName)})` : ""}
        </div>`
      : "";

  const remainingText =
    receipt.remainingVariBalancePaise > 0
      ? formatInrFromPaise(receipt.remainingVariBalancePaise, {
          showDecimals: true,
        })
      : lang === "ml"
        ? "₹0.00 (കുടിശ്ശികയില്ല)"
        : "₹0.00 (Up to date)";

  const body = `
  <div class="sheet">
    <div class="crest-header">
      <div>
        ${lang !== "ml" ? `<h1 class="crest-title">${escapeHtml(org.mahalluNameEn)}</h1>` : ""}
        ${lang !== "en" ? `<p class="crest-subtitle ml" data-ml-sample="true">${escapeHtml(org.mahalluNameMl)}</p>` : ""}
        <p class="crest-addr">${lang === "ml" ? `<span class="ml">${escapeHtml(org.addressMl)}</span>` : lang === "en" ? escapeHtml(org.addressEn) : `${escapeHtml(org.addressEn)} · <span class="ml">${escapeHtml(org.addressMl)}</span>`}${org.registrationNo ? ` · Reg: ${escapeHtml(org.registrationNo)}` : ""}</p>
      </div>
      <div style="text-align:right">
        <span class="badge ${receipt.status === "VOIDED" ? "badge-void" : "badge-posted"}">
          ${receipt.status === "VOIDED" ? bilingualLabel("VOIDED", "റദ്ദാക്കിയത്", lang) : bilingualLabel("OFFICIAL RECEIPT", "ഔദ്യോഗിക രസീത്", lang)}
        </span>
        <div style="margin-top:6px;font-size:13px;font-weight:700" class="num">${escapeHtml(receiptDisplay)}</div>
        <div style="font-size:9px;color:#d1fae5">Book ${receipt.bookNo} / Page ${receipt.pageNo}</div>
      </div>
    </div>

    <div class="content">
      ${voidBanner}

      <div class="meta-grid">
        <div>
          <div class="meta-label">${bilingualLabel("Received From", "പേര്", lang)}</div>
          <div class="meta-value">
            ${lang === "ml" && receipt.member.nameMl ? `<span class="ml">${escapeHtml(receipt.member.nameMl)}</span>` : escapeHtml(receipt.member.nameEn)}
            ${lang === "bilingual" && receipt.member.nameMl ? `<div class="ml" style="font-size:10.5px;color:#065f46">${escapeHtml(receipt.member.nameMl)}</div>` : ""}
          </div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("House & Ward", "വീട്ടുപേര് & വാർഡ്", lang)}</div>
          <div class="meta-value">
            ${lang === "ml" && receipt.member.houseNameMl ? `<span class="ml">${escapeHtml(receipt.member.houseNameMl)}</span>` : escapeHtml(receipt.member.houseNameEn)}
            ${lang === "bilingual" && receipt.member.houseNameMl ? `<span class="ml" style="color:#065f46"> (${escapeHtml(receipt.member.houseNameMl)})</span>` : ""}
            <div style="font-size:9.5px;color:#475e56">
              ${receipt.member.wardNo ? `Ward ${escapeHtml(receipt.member.wardNo)}` : ""}${receipt.member.houseNo ? ` · House #${escapeHtml(receipt.member.houseNo)}` : ""}${receipt.member.memberCode ? ` · ${escapeHtml(receipt.member.memberCode)}` : ""}
            </div>
          </div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("Receipt Date", "തീയതി", lang)}</div>
          <div class="meta-value">${escapeHtml(formatDateIst(receipt.paidDate, lang === "ml" ? "ml" : "en"))}</div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("Payment Mode", "പണമടച്ച രീതി", lang)}</div>
          <div class="meta-value">
            ${bilingualLabel(modeMeta.en, modeMeta.ml, lang)}
            ${receipt.utrReference ? `<div style="font-size:9.5px;color:#475e56">Ref/UTR: ${escapeHtml(receipt.utrReference)}</div>` : ""}
          </div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:34px">#</th>
            <th>${bilingualLabel("Fund Head", "ഫണ്ട് വിഭാഗം", lang)}</th>
            <th>${bilingualLabel("Billing Period", "മാസം / കാലയളവ്", lang)}</th>
            <th class="num">${bilingualLabel("Amount", "തുക", lang)}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="total-row">
            <td colspan="3">${bilingualLabel("Total Received", "ആകെ തുക", lang)}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(receipt.totalAmountPaise, { showDecimals: true }))}</td>
          </tr>
        </tbody>
      </table>

      <div class="words-box">
        <div class="meta-label">${bilingualLabel("Amount in Words", "അക്ഷരത്തിൽ", lang)}</div>
        ${lang !== "ml" ? `<div style="font-weight:600;margin-top:2px">${escapeHtml(receipt.amountWordsEn)}</div>` : ""}
        ${lang !== "en" ? `<div class="ml" style="font-weight:600;color:#065f46;margin-top:2px">${escapeHtml(receipt.amountWordsMl)}</div>` : ""}
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:8px;font-size:10px">
        <div>
          <strong>${bilingualLabel("Remaining Vari Balance", "ബാക്കി മാസവരി കുടിശ്ശിക", lang)}:</strong>
          <span class="num" style="font-weight:700;color:${receipt.remainingVariBalancePaise > 0 ? "#92400e" : "#047857"}">
            ${escapeHtml(remainingText)}
          </span>
        </div>
        ${receipt.remarks ? `<div style="color:#475e56">Remarks: ${escapeHtml(receipt.remarks)}</div>` : ""}
      </div>

      <div class="footer">
        <div>
          <div><strong>${bilingualLabel("Collected By", "ശേഖരിച്ചത്", lang)}:</strong> ${escapeHtml(receipt.collector.name)}${receipt.collector.collectorCode ? ` (${escapeHtml(receipt.collector.collectorCode)})` : ""}</div>
          <div>Generated from immutable Mahallu Fund ledger · Receipt ${escapeHtml(receiptDisplay)}</div>
        </div>
        ${buildSignatoryBlockHtml(org, lang)}
      </div>

      <div class="dpdp-note">
        DPDP Act 2023 Notice (v${escapeHtml(org.privacyPolicyVersion)}): Data Grievance Officer — ${escapeHtml(org.grievanceOfficerName)} (${escapeHtml(org.grievanceOfficerContact)}).
      </div>
    </div>
  </div>`;

  return baseDocumentHtml(`Official Receipt ${receiptDisplay}`, body, true);
}

function buildCashbookHtml(payload: CashbookPdfPayload, lang: PdfLang): string {
  const { organization: org, summary, yearly, entries, periodLabel } = payload;

  const methodRows = PAYMENT_METHODS.map((method) => {
    const m = summary.byPaymentMethod[method];
    return `<tr>
      <td>${escapeHtml(PAYMENT_METHOD_LABELS[method].en)} <span class="ml sep">(${escapeHtml(PAYMENT_METHOD_LABELS[method].ml)})</span></td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.openingBalancePaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.inflowsPaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.outflowsPaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.closingBalancePaise, { showDecimals: true }))}</td>
    </tr>`;
  }).join("");

  const fundRows = summary.byFundCategory
    .map(
      (f) => `<tr>
      <td>${escapeHtml(f.nameEn)} <span class="ml sep">(${escapeHtml(f.nameMl)})</span></td>
      <td class="num">${escapeHtml(formatInrFromPaise(f.inflowsPaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(f.outflowsPaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(f.netPaise, { showDecimals: true }))}</td>
    </tr>`,
    )
    .join("");

  const yearlyTableHtml = yearly
    ? `<div class="section-title">${bilingualLabel(`12-Month Carry-Forward Cashbook (${yearly.year})`, `വാർഷിക ക്യാഷ്ബുക്ക് (${yearly.year})`, lang)}</div>
       <table>
         <thead>
           <tr>
             <th>${bilingualLabel("Month", "മാസം", lang)}</th>
             <th class="num">${bilingualLabel("Opening", "പ്രാരംഭം", lang)}</th>
             <th class="num">${bilingualLabel("Inflows", "വരവ്", lang)}</th>
             <th class="num">${bilingualLabel("Outflows", "ചെലവ്", lang)}</th>
             <th class="num">${bilingualLabel("Closing", "അന്തിമം", lang)}</th>
           </tr>
         </thead>
         <tbody>
           ${yearly.months
             .map(
               (m) => `<tr>
               <td>${escapeHtml(m.labelEn)} <span class="ml sep">(${escapeHtml(m.labelMl)})</span></td>
               <td class="num">${escapeHtml(formatInrFromPaise(m.openingBalancePaise, { showDecimals: true }))}</td>
               <td class="num">${escapeHtml(formatInrFromPaise(m.inflowsPaise, { showDecimals: true }))}</td>
               <td class="num">${escapeHtml(formatInrFromPaise(m.outflowsPaise, { showDecimals: true }))}</td>
               <td class="num">${escapeHtml(formatInrFromPaise(m.closingBalancePaise, { showDecimals: true }))}</td>
             </tr>`,
             )
             .join("")}
           <tr class="total-row">
             <td>${bilingualLabel("Annual Total", "വാർഷിക ആകെ", lang)}</td>
             <td class="num">${escapeHtml(formatInrFromPaise(yearly.annualSummary.openingBalancePaise, { showDecimals: true }))}</td>
             <td class="num">${escapeHtml(formatInrFromPaise(yearly.annualSummary.periodInflowsPaise, { showDecimals: true }))}</td>
             <td class="num">${escapeHtml(formatInrFromPaise(yearly.annualSummary.periodOutflowsPaise, { showDecimals: true }))}</td>
             <td class="num">${escapeHtml(formatInrFromPaise(yearly.annualSummary.closingBalancePaise, { showDecimals: true }))}</td>
           </tr>
         </tbody>
       </table>`
    : "";

  const entriesTableHtml =
    entries.length > 0
      ? `<div class="section-title">${bilingualLabel("Ledger Transactions", "ഇടപാടുകൾ", lang)} (${entries.length})</div>
         <table>
           <thead>
             <tr>
               <th>Date</th>
               <th>Ref #</th>
               <th>Member / Title</th>
               <th>Fund / Category</th>
               <th>Mode</th>
               <th class="num">Inflow (₹)</th>
               <th class="num">Outflow (₹)</th>
             </tr>
           </thead>
           <tbody>
             ${entries
               .slice(0, 200)
               .map(
                 (e) => `<tr>
                 <td style="white-space:nowrap">${escapeHtml(e.date)}</td>
                 <td style="white-space:nowrap">${escapeHtml(e.referenceNumber)}</td>
                 <td>${escapeHtml(e.partyOrTitle)}${e.partyOrTitleMl ? ` <span class="ml sep">(${escapeHtml(e.partyOrTitleMl)})</span>` : ""}</td>
                 <td>${escapeHtml(e.categorySummaryEn)}</td>
                 <td>${escapeHtml(PAYMENT_METHOD_LABELS[e.paymentMethod].en)}</td>
                 <td class="num">${e.inflowPaise > 0 ? escapeHtml(formatInrFromPaise(e.inflowPaise, { showDecimals: true })) : "—"}</td>
                 <td class="num">${e.outflowPaise > 0 ? escapeHtml(formatInrFromPaise(e.outflowPaise, { showDecimals: true })) : "—"}</td>
               </tr>`,
               )
               .join("")}
           </tbody>
         </table>`
      : "";

  const body = `
  <div class="sheet">
    <div class="crest-header">
      <div>
        <h1 class="crest-title">${escapeHtml(org.mahalluNameEn)}</h1>
        <p class="crest-subtitle ml" data-ml-sample="true">${escapeHtml(org.mahalluNameMl)}</p>
        <p class="crest-addr">${escapeHtml(org.addressEn)} · <span class="ml">${escapeHtml(org.addressMl)}</span></p>
      </div>
      <div style="text-align:right">
        <span class="badge badge-posted">CASHBOOK / ക്യാഷ്ബുക്ക്</span>
        <div style="margin-top:6px;font-size:12px;font-weight:700">${escapeHtml(periodLabel)}</div>
        <div style="font-size:9px;color:#d1fae5">IST ${escapeHtml(summary.startDate)} to &lt; ${escapeHtml(summary.endDate)}</div>
      </div>
    </div>

    <div class="content">
      <div class="meta-grid-4">
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Opening", "പ്രാരംഭം", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(summary.openingBalancePaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Inflows", "വരവ്", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(summary.periodInflowsPaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Outflows", "ചെലവ്", lang)}</div>
          <div class="kpi-value" style="color:#92400e">${escapeHtml(formatInrFromPaise(summary.periodOutflowsPaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Closing", "അന്തിമം", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(summary.closingBalancePaise, { showDecimals: true }))}</div>
        </div>
      </div>

      <div class="section-title">${bilingualLabel("Payment Mode Reconciliation", "പെയ്മെന്റ് മോഡ് കണക്ക്", lang)}</div>
      <table>
        <thead>
          <tr>
            <th>${bilingualLabel("Payment Mode", "രീതി", lang)}</th>
            <th class="num">${bilingualLabel("Opening", "പ്രാരംഭം", lang)}</th>
            <th class="num">${bilingualLabel("Inflows", "വരവ്", lang)}</th>
            <th class="num">${bilingualLabel("Outflows", "ചെലവ്", lang)}</th>
            <th class="num">${bilingualLabel("Closing", "അന്തിമം", lang)}</th>
          </tr>
        </thead>
        <tbody>
          ${methodRows}
          <tr class="total-row">
            <td>${bilingualLabel("Total Treasury", "ആകെ ട്രഷറി", lang)}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(summary.openingBalancePaise, { showDecimals: true }))}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(summary.periodInflowsPaise, { showDecimals: true }))}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(summary.periodOutflowsPaise, { showDecimals: true }))}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(summary.closingBalancePaise, { showDecimals: true }))}</td>
          </tr>
        </tbody>
      </table>

      <div class="section-title">${bilingualLabel("Fund Categories Breakdown", "ഫണ്ട് വിഭാഗങ്ങൾ", lang)}</div>
      <table>
        <thead>
          <tr>
            <th>${bilingualLabel("Fund Category", "ഫണ്ട്", lang)}</th>
            <th class="num">${bilingualLabel("Inflows", "വരവ്", lang)}</th>
            <th class="num">${bilingualLabel("Outflows", "ചെലവ്", lang)}</th>
            <th class="num">${bilingualLabel("Net", "ബാക്കി", lang)}</th>
          </tr>
        </thead>
        <tbody>
          ${fundRows}
        </tbody>
      </table>

      ${yearlyTableHtml}
      ${entriesTableHtml}

      <div class="footer">
        <div>
          <div>Mahallu Fund Official Cashbook Statement</div>
          <div>${escapeHtml(org.mahalluNameEn)}</div>
        </div>
        ${buildSignatoryBlockHtml(org, lang)}
      </div>
    </div>
  </div>`;

  return baseDocumentHtml(`Cashbook ${periodLabel}`, body, false);
}

function buildDuesHtml(payload: DuesPdfPayload, lang: PdfLang): string {
  const { organization: org, dues } = payload;
  const periodLabel = `${dues.year}-${String(dues.month).padStart(2, "0")}`;

  const rowsHtml = dues.rows
    .map(
      (r, idx) => `<tr>
      <td>${idx + 1}</td>
      <td>${escapeHtml(r.nameEn)}${r.nameMl ? `<br /><span class="ml" style="color:#475e56;font-size:9.5px">${escapeHtml(r.nameMl)}</span>` : ""}</td>
      <td>${escapeHtml(r.houseNameEn)}${r.wardNo ? ` (W-${escapeHtml(r.wardNo)})` : ""}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(r.duePaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(r.paidPaise, { showDecimals: true }))}</td>
      <td class="num" style="font-weight:${r.pendingPaise > 0 ? "700" : "400"};color:${r.pendingPaise > 0 ? "#b91c1c" : "#047857"}">${escapeHtml(formatInrFromPaise(r.pendingPaise, { showDecimals: true }))}</td>
      <td>${escapeHtml(r.paymentStatus)}</td>
    </tr>`,
    )
    .join("");

  const body = `
  <div class="sheet">
    <div class="crest-header">
      <div>
        <h1 class="crest-title">${escapeHtml(org.mahalluNameEn)}</h1>
        <p class="crest-subtitle ml" data-ml-sample="true">${escapeHtml(org.mahalluNameMl)}</p>
        <p class="crest-addr">${escapeHtml(org.addressEn)} · <span class="ml">${escapeHtml(org.addressMl)}</span></p>
      </div>
      <div style="text-align:right">
        <span class="badge badge-posted">DUES REGISTER / കുടിശ്ശിക രജിസ്റ്റർ</span>
        <div style="margin-top:6px;font-size:12px;font-weight:700">${escapeHtml(periodLabel)}${dues.wardNo ? ` · Ward ${escapeHtml(dues.wardNo)}` : ""}</div>
      </div>
    </div>

    <div class="content">
      <div class="meta-grid-4">
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Billed Members", "അംഗങ്ങൾ", lang)}</div>
          <div class="kpi-value">${dues.memberCount}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Total Due", "ആകെ തുക", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(dues.totalDuePaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Total Paid", "അടച്ചത്", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(dues.totalPaidPaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Pending (No Masking)", "കുടിശ്ശിക", lang)}</div>
          <div class="kpi-value" style="color:#b91c1c">${escapeHtml(formatInrFromPaise(dues.totalPendingPaise, { showDecimals: true }))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:30px">#</th>
            <th>${bilingualLabel("Member", "അംഗം", lang)}</th>
            <th>${bilingualLabel("House & Ward", "വീട്", lang)}</th>
            <th class="num">${bilingualLabel("Due", "നിശ്ചിത തുക", lang)}</th>
            <th class="num">${bilingualLabel("Paid", "അടച്ചത്", lang)}</th>
            <th class="num">${bilingualLabel("Pending", "ബാക്കി", lang)}</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="total-row">
            <td colspan="3">${bilingualLabel("Per-Member Sum Total", "ആകെ (കുടിശ്ശിക കൃത്യം)", lang)}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(dues.totalDuePaise, { showDecimals: true }))}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(dues.totalPaidPaise, { showDecimals: true }))}</td>
            <td class="num">${escapeHtml(formatInrFromPaise(dues.totalPendingPaise, { showDecimals: true }))}</td>
            <td>${dues.paidCount}P / ${dues.unpaidCount}U</td>
          </tr>
        </tbody>
      </table>

      <div class="footer">
        <div>
          <div>Accrual-basis Monthly Vari Register · Pending = SUM(GREATEST(0, due - paid)) per member</div>
          <div>${escapeHtml(org.mahalluNameEn)}</div>
        </div>
        ${buildSignatoryBlockHtml(org, lang)}
      </div>
    </div>
  </div>`;

  return baseDocumentHtml(`Dues Register ${periodLabel}`, body, false);
}

function buildMemberLedgerHtml(
  ledger: MemberLedgerExportData,
  lang: PdfLang,
): string {
  const { organization: org, member, monthlyVariSchedule, receipts, totals } =
    ledger;

  const schedRows = monthlyVariSchedule
    .map(
      (m) => `<tr>
      <td>${escapeHtml(m.periodLabelEn)} <span class="ml sep">(${escapeHtml(m.periodLabelMl)})</span></td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.duePaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.paidPaise, { showDecimals: true }))}</td>
      <td class="num">${escapeHtml(formatInrFromPaise(m.pendingPaise, { showDecimals: true }))}</td>
      <td>${escapeHtml(m.isAdvanceMonth ? "ADVANCE PAID" : m.status)}</td>
    </tr>`,
    )
    .join("");

  const rcptRows = receipts
    .map((r) => {
      const allocList = r.allocations
        .map(
          (a) =>
            `${escapeHtml(a.fundNameEn)}${a.billingMonth ? ` (${escapeHtml(a.periodLabelEn)})` : ""}`,
        )
        .join(", ");
      return `<tr>
        <td>${escapeHtml(r.receiptNo !== null ? `#${r.receiptNo}` : `Legacy #${r.id}`)}</td>
        <td>${escapeHtml(r.paidDate)}</td>
        <td>${allocList}</td>
        <td>${escapeHtml(PAYMENT_METHOD_LABELS[r.paymentMethod].en)}</td>
        <td>${escapeHtml(r.status)}</td>
        <td class="num">${escapeHtml(formatInrFromPaise(r.totalAmountPaise, { showDecimals: true }))}</td>
      </tr>`;
    })
    .join("");

  const body = `
  <div class="sheet">
    <div class="crest-header">
      <div>
        <h1 class="crest-title">${escapeHtml(org.mahalluNameEn)}</h1>
        <p class="crest-subtitle ml" data-ml-sample="true">${escapeHtml(org.mahalluNameMl)}</p>
        <p class="crest-addr">${escapeHtml(org.addressEn)} · <span class="ml">${escapeHtml(org.addressMl)}</span></p>
      </div>
      <div style="text-align:right">
        <span class="badge badge-posted">MEMBER LEDGER / അംഗത്വ കണക്ക്</span>
        <div style="margin-top:6px;font-size:11px;font-weight:700">${escapeHtml(member.memberCode ?? `Member #${member.id}`)}</div>
      </div>
    </div>

    <div class="content">
      <div class="meta-grid">
        <div>
          <div class="meta-label">${bilingualLabel("Member", "അംഗം", lang)}</div>
          <div class="meta-value">${escapeHtml(member.nameEn)} ${member.nameMl ? `<span class="ml" style="color:#065f46">(${escapeHtml(member.nameMl)})</span>` : ""}</div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("Household", "കുടുംബം", lang)}</div>
          <div class="meta-value">${escapeHtml(member.houseNameEn)} ${member.wardNo ? `· Ward ${escapeHtml(member.wardNo)}` : ""}</div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("Monthly Vari Rate", "മാസവരി നിരക്ക്", lang)}</div>
          <div class="meta-value">${escapeHtml(formatInrFromPaise(member.currentMonthlyPaise, { showDecimals: true }))} · Joined ${escapeHtml(member.joinedDate)}</div>
        </div>
        <div>
          <div class="meta-label">${bilingualLabel("Status", "നില", lang)}</div>
          <div class="meta-value">${escapeHtml(member.status)}</div>
        </div>
      </div>

      <div class="meta-grid-4">
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Total Paid", "ആകെ അടച്ചത്", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(totals.totalPostedReceiptsPaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Vari Paid", "മാസവരി അടച്ചത്", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(totals.totalVariPaidPaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Pending To Date", "കുടിശ്ശിക", lang)}</div>
          <div class="kpi-value" style="color:${totals.totalPendingToDatePaise > 0 ? "#b91c1c" : "#047857"}">${escapeHtml(formatInrFromPaise(totals.totalPendingToDatePaise, { showDecimals: true }))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">${bilingualLabel("Advance Paid", "മുൻകൂർ അടച്ചത്", lang)}</div>
          <div class="kpi-value">${escapeHtml(formatInrFromPaise(totals.totalAdvancePaidPaise, { showDecimals: true }))}</div>
        </div>
      </div>

      <div class="section-title">${bilingualLabel("Monthly Vari Schedule", "മാസവരി പട്ടിക", lang)}</div>
      <table>
        <thead>
          <tr>
            <th>${bilingualLabel("Month", "മാസം", lang)}</th>
            <th class="num">${bilingualLabel("Due", "തുക", lang)}</th>
            <th class="num">${bilingualLabel("Paid", "അടച്ചത്", lang)}</th>
            <th class="num">${bilingualLabel("Pending", "ബാക്കി", lang)}</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${schedRows}
        </tbody>
      </table>

      <div class="section-title">${bilingualLabel("Receipts History", "രസീത് വിവരങ്ങൾ", lang)}</div>
      <table>
        <thead>
          <tr>
            <th>Receipt #</th>
            <th>Date (IST)</th>
            <th>Allocations</th>
            <th>Mode</th>
            <th>Status</th>
            <th class="num">Total (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${rcptRows}
          <tr class="total-row">
            <td colspan="5">${bilingualLabel("Posted Receipts Total", "പോസ്റ്റ് ചെയ്ത രസീതുകൾ ആകെ", lang)} (${totals.postedReceiptCount})</td>
            <td class="num">${escapeHtml(formatInrFromPaise(totals.totalPostedReceiptsPaise, { showDecimals: true }))}</td>
          </tr>
        </tbody>
      </table>

      <div class="footer">
        <div>
          <div>Mahallu Fund Official Member Statement</div>
          <div>${escapeHtml(org.mahalluNameEn)}</div>
        </div>
        ${buildSignatoryBlockHtml(org, lang)}
      </div>
    </div>
  </div>`;

  return baseDocumentHtml(`Member Ledger - ${member.nameEn}`, body, false);
}

export function buildPdfHtml<T extends PdfExportType>(
  type: T,
  payload: PdfPayloadMap[T],
  lang: PdfLang = "bilingual",
): string {
  switch (type) {
    case "receipt":
      return buildReceiptHtml(payload as ReceiptExportData, lang);
    case "cashbook":
      return buildCashbookHtml(payload as CashbookPdfPayload, lang);
    case "dues":
      return buildDuesHtml(payload as DuesPdfPayload, lang);
    case "member":
      return buildMemberLedgerHtml(payload as MemberLedgerExportData, lang);
  }
}

let cachedBrowserPromise: Promise<Browser> | null = null;

async function getPdfBrowser(): Promise<Browser> {
  if (cachedBrowserPromise) {
    const existing = await cachedBrowserPromise.catch(() => null);
    if (existing && existing.isConnected()) {
      return existing;
    }
    cachedBrowserPromise = null;
  }

  const { executablePath, args } = await resolveChromiumLaunchConfig();
  cachedBrowserPromise = chromium.launch({
    executablePath,
    headless: true,
    args,
  });

  try {
    return await cachedBrowserPromise;
  } catch (error) {
    cachedBrowserPromise = null;
    throw error;
  }
}

export async function closePdfBrowser(): Promise<void> {
  if (!cachedBrowserPromise) return;
  const browser = await cachedBrowserPromise.catch(() => null);
  cachedBrowserPromise = null;
  if (browser && browser.isConnected()) {
    await Promise.race([
      browser.close().catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
    ]);
  }
}

/**
 * Renders a HarfBuzz-shaped Unicode Malayalam + Latin PDF binary offline using
 * `playwright-core` + local Chromium/Edge, returning both the PDF `Buffer` and
 * browser font/layout verification diagnostics.
 */
export async function renderPdfWithDiagnostics<T extends PdfExportType>(
  type: T,
  payload: PdfPayloadMap[T],
  lang: PdfLang = "bilingual",
): Promise<PdfRenderDiagnostics> {
  const html = buildPdfHtml(type, payload, lang);
  const isA5 = type === "receipt";

  for (let attempt = 0; attempt < 2; attempt++) {
    let browser: Browser;
    try {
      browser = await getPdfBrowser();
    } catch (err) {
      if (attempt === 0) {
        cachedBrowserPromise = null;
        continue;
      }
      throw err;
    }

    let context: Awaited<ReturnType<Browser["newContext"]>> | null = null;
    try {
      // Enforce 100% offline rendering natively in Chromium (zero CDP interception overhead on inline Base64 fonts)
      context = await browser.newContext({
        offline: true,
        javaScriptEnabled: true,
        bypassCSP: true,
      });

      const page = await context.newPage();
      await page.setContent(html, { waitUntil: "domcontentloaded" });

      const metrics = await page.evaluate(async () => {
        await document.fonts.ready;
        const loadedFamilies = Array.from(
          new Set(
            Array.from(document.fonts)
              .filter((face) => face.status === "loaded")
              .map((face) => face.family.replace(/^['"]|['"]$/g, "")),
          ),
        );
        const mlEl = document.querySelector("[data-ml-sample], .ml");
        const rect = mlEl ? mlEl.getBoundingClientRect() : null;
        return {
          loadedFamilies,
          malayalamBoundingBox: rect
            ? { width: rect.width, height: rect.height }
            : null,
        };
      });

      const pdfBytes = await page.pdf({
        format: isA5 ? "A5" : "A4",
        printBackground: true,
        preferCSSPageSize: false,
        margin: isA5
          ? { top: "8mm", right: "8mm", bottom: "8mm", left: "8mm" }
          : { top: "10mm", right: "10mm", bottom: "12mm", left: "10mm" },
      });

      return {
        buffer: Buffer.from(pdfBytes),
        loadedFontFamilies: metrics.loadedFamilies,
        malayalamBoundingBox: metrics.malayalamBoundingBox,
      };
    } catch (err) {
      if (attempt === 0) {
        // Recover automatically if a cached serverless browser instance disconnected
        await closePdfBrowser();
        continue;
      }
      throw err;
    } finally {
      if (context) {
        await context.close().catch(() => undefined);
      }
    }
  }

  throw new PdfRendererUnavailableError(
    "Unable to initialize headless PDF renderer.",
  );
}

/**
 * Generates an offline, HarfBuzz-shaped Unicode Malayalam PDF `Buffer`.
 */
export async function renderPdfBuffer<T extends PdfExportType>(
  type: T,
  payload: PdfPayloadMap[T],
  lang: PdfLang = "bilingual",
): Promise<Buffer> {
  const result = await renderPdfWithDiagnostics(type, payload, lang);
  return result.buffer;
}
