"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaInstallContextValue {
  isStandalone: boolean;
  canNativeInstall: boolean;
  isIos: boolean;
  promptNativeInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
}

const DEFAULT_VALUE: PwaInstallContextValue = {
  isStandalone: false,
  canNativeInstall: false,
  isIos: false,
  promptNativeInstall: async () => "unavailable",
};

const PwaInstallContext = createContext<PwaInstallContextValue>(DEFAULT_VALUE);

function getStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    nav.standalone === true
  );
}

function subscribeStandalone(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia?.("(display-mode: standalone)");
  mql?.addEventListener?.("change", callback);
  window.addEventListener("appinstalled", callback);
  return () => {
    mql?.removeEventListener?.("change", callback);
    window.removeEventListener("appinstalled", callback);
  };
}

function getIosSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent || "");
}

function subscribeNoop(): () => void {
  return () => {};
}

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installedManually, setInstalledManually] = useState(false);

  const detectedStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    () => false,
  );
  const isIos = useSyncExternalStore(
    subscribeNoop,
    getIosSnapshot,
    () => false,
  );

  useEffect(() => {
    // Register minimal Service Worker so Chrome/Edge/Android fire beforeinstallprompt
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore if blocked by browser privacy settings
      });
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setInstalledManually(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const promptNativeInstall = useCallback(async () => {
    if (!deferredPrompt) {
      return "unavailable" as const;
    }
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") {
        setInstalledManually(true);
      }
      return choice.outcome;
    } catch {
      return "dismissed" as const;
    }
  }, [deferredPrompt]);

  const isStandalone = detectedStandalone || installedManually;

  const value = useMemo<PwaInstallContextValue>(
    () => ({
      isStandalone,
      canNativeInstall: deferredPrompt !== null,
      isIos,
      promptNativeInstall,
    }),
    [isStandalone, deferredPrompt, isIos, promptNativeInstall],
  );

  return (
    <PwaInstallContext.Provider value={value}>
      {children}
    </PwaInstallContext.Provider>
  );
}

export function usePwaInstall(): PwaInstallContextValue {
  return useContext(PwaInstallContext);
}
