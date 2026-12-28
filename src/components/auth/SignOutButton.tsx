"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface SignOutButtonProps {
  compact?: boolean;
  className?: string;
}

export function SignOutButton({
  compact = false,
  className,
}: SignOutButtonProps) {
  const router = useRouter();
  const { locale } = usePreferences();
  const [isPending, setIsPending] = useState(false);

  async function handleSignOut() {
    setIsPending(true);
    try {
      await authClient.signOut();
      toast.success(
        locale === "ml" ? "സുരക്ഷിതമായി ലോഗ് ഔട്ട് ചെയ്തു." : "Signed out.",
      );
      router.replace("/login");
      router.refresh();
    } catch {
      toast.error(
        locale === "ml"
          ? "ലോഗ് ഔട്ട് ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക."
          : "Sign out failed. Please try again.",
      );
      setIsPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant={compact ? "ghost" : "outline"}
      size={compact ? "icon" : "sm"}
      onClick={handleSignOut}
      disabled={isPending}
      aria-busy={isPending}
      aria-label={t(locale, "common.signOut")}
      title={t(locale, "common.signOut")}
      className={cn(
        compact &&
          "size-9 text-muted-foreground hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/50 dark:hover:text-rose-300",
        className,
      )}
    >
      {isPending ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="size-4" aria-hidden="true" />
      )}
      {!compact && <span>{t(locale, "common.signOut")}</span>}
    </Button>
  );
}
