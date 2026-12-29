"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  ImageDown,
  Layers,
  Loader2,
  MessageCircle,
  Printer,
  ReceiptText,
  Search,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import {
  getReceiptDetailAction,
  listPendingForCollectionAction,
  listReceiptsAction,
  voidReceiptAction,
} from "@/actions/receipt.actions";
import { getReceiptForOfficialViewAction } from "@/actions/report.actions";
import { BatchCollectionDialog } from "@/components/collections/BatchCollectionDialog";
import { CollectorBottomDrawer } from "@/components/collections/CollectorBottomDrawer";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExportPdfButton } from "@/components/ui/ExportPdfButton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateIst } from "@/lib/dates";
import { formatRupeesIn, t } from "@/lib/i18n";
import {
  formatBillingPeriodLabel,
  LEDGER_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type CollectionOrgSettingsDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type LedgerStatusType,
  type PendingCollectionMemberDto,
  type ReceiptDetailDto,
  type ReceiptSummaryDto,
} from "@/lib/ledger-validation";
import type { Role } from "@/lib/rbac";
import {
  downloadReceiptPngImage,
  shareReceiptOnWhatsApp,
} from "@/lib/whatsapp-share";

interface CollectionsClientProps {
  actorRole: Role;
  actorName: string;
  canCollect: boolean;
  canBatch: boolean;
  canVoid: boolean;
  currentIstDate: string;
  initialPending: {
    items: PendingCollectionMemberDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    wards: string[];
    fundCategories: FundCategoryDto[];
    orgSettings: CollectionOrgSettingsDto;
  } | null;
  initialReceipts: {
    items: ReceiptSummaryDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

type CollectionsTab = "collect" | "register";

export function CollectionsClient({
  actorRole,
  canCollect,
  canBatch,
  canVoid,
  currentIstDate,
  initialPending,
  initialReceipts,
}: CollectionsClientProps) {
  const { locale } = usePreferences();
  const [activeTab, setActiveTab] = useState<CollectionsTab>(
    canCollect ? "collect" : "register",
  );

  // Collect Dues tab state
  const [pendingItems, setPendingItems] = useState<PendingCollectionMemberDto[]>(
    initialPending?.items ?? [],
  );
  const [pendingTotal, setPendingTotal] = useState(
    initialPending?.totalCount ?? 0,
  );
  const [pendingPage, setPendingPage] = useState(initialPending?.page ?? 1);
  const [pendingTotalPages, setPendingTotalPages] = useState(
    initialPending?.totalPages ?? 1,
  );
  const [wards] = useState<string[]>(initialPending?.wards ?? []);
  const [fundCategories] = useState<FundCategoryDto[]>(
    initialPending?.fundCategories ?? [],
  );
  const [orgSettings] = useState<CollectionOrgSettingsDto>(
    initialPending?.orgSettings ?? {
      mahalluNameEn: "Mahallu Jama-ath",
      mahalluNameMl: "മഹല്ല് ജമാഅത്ത്",
      receiptBookSize: 50,
      upiVpa: null,
      upiPayeeName: null,
    },
  );
  const [memberSearch, setMemberSearch] = useState("");
  const [wardFilter, setWardFilter] = useState<string>("ALL");
  const [onlyPending, setOnlyPending] = useState(false);
  const [loadingPending, setLoadingPending] = useState(false);

  // Collector Bottom Drawer & Batch Dialog state
  const [drawerMember, setDrawerMember] =
    useState<PendingCollectionMemberDto | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSessionCounter, setDrawerSessionCounter] = useState(0);
  const [batchOpen, setBatchOpen] = useState(false);

  // Receipt Register tab state
  const [receiptItems, setReceiptItems] = useState<ReceiptSummaryDto[]>(
    initialReceipts.items,
  );
  const [receiptTotal, setReceiptTotal] = useState(initialReceipts.totalCount);
  const [receiptPage, setReceiptPage] = useState(initialReceipts.page);
  const [receiptTotalPages, setReceiptTotalPages] = useState(
    initialReceipts.totalPages,
  );
  const [receiptQuery, setReceiptQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [methodFilter, setMethodFilter] = useState<string>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loadingReceipts, setLoadingReceipts] = useState(false);

  // Receipt Detail / Reprint modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [receiptDetail, setReceiptDetail] = useState<ReceiptDetailDto | null>(
    null,
  );

  // Void Receipt dialog state
  const [voidTarget, setVoidTarget] = useState<ReceiptSummaryDto | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  const firstPendingMount = useRef(true);
  const firstReceiptsMount = useRef(true);
  const openedDeepLinkRef = useRef(false);

  const fetchPending = useCallback(
    async (page: number, query: string, ward: string, pendingOnly: boolean) => {
      if (!canCollect) {
        return;
      }
      setLoadingPending(true);
      try {
        const res = await listPendingForCollectionAction({
          page,
          pageSize: 25,
          query: query.trim() || undefined,
          wardNo: ward === "ALL" ? undefined : ward,
          onlyPending: pendingOnly,
        });
        if (!res.ok) {
          toast.error(res.error.message);
          return;
        }
        setPendingItems(res.data.items);
        setPendingTotal(res.data.totalCount);
        setPendingPage(res.data.page);
        setPendingTotalPages(res.data.totalPages);
      } finally {
        setLoadingPending(false);
      }
    },
    [canCollect],
  );

  const fetchReceipts = useCallback(
    async (
      page: number,
      query: string,
      status: string,
      method: string,
      from: string,
      to: string,
    ) => {
      setLoadingReceipts(true);
      try {
        const res = await listReceiptsAction({
          page,
          pageSize: 25,
          query: query.trim() || undefined,
          status: status === "ALL" ? undefined : (status as LedgerStatusType),
          paymentMethod:
            method === "ALL" ? undefined : (method as LedgerPaymentMethod),
          fromDate: from || undefined,
          toDate: to || undefined,
        });
        if (!res.ok) {
          toast.error(res.error.message);
          return;
        }
        setReceiptItems(res.data.items);
        setReceiptTotal(res.data.totalCount);
        setReceiptPage(res.data.page);
        setReceiptTotalPages(res.data.totalPages);
      } finally {
        setLoadingReceipts(false);
      }
    },
    [],
  );

  const handleOpenReceiptDetail = useCallback(async (receiptId: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setReceiptDetail(null);
    try {
      const res = await getReceiptDetailAction(receiptId);
      if (!res.ok) {
        toast.error(res.error.message);
        setDetailOpen(false);
        return;
      }
      setReceiptDetail(res.data);
    } catch {
      toast.error("Unable to load receipt detail.");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  // Support deep link `/collections?receiptId=<id>` from Cmd+K Global Search
  useEffect(() => {
    if (openedDeepLinkRef.current) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const rawId = params.get("receiptId");
    if (!rawId) {
      return;
    }
    const parsedId = Number(rawId);
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
      return;
    }
    openedDeepLinkRef.current = true;
    const timer = window.setTimeout(() => {
      setActiveTab("register");
      void handleOpenReceiptDetail(parsedId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [handleOpenReceiptDetail]);

  // 300ms debounced member search/filter
  useEffect(() => {
    if (firstPendingMount.current) {
      firstPendingMount.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchPending(1, memberSearch, wardFilter, onlyPending);
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchPending, memberSearch, wardFilter, onlyPending]);

  // 300ms debounced receipt register filter
  useEffect(() => {
    if (firstReceiptsMount.current) {
      firstReceiptsMount.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchReceipts(
        1,
        receiptQuery,
        statusFilter,
        methodFilter,
        fromDate,
        toDate,
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [
    fetchReceipts,
    receiptQuery,
    statusFilter,
    methodFilter,
    fromDate,
    toDate,
  ]);

  function openDrawerForMember(member: PendingCollectionMemberDto) {
    setDrawerMember(member);
    setDrawerSessionCounter((c) => c + 1);
    setDrawerOpen(true);
  }

  async function handleConfirmVoid() {
    if (!voidTarget || voidSubmitting) {
      return;
    }
    setVoidError(null);
    setVoidSubmitting(true);
    try {
      const res = await voidReceiptAction({
        receiptId: voidTarget.id,
        voidReason,
      });
      if (!res.ok) {
        setVoidError(res.error.message);
        toast.error(res.error.message);
        return;
      }
      toast.success(
        `Receipt #${res.data.receiptNo ?? voidTarget.id} voided and logged in audit trail.`,
      );
      setVoidTarget(null);
      setVoidReason("");
      void fetchReceipts(
        receiptPage,
        receiptQuery,
        statusFilter,
        methodFilter,
        fromDate,
        toDate,
      );
      if (canCollect) {
        void fetchPending(pendingPage, memberSearch, wardFilter, onlyPending);
      }
    } catch {
      setVoidError("Unable to void receipt. Please try again.");
    } finally {
      setVoidSubmitting(false);
    }
  }

  return (
    <div className="motion-fade-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            {t(locale, "collections.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t(locale, "collections.subtitle")}
          </p>
        </div>

        {canBatch && (
          <Button
            type="button"
            variant="default"
            onClick={() => setBatchOpen(true)}
            className="w-full sm:w-auto"
          >
            <Layers className="size-4" aria-hidden="true" />
            <span>{t(locale, "collections.batchMode")}</span>
          </Button>
        )}
      </div>

      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="Collections workspace tabs"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {canCollect && (
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === "collect"}
            variant={activeTab === "collect" ? "default" : "outline"}
            onClick={() => setActiveTab("collect")}
          >
            <HandCoins className="size-4" aria-hidden="true" />
            <span>
              {t(locale, "collections.tabCollect")} ({pendingTotal})
            </span>
          </Button>
        )}
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "register"}
          variant={activeTab === "register" ? "default" : "outline"}
          onClick={() => setActiveTab("register")}
        >
          <ReceiptText className="size-4" aria-hidden="true" />
          <span>
            {t(locale, "collections.tabRegister")} ({receiptTotal})
          </span>
        </Button>
      </div>

      {/* TAB 1: COLLECT DUES (360PX MOBILE-FIRST) */}
      {activeTab === "collect" && canCollect && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Active Households &amp; Pending Monthly Vari
            </CardTitle>
            <CardDescription>
              Tap Collect on any household to open the quick mobile drawer with
              multi-month checklists, advance chips, and free UPI QR.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Filters */}
            <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder={t(locale, "collections.searchMembers")}
                  aria-label="Search households for collection"
                  className="pl-9"
                />
              </div>

              <Select value={wardFilter} onValueChange={setWardFilter}>
                <SelectTrigger aria-label="Filter by ward">
                  <SelectValue placeholder={t(locale, "common.allWards")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    {t(locale, "common.allWards")}
                  </SelectItem>
                  {wards.map((ward) => (
                    <SelectItem key={ward} value={ward}>
                      {t(locale, "common.ward")} {ward}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm">
                <Switch
                  checked={onlyPending}
                  onCheckedChange={setOnlyPending}
                  aria-label="Show only members with pending dues"
                />
                <span className="whitespace-nowrap">
                  {t(locale, "collections.pendingOnly")}
                </span>
              </label>
            </div>

            {loadingPending ? (
              <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                <Loader2
                  className="mr-2 size-4 animate-spin text-primary"
                  aria-hidden="true"
                />
                <span>{t(locale, "common.loading")}</span>
              </div>
            ) : pendingItems.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No matching active households found.
              </p>
            ) : (
              <>
                {/* Mobile 360px Cards */}
                <div className="space-y-2.5 md:hidden">
                  {pendingItems.map((m) => (
                    <div
                      key={m.memberId}
                      className="motion-card rounded-xl border border-border bg-card p-3.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-sm font-bold text-foreground">
                            {locale === "ml" && m.nameMl ? m.nameMl : m.nameEn}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {m.houseNameEn}
                            {m.wardNo ? ` · W${m.wardNo}` : ""}
                            {m.houseNo ? ` #${m.houseNo}` : ""}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          {m.totalPendingPaise > 0 ? (
                            <>
                              <p className="text-sm font-bold text-destructive tabular-nums">
                                {formatRupeesIn(m.totalPendingPaise)}
                              </p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                {m.pendingMonths.length} mo due
                              </p>
                            </>
                          ) : (
                            <Badge variant="success">
                              {t(locale, "collections.settled")}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                        <span className="truncate text-xs text-muted-foreground tabular-nums">
                          Vari: {formatRupeesIn(m.currentMonthlyPaise)}/mo
                          {m.maskedPhone ? ` · ${m.maskedPhone}` : ""}
                        </span>
                        <Button
                          type="button"
                          size="default"
                          onClick={() => openDrawerForMember(m)}
                        >
                          <HandCoins className="size-4" aria-hidden="true" />
                          <span>{t(locale, "nav.collect")}</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Member &amp; House</TableHead>
                        <TableHead>Ward / House</TableHead>
                        <TableHead>Monthly Rate</TableHead>
                        <TableHead>Pending Arrears</TableHead>
                        <TableHead>WhatsApp</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pendingItems.map((m) => (
                        <TableRow key={m.memberId}>
                          <TableCell>
                            <div className="flex flex-col">
                              <span className="font-semibold text-foreground">
                                {locale === "ml" && m.nameMl
                                  ? m.nameMl
                                  : m.nameEn}
                                {m.memberCode && (
                                  <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">
                                    ({m.memberCode})
                                  </span>
                                )}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {m.houseNameEn}
                                {m.maskedPhone ? ` · ${m.maskedPhone}` : ""}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground tabular-nums">
                            {m.wardNo
                              ? `${t(locale, "common.ward")} ${m.wardNo}`
                              : "—"}
                            {m.houseNo ? ` / #${m.houseNo}` : ""}
                          </TableCell>
                          <TableCell className="font-medium tabular-nums">
                            {formatRupeesIn(m.currentMonthlyPaise)}
                          </TableCell>
                          <TableCell>
                            {m.totalPendingPaise > 0 ? (
                              <div className="flex flex-col">
                                <span className="font-bold text-destructive tabular-nums">
                                  {formatRupeesIn(m.totalPendingPaise)}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {m.pendingMonths.length} month
                                  {m.pendingMonths.length === 1 ? "" : "s"}
                                </span>
                              </div>
                            ) : (
                              <Badge variant="success">
                                {t(locale, "collections.upToDate")}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            {m.hasWhatsAppConsent ? (
                              <Badge variant="secondary">Opted in</Badge>
                            ) : (
                              <Badge variant="outline">No consent</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openDrawerForMember(m)}
                            >
                              <HandCoins className="size-4" aria-hidden="true" />
                              <span>{t(locale, "nav.collect")}</span>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-sm">
                  <span className="text-muted-foreground tabular-nums">
                    {t(locale, "common.page")} {pendingPage}{" "}
                    {t(locale, "common.of")} {pendingTotalPages} ({pendingTotal}{" "}
                    active)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pendingPage <= 1 || loadingPending}
                      onClick={() =>
                        void fetchPending(
                          pendingPage - 1,
                          memberSearch,
                          wardFilter,
                          onlyPending,
                        )
                      }
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                      <span>{t(locale, "common.prev")}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        pendingPage >= pendingTotalPages || loadingPending
                      }
                      onClick={() =>
                        void fetchPending(
                          pendingPage + 1,
                          memberSearch,
                          wardFilter,
                          onlyPending,
                        )
                      }
                    >
                      <span>{t(locale, "common.next")}</span>
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: RECEIPT REGISTER */}
      {activeTab === "register" && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">
                  Immutable Receipt Register
                </CardTitle>
                <CardDescription>
                  Official receipts are append-only. Cancelled entries remain
                  permanently visible as VOIDED for committee audit.
                </CardDescription>
              </div>
              {actorRole === "COLLECTOR" && (
                <Badge variant="info">
                  Showing your collected receipts only
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Filters */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative sm:col-span-2 lg:col-span-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={receiptQuery}
                  onChange={(e) => setReceiptQuery(e.target.value)}
                  placeholder={t(locale, "collections.searchReceipts")}
                  aria-label="Search receipts"
                  className="pl-9"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger aria-label="Filter by receipt status">
                  <SelectValue placeholder={t(locale, "members.allStatuses")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    {t(locale, "members.allStatuses")}
                  </SelectItem>
                  <SelectItem value="POSTED">
                    {t(locale, "collections.posted")}
                  </SelectItem>
                  <SelectItem value="VOIDED">
                    {t(locale, "collections.voided")}
                  </SelectItem>
                </SelectContent>
              </Select>

              <Select value={methodFilter} onValueChange={setMethodFilter}>
                <SelectTrigger aria-label="Filter by payment method">
                  <SelectValue placeholder="All Modes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Payment Modes</SelectItem>
                  {LEDGER_PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(locale, `payment.${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                type="date"
                value={fromDate}
                max={currentIstDate}
                aria-label="From IST date"
                onChange={(e) => setFromDate(e.target.value)}
              />

              <Input
                type="date"
                value={toDate}
                max={currentIstDate}
                aria-label="To IST date"
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>

            {loadingReceipts ? (
              <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                <Loader2
                  className="mr-2 size-4 animate-spin text-primary"
                  aria-hidden="true"
                />
                <span>{t(locale, "common.loading")}</span>
              </div>
            ) : receiptItems.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No receipts match the current filters.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Receipt #</TableHead>
                        <TableHead>Date (IST)</TableHead>
                        <TableHead>Member &amp; House</TableHead>
                        <TableHead>Allocations</TableHead>
                        <TableHead>{t(locale, "dashboard.mode")}</TableHead>
                        <TableHead className="text-right">
                          {t(locale, "receipt.amount")}
                        </TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {receiptItems.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="tabular-nums">
                            <div className="flex flex-col">
                              <span className="font-bold text-foreground">
                                #{r.receiptNo ?? "—"}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Bk {r.bookNo} / Pg {r.pageNo}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-sm tabular-nums">
                            {formatDateIst(r.paidDate, locale)}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <span className="font-semibold text-foreground">
                                {r.memberNameEn}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {r.houseNameEn} · By {r.collectorName}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {r.allocations.slice(0, 3).map((a) => (
                                <Badge key={a.id} variant="outline">
                                  {a.fundNameEn}
                                  {a.billingYear && a.billingMonth
                                    ? ` ${formatBillingPeriodLabel(a.billingYear, a.billingMonth)}`
                                    : ""}
                                </Badge>
                              ))}
                              {r.allocations.length > 3 && (
                                <Badge variant="secondary">
                                  +{r.allocations.length - 3} more
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <span className="text-sm font-medium">
                                {locale === "ml"
                                  ? t("ml", `payment.${r.paymentMethod}`)
                                  : PAYMENT_METHOD_LABELS[r.paymentMethod]
                                      .shortEn}
                              </span>
                              {r.utrReference && (
                                <span className="max-w-28 truncate text-xs text-muted-foreground tabular-nums">
                                  {r.utrReference}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-bold tabular-nums">
                            <span
                              className={
                                r.status === "VOIDED"
                                  ? "text-muted-foreground line-through"
                                  : "text-foreground"
                              }
                            >
                              {formatRupeesIn(r.totalAmountPaise)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {r.status === "POSTED" ? (
                              <Badge variant="success">
                                {t(locale, "collections.posted")}
                              </Badge>
                            ) : (
                              <Badge variant="destructive">
                                {t(locale, "collections.voided")}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void handleOpenReceiptDetail(r.id)}
                              >
                                <Printer
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                <span>{t(locale, "collections.reprint")}</span>
                              </Button>

                              {canVoid && r.status === "POSTED" && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => {
                                    setVoidTarget(r);
                                    setVoidReason("");
                                    setVoidError(null);
                                  }}
                                >
                                  <Ban className="size-3.5" aria-hidden="true" />
                                  <span>{t(locale, "collections.void")}</span>
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-sm">
                  <span className="text-muted-foreground tabular-nums">
                    {t(locale, "common.page")} {receiptPage}{" "}
                    {t(locale, "common.of")} {receiptTotalPages} ({receiptTotal}{" "}
                    receipts)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={receiptPage <= 1 || loadingReceipts}
                      onClick={() =>
                        void fetchReceipts(
                          receiptPage - 1,
                          receiptQuery,
                          statusFilter,
                          methodFilter,
                          fromDate,
                          toDate,
                        )
                      }
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                      <span>{t(locale, "common.prev")}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        receiptPage >= receiptTotalPages || loadingReceipts
                      }
                      onClick={() =>
                        void fetchReceipts(
                          receiptPage + 1,
                          receiptQuery,
                          statusFilter,
                          methodFilter,
                          fromDate,
                          toDate,
                        )
                      }
                    >
                      <span>{t(locale, "common.next")}</span>
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* 360px Mobile-First Collector Bottom Drawer */}
      <CollectorBottomDrawer
        key={`${drawerMember?.memberId ?? "none"}-${drawerSessionCounter}`}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        member={drawerMember}
        fundCategories={fundCategories}
        orgSettings={orgSettings}
        currentIstDate={currentIstDate}
        canDownloadPdf={true}
        onSuccess={() => {
          void fetchPending(pendingPage, memberSearch, wardFilter, onlyPending);
          void fetchReceipts(
            1,
            receiptQuery,
            statusFilter,
            methodFilter,
            fromDate,
            toDate,
          );
        }}
        onViewReceipt={(id) => {
          setDrawerOpen(false);
          void handleOpenReceiptDetail(id);
        }}
      />

      {/* Friday / Committee Rapid Batch Dialog */}
      {canBatch && (
        <BatchCollectionDialog
          open={batchOpen}
          onOpenChange={setBatchOpen}
          members={pendingItems}
          fundCategories={fundCategories}
          currentIstDate={currentIstDate}
          onBatchCommitted={() => {
            void fetchPending(
              pendingPage,
              memberSearch,
              wardFilter,
              onlyPending,
            );
            void fetchReceipts(
              1,
              receiptQuery,
              statusFilter,
              methodFilter,
              fromDate,
              toDate,
            );
          }}
        />
      )}

      {/* Multi-Allocation Receipt Reprint Modal */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Official Receipt Detail / Reprint</DialogTitle>
            <DialogDescription>
              Full itemized breakdown across all allocations and current
              remaining Monthly Vari balance.
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !receiptDetail ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2
                className="mr-2 size-4 animate-spin text-primary"
                aria-hidden="true"
              />
              <span>{t(locale, "common.loading")}</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-foreground">
                      {locale === "ml"
                        ? receiptDetail.organization.mahalluNameMl
                        : receiptDetail.organization.mahalluNameEn}
                    </p>
                  </div>
                  <Badge
                    variant={
                      receiptDetail.status === "POSTED"
                        ? "success"
                        : "destructive"
                    }
                  >
                    {receiptDetail.status}
                  </Badge>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
                  <div>
                    <span className="text-muted-foreground">Receipt No:</span>{" "}
                    <strong className="tabular-nums">
                      #{receiptDetail.receiptNo ?? "—"} (Bk{" "}
                      {receiptDetail.bookNo} / Pg {receiptDetail.pageNo})
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="text-muted-foreground">Date:</span>{" "}
                    <strong className="tabular-nums">
                      {formatDateIst(receiptDetail.paidDate, locale)}
                    </strong>
                  </div>
                  <div className="col-span-2">
                    <span className="text-muted-foreground">Member:</span>{" "}
                    <strong>
                      {locale === "ml" && receiptDetail.memberNameMl
                        ? receiptDetail.memberNameMl
                        : receiptDetail.memberNameEn}
                    </strong>
                  </div>
                  <div className="col-span-2">
                    <span className="text-muted-foreground">House:</span>{" "}
                    <span>
                      {receiptDetail.houseNameEn}
                      {receiptDetail.wardNo
                        ? ` · Ward ${receiptDetail.wardNo}`
                        : ""}
                      {receiptDetail.houseNo
                        ? ` / #${receiptDetail.houseNo}`
                        : ""}
                    </span>
                  </div>
                </div>
              </div>

              {/* Allocations Table */}
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Fund / Period</th>
                      <th className="px-3 py-2 text-right">
                        {t(locale, "receipt.amount")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {receiptDetail.allocations.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2">
                          <span className="font-medium text-foreground">
                            {locale === "ml" ? a.fundNameMl : a.fundNameEn}
                          </span>
                          {a.billingYear && a.billingMonth && (
                            <span className="ml-1.5 text-xs font-semibold text-primary">
                              (
                              {formatBillingPeriodLabel(
                                a.billingYear,
                                a.billingMonth,
                              )}
                              )
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {formatRupeesIn(a.allocatedPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-border bg-secondary/50 font-bold">
                    <tr>
                      <td className="px-3 py-2.5">
                        {t(locale, "receipt.totalReceived")}
                      </td>
                      <td className="px-3 py-2.5 text-right text-primary tabular-nums">
                        {formatRupeesIn(receiptDetail.totalAmountPaise)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div>
                  {t(locale, "dashboard.mode")}:{" "}
                  <strong className="text-foreground">
                    {t(locale, `payment.${receiptDetail.paymentMethod}`)}
                  </strong>
                  {receiptDetail.utrReference
                    ? ` (${receiptDetail.utrReference})`
                    : ""}
                </div>
                <div className="text-right">
                  Collector:{" "}
                  <strong className="text-foreground">
                    {receiptDetail.collectorName}
                  </strong>
                </div>
                <div className="col-span-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-foreground tabular-nums">
                  {t(locale, "receipt.remainingBalance")}:{" "}
                  <strong>
                    {formatRupeesIn(receiptDetail.remainingVariBalancePaise)}
                  </strong>{" "}
                  ({receiptDetail.remainingVariPendingMonths} pending month
                  {receiptDetail.remainingVariPendingMonths === 1 ? "" : "s"})
                </div>
              </div>

              {receiptDetail.status === "VOIDED" && (
                <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive">
                  <strong>Voided:</strong> {receiptDetail.voidReason}
                  {receiptDetail.voidedByName
                    ? ` (by ${receiptDetail.voidedByName})`
                    : ""}
                </div>
              )}

              <DialogFooter className="flex-wrap gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="default"
                  disabled={receiptDetail.status !== "POSTED"}
                  onClick={async () => {
                    const res = await getReceiptForOfficialViewAction({
                      receiptId: receiptDetail.id,
                    });
                    if (!res.ok) {
                      toast.error(res.error.message);
                      return;
                    }
                    await shareReceiptOnWhatsApp({
                      receipt: res.data,
                      lang: locale,
                      whatsAppUrl: receiptDetail.whatsAppUrl,
                      hasWhatsAppConsent: receiptDetail.hasWhatsAppConsent,
                    });
                  }}
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  <span>{t(locale, "receipt.shareWhatsApp")}</span>
                </Button>

                <ExportPdfButton
                  href={`/api/exports/pdf?type=receipt&receiptId=${receiptDetail.id}&lang=${locale}`}
                  filename={`mahallu-receipt-${receiptDetail.receiptNo ?? receiptDetail.id}-${locale}.pdf`}
                  label={t(locale, "receipt.downloadPdf")}
                  variant="outline"
                  onPrintFallback={() => window.print()}
                />

                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const res = await getReceiptForOfficialViewAction({
                      receiptId: receiptDetail.id,
                    });
                    if (!res.ok) {
                      toast.error(res.error.message);
                      return;
                    }
                    await downloadReceiptPngImage(res.data, locale);
                  }}
                >
                  <ImageDown className="size-4" aria-hidden="true" />
                  <span>{t(locale, "receipt.downloadImage")}</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => window.print()}
                >
                  <Printer className="size-4" aria-hidden="true" />
                  <span>{t(locale, "receipt.printA5")}</span>
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Void Receipt Dialog (PRESIDENT_ADMIN & TREASURER ONLY) */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setVoidTarget(null);
            setVoidReason("");
            setVoidError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="size-5" aria-hidden="true" />
              <span>Void Receipt #{voidTarget?.receiptNo ?? "—"}</span>
            </DialogTitle>
            <DialogDescription>
              Receipts are never erased. Voiding marks this receipt as{" "}
              <strong>VOIDED</strong>, preserves its receipt number, restores
              the member&apos;s balance, and records the reason in the audit
              history.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {voidError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{voidError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="void-receipt-reason">
                Mandatory Audit Reason (min 10 characters)
              </Label>
              <Input
                id="void-receipt-reason"
                value={voidReason}
                maxLength={300}
                disabled={voidSubmitting}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Duplicate UPI receipt entered twice by mistake"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={voidSubmitting}
              onClick={() => setVoidTarget(null)}
            >
              {t(locale, "common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={voidSubmitting || voidReason.trim().length < 10}
              aria-busy={voidSubmitting}
              onClick={handleConfirmVoid}
            >
              {voidSubmitting ? (
                <>
                  <Loader2
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Voiding…</span>
                </>
              ) : (
                "Confirm Void"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
