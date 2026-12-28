"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  AlertCircle,
  Home,
  Loader2,
  ReceiptText,
  Search,
  User,
  X,
} from "lucide-react";
import {
  globalSearchAction,
  type GlobalSearchResult,
} from "@/actions/search.actions";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { formatRupeesIn, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface CommandSearchDialogProps {
  className?: string;
}

const EMPTY_RESULTS: GlobalSearchResult = {
  households: [],
  members: [],
  receipts: [],
};

export function CommandSearchDialog({ className }: CommandSearchDialogProps) {
  const { locale } = usePreferences();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResult>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqSeqRef = useRef(0);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 250ms debounced server search
  useEffect(() => {
    if (!open) {
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    const seq = ++reqSeqRef.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await globalSearchAction({ query: trimmed });
        if (seq !== reqSeqRef.current) {
          return;
        }
        if (!res.ok) {
          setErrorMsg(res.error.message || t(locale, "search.error"));
          setResults(EMPTY_RESULTS);
        } else {
          setResults(res.data);
        }
        setHasSearched(true);
      } catch {
        if (seq === reqSeqRef.current) {
          setErrorMsg(t(locale, "search.error"));
          setResults(EMPTY_RESULTS);
          setHasSearched(true);
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, query, locale]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      reqSeqRef.current += 1;
      setQuery("");
      setResults(EMPTY_RESULTS);
      setErrorMsg(null);
      setLoading(false);
      setHasSearched(false);
    }
  }

  function handleQueryChange(value: string) {
    setQuery(value);
    if (!value.trim()) {
      reqSeqRef.current += 1;
      setResults(EMPTY_RESULTS);
      setErrorMsg(null);
      setLoading(false);
      setHasSearched(false);
    }
  }

  const totalResults =
    results.households.length +
    results.members.length +
    results.receipts.length;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <button
        type="button"
        onClick={() => handleOpenChange(true)}
        aria-label={t(locale, "search.title")}
        className={cn(
          "inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-muted/45 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/85 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-w-44 sm:justify-between sm:px-3",
          className,
        )}
      >
        <span className="inline-flex items-center gap-2">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="hidden truncate sm:inline">
            {t(locale, "search.trigger")}
          </span>
        </span>
        <kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground shadow-2xs sm:inline-block">
          ⌘K
        </kbd>
      </button>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] transition-opacity duration-150" />
        <DialogPrimitive.Content
          aria-describedby="cmd-search-hint"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="motion-sheet fixed top-4 left-1/2 z-50 flex max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl outline-none sm:top-20"
        >
          <DialogPrimitive.Title className="sr-only">
            {t(locale, "search.title")}
          </DialogPrimitive.Title>

          {/* Search Input Bar */}
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
            <Search
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              maxLength={80}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder={t(locale, "search.placeholder")}
              aria-label={t(locale, "search.placeholder")}
              className="min-h-10 w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {loading && (
              <Loader2
                className="size-4 shrink-0 animate-spin text-primary"
                aria-label={t(locale, "search.searching")}
              />
            )}
            <DialogPrimitive.Close
              aria-label={t(locale, "common.close")}
              className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X className="size-4" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          {/* Results Area */}
          <div className="flex-1 space-y-4 overflow-y-auto px-3 py-3 sm:px-4">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMsg}</span>
              </div>
            )}

            {!query.trim() && (
              <p
                id="cmd-search-hint"
                className="py-6 text-center text-sm text-muted-foreground"
              >
                {t(locale, "search.hint")}
              </p>
            )}

            {query.trim() && loading && !hasSearched && (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2
                  className="size-4 animate-spin text-primary"
                  aria-hidden="true"
                />
                <span>{t(locale, "search.searching")}</span>
              </div>
            )}

            {query.trim() && !loading && hasSearched && !errorMsg && totalResults === 0 && (
              <p
                id="cmd-search-hint"
                className="py-8 text-center text-sm text-muted-foreground"
              >
                {t(locale, "search.noResults")}
              </p>
            )}

            {results.households.length > 0 && (
              <section aria-label={t(locale, "search.households")} className="space-y-1">
                <h3 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "search.households")}
                </h3>
                <ul className="space-y-1">
                  {results.households.map((h) => (
                    <li key={h.id}>
                      <Link
                        href={`/members?query=${encodeURIComponent(h.houseNameEn)}`}
                        onClick={() => handleOpenChange(false)}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                            <Home className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {locale === "ml" && h.houseNameMl
                                ? h.houseNameMl
                                : h.houseNameEn}
                            </p>
                            {locale === "en" && h.houseNameMl && (
                              <p className="lang-ml truncate text-xs text-muted-foreground">
                                {h.houseNameMl}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {h.wardNo ? `${t(locale, "common.ward")} ${h.wardNo}` : ""}
                          {h.houseNo ? ` #${h.houseNo}` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.members.length > 0 && (
              <section aria-label={t(locale, "search.members")} className="space-y-1">
                <h3 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "search.members")}
                </h3>
                <ul className="space-y-1">
                  {results.members.map((m) => (
                    <li key={m.id}>
                      <Link
                        href={`/members/${m.id}`}
                        onClick={() => handleOpenChange(false)}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                            <User className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {locale === "ml" && m.nameMl ? m.nameMl : m.nameEn}
                              {m.memberCode && (
                                <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">
                                  ({m.memberCode})
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {m.houseNameEn}
                              {m.phoneMasked ? ` · ${m.phoneMasked}` : ""}
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          {m.status}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results.receipts.length > 0 && (
              <section aria-label={t(locale, "search.receipts")} className="space-y-1">
                <h3 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(locale, "search.receipts")}
                </h3>
                <ul className="space-y-1">
                  {results.receipts.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/collections?receiptId=${r.id}`}
                        onClick={() => handleOpenChange(false)}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                            <ReceiptText className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground tabular-nums">
                              {t(locale, "search.receiptPrefix")} #{r.receiptNo ?? "—"} ·{" "}
                              {locale === "ml" && r.memberNameMl
                                ? r.memberNameMl
                                : r.memberNameEn}
                            </p>
                            <p className="truncate text-xs text-muted-foreground tabular-nums">
                              {r.paidDate} · {t(locale, `payment.${r.paymentMethod}`)}
                              {r.utrReference ? ` · ${r.utrReference}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5">
                          <span
                            className={cn(
                              "text-xs font-bold tabular-nums",
                              r.status === "VOIDED"
                                ? "text-muted-foreground line-through"
                                : "text-success",
                            )}
                          >
                            {formatRupeesIn(r.totalAmountPaise)}
                          </span>
                          <Badge
                            variant={r.status === "POSTED" ? "success" : "destructive"}
                            className="text-[10px]"
                          >
                            {r.status}
                          </Badge>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            <span>{t(locale, "search.escHint")}</span>
            <span className="tabular-nums">⌘K / Ctrl+K</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
