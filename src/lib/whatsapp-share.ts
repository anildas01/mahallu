"use client";

import { toast } from "sonner";
import { triggerBlobDownload } from "@/lib/download-file";
import { formatRupeesIn } from "@/lib/i18n";
import {
  generateReceiptPng,
  type ReceiptImageLang,
} from "@/lib/receipt-image";
import type { ReceiptExportData } from "@/lib/reporting-engine";

export interface ShareReceiptWhatsAppOptions {
  receipt: ReceiptExportData;
  lang: ReceiptImageLang;
  whatsAppUrl?: string | null;
  hasWhatsAppConsent?: boolean;
}

function buildShortWhatsAppCaption(
  receipt: ReceiptExportData,
  lang: ReceiptImageLang,
): string {
  const receiptDisplay =
    receipt.receiptNo !== null ? `#${receipt.receiptNo}` : `#${receipt.id}`;
  const amount = formatRupeesIn(receipt.totalAmountPaise, true);

  if (lang === "ml") {
    return `${receipt.organization.mahalluNameMl} — ഔദ്യോഗിക രസീത് ${receiptDisplay}\nഅംഗം: ${receipt.member.nameMl ?? receipt.member.nameEn}\nതുക: ${amount}\nതീയതി: ${receipt.paidDate}`;
  }
  return `${receipt.organization.mahalluNameEn} — Official Receipt ${receiptDisplay}\nMember: ${receipt.member.nameEn}\nAmount: ${amount}\nDate: ${receipt.paidDate}`;
}

/**
 * Downloads a crisp 2x PNG image of the Official Receipt.
 */
export async function downloadReceiptPngImage(
  receipt: ReceiptExportData,
  lang: ReceiptImageLang,
): Promise<boolean> {
  try {
    const { blob, filename } = await generateReceiptPng(receipt, lang);
    triggerBlobDownload(blob, filename);
    return true;
  } catch {
    toast.error("Unable to generate receipt image right now.");
    return false;
  }
}

/**
 * Shares the actual Official Receipt PNG image via WhatsApp:
 * - Mobile (Android/iOS Web Share API Level 2): shares the PNG `File` directly
 *   so WhatsApp attaches the real receipt image.
 * - Desktop fallback: downloads the PNG + copies PNG to clipboard (where
 *   supported) + opens `wa.me/91<phone>` (`noopener,noreferrer`, consent-checked,
 *   zero internal URLs) with a concise guidance toast.
 */
export async function shareReceiptOnWhatsApp({
  receipt,
  lang,
  whatsAppUrl,
  hasWhatsAppConsent = true,
}: ShareReceiptWhatsAppOptions): Promise<void> {
  const { blob, file, filename } = await generateReceiptPng(receipt, lang);
  const receiptDisplay =
    receipt.receiptNo !== null ? `#${receipt.receiptNo}` : `#${receipt.id}`;
  const title = `Receipt ${receiptDisplay} — ${receipt.organization.mahalluNameEn}`;
  const caption = buildShortWhatsAppCaption(receipt, lang);

  // 1. Mobile (Android / iOS) Web Share API Level 2 with real PNG File attachment.
  //    Desktop Windows/macOS browsers use WhatsApp Web/Desktop via download + clipboard + wa.me.
  const isMobileDevice =
    typeof navigator !== "undefined" &&
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || "");

  if (
    isMobileDevice &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function"
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title,
          text: caption,
        });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        // User closed the native share sheet intentionally.
        return;
      }
      // Fall through cleanly to desktop download + clipboard + wa.me fallback
    }
  }

  // 2. Desktop fallback: auto-download PNG + copy image to clipboard + open wa.me
  triggerBlobDownload(blob, filename);

  let copiedToClipboard = false;
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      copiedToClipboard = true;
    } catch {
      copiedToClipboard = false;
    }
  }

  if (hasWhatsAppConsent && whatsAppUrl && whatsAppUrl.startsWith("https://wa.me/")) {
    window.open(whatsAppUrl, "_blank", "noopener,noreferrer");
  }

  toast.success(
    copiedToClipboard
      ? "Receipt image downloaded & copied — paste (Ctrl+V) or attach it in WhatsApp."
      : "Receipt image downloaded — attach it in WhatsApp.",
  );
}
