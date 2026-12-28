import * as QRCode from "qrcode";
import {
  buildUpiPayUri,
  type BuildUpiPayUriParams,
} from "@/lib/ledger-validation";

export interface UpiQrRenderOptions {
  width?: number;
  margin?: number;
  darkColor?: string;
  lightColor?: string;
}

const DEFAULT_QR_WIDTH = 220;
const DEFAULT_QR_MARGIN = 1;

function assertValidUpiUri(uri: string): string {
  const trimmed = uri.trim();
  if (!trimmed.startsWith("upi://pay?")) {
    throw new Error("UPI QR generator only accepts valid upi://pay URIs.");
  }
  return trimmed;
}

/**
 * Generates a crisp standalone SVG markup string for an NPCI `upi://pay` URI.
 * Works identically in Node.js (Vitest/SSR) and browser environments.
 */
export async function generateUpiQrSvg(
  upiUri: string,
  opts: UpiQrRenderOptions = {},
): Promise<string> {
  const safeUri = assertValidUpiUri(upiUri);
  return QRCode.toString(safeUri, {
    type: "svg",
    margin: opts.margin ?? DEFAULT_QR_MARGIN,
    width: opts.width ?? DEFAULT_QR_WIDTH,
    errorCorrectionLevel: "M",
    color: {
      dark: opts.darkColor ?? "#064e3b",
      light: opts.lightColor ?? "#ffffff",
    },
  });
}

/**
 * Generates a CSP-safe (`img-src 'self' data: blob:`) data URL image for an NPCI `upi://pay` URI.
 * Defaults to PNG DataURL; falls back to UTF-8 SVG DataURL if canvas is unavailable.
 */
export async function generateUpiQrDataUrl(
  upiUri: string,
  opts: UpiQrRenderOptions = {},
): Promise<string> {
  const safeUri = assertValidUpiUri(upiUri);
  try {
    return await QRCode.toDataURL(safeUri, {
      margin: opts.margin ?? DEFAULT_QR_MARGIN,
      width: opts.width ?? DEFAULT_QR_WIDTH,
      errorCorrectionLevel: "M",
      color: {
        dark: opts.darkColor ?? "#064e3b",
        light: opts.lightColor ?? "#ffffff",
      },
    });
  } catch {
    const svg = await generateUpiQrSvg(safeUri, opts);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
}

export interface UpiQrPayload {
  uri: string;
  svg: string;
  dataUrl: string;
}

/**
 * Convenience helper that builds a validated `upi://pay` URI and generates both
 * its SVG markup and image DataURL. Returns `null` when VPA is absent or invalid.
 */
export async function generateUpiQrPayload(
  params: BuildUpiPayUriParams,
  opts: UpiQrRenderOptions = {},
): Promise<UpiQrPayload | null> {
  const uri = buildUpiPayUri(params);
  if (!uri) {
    return null;
  }

  const [svg, dataUrl] = await Promise.all([
    generateUpiQrSvg(uri, opts),
    generateUpiQrDataUrl(uri, opts),
  ]);

  return { uri, svg, dataUrl };
}
