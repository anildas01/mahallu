"use client";

import { useState } from "react";
import { Download, PlusSquare, Share } from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { usePwaInstall } from "@/components/providers/PwaInstallProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface InstallAppButtonProps {
  variant?: "sidebar" | "mobile-menu" | "compact";
  className?: string;
}

export function InstallAppButton({
  variant = "sidebar",
  className,
}: InstallAppButtonProps) {
  const { locale } = usePreferences();
  const { isStandalone, canNativeInstall, isIos, promptNativeInstall } =
    usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  // Auto-hide completely when already running as an installed standalone PWA
  if (isStandalone) {
    return null;
  }

  const label = locale === "ml" ? "ആപ്പ് ഇൻസ്റ്റാൾ ചെയ്യുക" : "Install App";

  async function handleClick() {
    if (canNativeInstall) {
      await promptNativeInstall();
      return;
    }
    setGuideOpen(true);
  }

  return (
    <>
      {variant === "compact" ? (
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => void handleClick()}
          aria-label={label}
          title={label}
          className={cn("size-9", className)}
        >
          <Download className="size-4 text-primary" aria-hidden="true" />
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleClick()}
          className={cn(
            "w-full justify-start gap-2 border-emerald-200/80 bg-emerald-50/50 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70",
            variant === "mobile-menu" && "min-h-11 justify-center text-sm",
            className,
          )}
        >
          <Download className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate font-medium">{label}</span>
        </Button>
      )}

      {/* Clean 2-Step Install Popover for iOS Safari & Non-Prompt Browsers */}
      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {isIos
                ? locale === "ml"
                  ? "സഫാരിയിൽ ഹോം സ്ക്രീനിലേക്ക് ചേർക്കാൻ ഈ 2 ഘട്ടങ്ങൾ പിന്തുടരുക."
                  : "Follow these 2 steps in Safari to add Mahallu Fund to your home screen."
                : locale === "ml"
                  ? "നിങ്ങളുടെ ബ്രൗസർ മെനുവിൽ നിന്ന് ആപ്പ് ഇൻസ്റ്റാൾ ചെയ്യാം."
                  : "Install Mahallu Fund directly from your browser address bar or menu."}
            </DialogDescription>
          </DialogHeader>

          {isIos ? (
            <ol className="space-y-3 py-1 text-sm text-foreground">
              <li className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Share className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-medium">
                    {locale === "ml"
                      ? "1. Share ബട്ടൺ ടാപ്പ് ചെയ്യുക"
                      : "1. Tap Share"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {locale === "ml"
                      ? "സഫാരി ടൂൾബാറിലെ Share ഐക്കൺ അമർത്തുക."
                      : "Tap the Share icon in your Safari toolbar."}
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <PlusSquare className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-medium">
                    {locale === "ml"
                      ? "2. Add to Home Screen തിരഞ്ഞെടുക്കുക"
                      : "2. Add to Home Screen"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {locale === "ml"
                      ? "താഴേക്ക് സ്ക്രോൾ ചെയ്ത് Add to Home Screen ടാപ്പ് ചെയ്യുക."
                      : "Scroll down and tap Add to Home Screen, then tap Add."}
                  </p>
                </div>
              </li>
            </ol>
          ) : (
            <ol className="space-y-2.5 py-1 text-sm text-foreground">
              <li className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="font-medium">
                  {locale === "ml"
                    ? "1. ബ്രൗസർ മെനു തുറക്കുക"
                    : "1. Open browser menu"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {locale === "ml"
                    ? "അഡ്രസ് ബാറിലെ ഇൻസ്റ്റാൾ ഐക്കൺ അല്ലെങ്കിൽ മെനു ക്ലിക്ക് ചെയ്യുക."
                    : "Click the install icon in the address bar or open your browser menu."}
                </p>
              </li>
              <li className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="font-medium">
                  {locale === "ml"
                    ? "2. Install Mahallu Fund തിരഞ്ഞെടുക്കുക"
                    : "2. Select Install Mahallu Fund"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {locale === "ml"
                    ? "ആപ്പ് നിങ്ങളുടെ ഉപകരണത്തിൽ ഉടൻ ലഭ്യമാകും."
                    : "Confirm installation to launch Mahallu Fund like a native app."}
                </p>
              </li>
            </ol>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
