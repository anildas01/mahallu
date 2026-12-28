"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AppLocale } from "@/lib/i18n";

export type AppTheme = "light" | "dark";

const LOCALE_KEY = "mahallu_locale";
const THEME_KEY = "mahallu_theme";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

interface PreferencesState {
  locale: AppLocale;
  theme: AppTheme;
}

const DEFAULT_STATE: PreferencesState = {
  locale: "en",
  theme: "light",
};

let cachedState: PreferencesState | null = null;
const listeners = new Set<() => void>();

function readCookieValue(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

function readStoredLocale(): AppLocale {
  try {
    const fromLs = window.localStorage.getItem(LOCALE_KEY);
    if (fromLs === "ml" || fromLs === "en") {
      return fromLs;
    }
  } catch {
    // Ignore storage access errors
  }
  const fromCookie = readCookieValue(LOCALE_KEY);
  return fromCookie === "ml" ? "ml" : "en";
}

function readStoredTheme(): AppTheme {
  try {
    const fromLs = window.localStorage.getItem(THEME_KEY);
    if (fromLs === "dark" || fromLs === "light") {
      return fromLs;
    }
  } catch {
    // Ignore storage access errors
  }
  const fromCookie = readCookieValue(THEME_KEY);
  if (fromCookie === "dark" || fromCookie === "light") {
    return fromCookie;
  }
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function getClientSnapshot(): PreferencesState {
  if (cachedState === null) {
    cachedState = {
      locale: readStoredLocale(),
      theme: readStoredTheme(),
    };
  }
  return cachedState;
}

function getServerSnapshot(): PreferencesState {
  return DEFAULT_STATE;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_KEY || event.key === THEME_KEY) {
      cachedState = {
        locale: readStoredLocale(),
        theme: readStoredTheme(),
      };
      callback();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

function persistPreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore quota/privacy errors
  }
  try {
    document.cookie = `${key}=${encodeURIComponent(value)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  } catch {
    // Ignore cookie errors
  }
}

function updateStore(next: PreferencesState): void {
  cachedState = next;
  for (const listener of listeners) {
    listener();
  }
}

function applyDocumentPreferences(state: PreferencesState): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.lang = state.locale;
  root.classList.toggle("lang-ml", state.locale === "ml");
  root.classList.toggle("dark", state.theme === "dark");
}

function subscribeMounted(): () => void {
  return () => {};
}

export interface PreferencesContextValue {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  toggleLocale: () => void;
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
  mounted: boolean;
}

const FALLBACK_CONTEXT: PreferencesContextValue = {
  locale: "en",
  setLocale: () => {},
  toggleLocale: () => {},
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
  mounted: false,
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
  const mounted = useSyncExternalStore(
    subscribeMounted,
    () => true,
    () => false,
  );

  useEffect(() => {
    applyDocumentPreferences(state);
  }, [state]);

  const setLocale = useCallback((nextLocale: AppLocale) => {
    const current = getClientSnapshot();
    const next: PreferencesState = {
      locale: nextLocale === "ml" ? "ml" : "en",
      theme: current.theme,
    };
    persistPreference(LOCALE_KEY, next.locale);
    applyDocumentPreferences(next);
    updateStore(next);
  }, []);

  const toggleLocale = useCallback(() => {
    const current = getClientSnapshot();
    const nextLocale: AppLocale = current.locale === "en" ? "ml" : "en";
    const next: PreferencesState = {
      locale: nextLocale,
      theme: current.theme,
    };
    persistPreference(LOCALE_KEY, next.locale);
    applyDocumentPreferences(next);
    updateStore(next);
  }, []);

  const setTheme = useCallback((nextTheme: AppTheme) => {
    const current = getClientSnapshot();
    const next: PreferencesState = {
      locale: current.locale,
      theme: nextTheme === "dark" ? "dark" : "light",
    };
    persistPreference(THEME_KEY, next.theme);
    applyDocumentPreferences(next);
    updateStore(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getClientSnapshot();
    const nextTheme: AppTheme = current.theme === "light" ? "dark" : "light";
    const next: PreferencesState = {
      locale: current.locale,
      theme: nextTheme,
    };
    persistPreference(THEME_KEY, next.theme);
    applyDocumentPreferences(next);
    updateStore(next);
  }, []);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      locale: state.locale,
      setLocale,
      toggleLocale,
      theme: state.theme,
      setTheme,
      toggleTheme,
      mounted,
    }),
    [state.locale, state.theme, setLocale, toggleLocale, setTheme, toggleTheme, mounted],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

/**
 * Accesses active bilingual locale (`"en" | "ml"`) and Light/Dark theme state.
 * Safely falls back to default English/Light values if rendered outside a
 * `PreferencesProvider` (e.g. isolated unit tests).
 */
export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  return ctx ?? FALLBACK_CONTEXT;
}
