"use client";

import { toast } from "sonner";

/**
 * Triggers a clean browser download for any `Blob` and releases its Object URL.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, "_") || "download";
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeName;
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4_000);
}

function parseFilenameFromDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;\n]+)/i.exec(header);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // Fall through to ASCII filename match
    }
  }
  const asciiMatch = /filename="?([^";\n]+)"?/i.exec(header);
  if (asciiMatch && asciiMatch[1]) {
    return asciiMatch[1].trim();
  }
  return fallback;
}

export interface DownloadPdfOptions {
  url: string;
  fallbackFilename?: string;
  onUnavailableFallbackPrint?: () => void;
}

/**
 * Authenticated, error-safe PDF download helper for desktop, mobile, and PWA.
 * Fetches with `credentials: "include"`, verifies HTTP 200 + `application/pdf`,
 * triggers `<a download>`, and surfaces actionable toast errors on failure.
 */
export async function downloadPdfFile({
  url,
  fallbackFilename = "mahallu-document.pdf",
  onUnavailableFallbackPrint,
}: DownloadPdfOptions): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: {
        Accept: "application/pdf, application/json",
      },
    });

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

    if (!response.ok || !contentType.includes("application/pdf")) {
      let message = "Unable to generate PDF right now.";
      if (contentType.includes("application/json")) {
        try {
          const payload = (await response.json()) as {
            error?: { message?: string };
          };
          if (payload?.error?.message) {
            message = payload.error.message;
          }
        } catch {
          // Keep sanitized fallback message
        }
      } else if (response.status === 401) {
        message = "Your session has expired. Please sign in again.";
      } else if (response.status === 403) {
        message = "You do not have permission to download this PDF.";
      } else if (response.status === 503) {
        message =
          "PDF renderer is temporarily unavailable. Use Print / Save as PDF instead.";
      }

      toast.error(message, {
        action: onUnavailableFallbackPrint
          ? {
              label: "Print / Save PDF",
              onClick: onUnavailableFallbackPrint,
            }
          : undefined,
      });
      return false;
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength < 64) {
      toast.error("Received an empty PDF document. Please try again.");
      return false;
    }

    const filename = parseFilenameFromDisposition(
      response.headers.get("content-disposition"),
      fallbackFilename,
    );
    const pdfBlob = new Blob([arrayBuffer], { type: "application/pdf" });
    triggerBlobDownload(pdfBlob, filename);
    return true;
  } catch {
    toast.error(
      "Network error while downloading PDF. Check your connection or use Print / Save as PDF.",
      {
        action: onUnavailableFallbackPrint
          ? {
              label: "Print / Save PDF",
              onClick: onUnavailableFallbackPrint,
            }
          : undefined,
      },
    );
    return false;
  }
}

/**
 * Authenticated Excel / CSV file download helper (same safety guarantees).
 */
export async function downloadExportFile(
  url: string,
  fallbackFilename: string,
): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!response.ok || contentType.includes("application/json")) {
      let message = "Unable to export file right now.";
      try {
        const payload = (await response.json()) as {
          error?: { message?: string };
        };
        if (payload?.error?.message) {
          message = payload.error.message;
        }
      } catch {
        // Keep fallback
      }
      toast.error(message);
      return false;
    }

    const blob = await response.blob();
    const filename = parseFilenameFromDisposition(
      response.headers.get("content-disposition"),
      fallbackFilename,
    );
    triggerBlobDownload(blob, filename);
    return true;
  } catch {
    toast.error("Network error while downloading file. Please try again.");
    return false;
  }
}
