"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { t } from "@/lib/i18n";

function subscribeOnline(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

export function OfflineBanner() {
  const { locale } = usePreferences();
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    let wasOffline = typeof navigator !== "undefined" && !navigator.onLine;
    let timer: number | undefined;

    function handleOffline() {
      wasOffline = true;
      setShowReconnected(false);
    }

    function handleOnline() {
      if (wasOffline) {
        wasOffline = false;
        setShowReconnected(true);
        if (timer) {
          window.clearTimeout(timer);
        }
        timer = window.setTimeout(() => {
          setShowReconnected(false);
        }, 3200);
      }
    }

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (timer) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  if (isOnline && !showReconnected) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={
        isOnline
          ? "fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-2 bg-success px-4 py-2 text-center text-xs font-semibold text-success-foreground shadow-md print:hidden"
          : "fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-2 bg-warning px-4 py-2 text-center text-xs font-semibold text-warning-foreground shadow-md print:hidden"
      }
    >
      {isOnline ? (
        <>
          <Wifi className="size-4 shrink-0" aria-hidden="true" />
          <span>{t(locale, "offline.reconnected")}</span>
        </>
      ) : (
        <>
          <WifiOff
            className="motion-pulse-subtle size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{t(locale, "offline.banner")}</span>
        </>
      )}
    </div>
  );
}
