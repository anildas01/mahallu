"use client";

import { useState, type ComponentProps } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadPdfFile } from "@/lib/download-file";

interface ExportPdfButtonProps
  extends Omit<ComponentProps<typeof Button>, "onClick" | "asChild"> {
  href: string;
  filename?: string;
  label?: string;
  iconOnly?: boolean;
  onPrintFallback?: () => void;
}

/**
 * Drop-in authenticated PDF download button with loading spinner,
 * Blob download trigger, and error toast with optional Print fallback.
 */
export function ExportPdfButton({
  href,
  filename,
  label = "Download PDF",
  iconOnly = false,
  onPrintFallback,
  disabled,
  children,
  ...buttonProps
}: ExportPdfButtonProps) {
  const [downloading, setDownloading] = useState(false);

  async function handleClick() {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadPdfFile({
        url: href,
        fallbackFilename: filename,
        onUnavailableFallbackPrint: onPrintFallback,
      });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Button
      type="button"
      onClick={handleClick}
      disabled={disabled || downloading}
      aria-busy={downloading}
      {...buttonProps}
    >
      {downloading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <Download className="size-4" aria-hidden="true" />
      )}
      {!iconOnly && <span>{children ?? label}</span>}
    </Button>
  );
}
