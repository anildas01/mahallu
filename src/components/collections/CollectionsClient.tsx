"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  HandCoins,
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
import { BatchCollectionDialog } from "@/components/collections/BatchCollectionDialog";
import { CollectorBottomDrawer } from "@/components/collections/CollectorBottomDrawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { formatDateIst, formatInrFromPaise } from "@/lib/dates";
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

  async function handleOpenReceiptDetail(receiptId: number) {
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
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Collections &amp; Receipts
          </h1>
          <p className="lang-ml text-base font-medium text-primary">
            വരി പിരിവും രസീത് രജിസ്റ്ററും
          </p>
          <p className="text-sm text-muted-foreground">
            Record immutable receipts with sequential numbering, partial
            Cash/UPI installments, and DPDP-safe WhatsApp confirmations.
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
            <span>Friday Batch Mode</span>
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
            <span>Collect Dues ({pendingTotal})</span>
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
          <span>Receipt Register ({receiptTotal})</span>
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
                  placeholder="Search member, house name, house #, or code..."
                  aria-label="Search households for collection"
                  className="pl-9"
                />
              </div>

              <Select value={wardFilter} onValueChange={setWardFilter}>
                <SelectTrigger aria-label="Filter by ward">
                  <SelectValue placeholder="All Wards" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Wards</SelectItem>
                  {wards.map((ward) => (
                    <SelectItem key={ward} value={ward}>
                      Ward {ward}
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
                <span className="whitespace-nowrap">Pending only</span>
              </label>
            </div>

            {loadingPending ? (
              <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                <Loader2
                  className="mr-2 size-4 animate-spin text-primary"
                  aria-hidden="true"
                />
                <span>Loading households…</span>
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
                      className="rounded-xl border border-border bg-card p-3.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-sm font-bold text-foreground">
                            {m.nameEn}
                          </p>
                          {m.nameMl && (
                            <p className="lang-ml truncate text-xs text-primary">
                              {m.nameMl}
                            </p>
                          )}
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
                                {formatInrFromPaise(m.totalPendingPaise)}
                              </p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                {m.pendingMonths.length} mo due
                              </p>
                            </>
                          ) : (
                            <Badge variant="success">Settled</Badge>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Vari: {formatInrFromPaise(m.currentMonthlyPaise)}/mo
                          {m.maskedPhone ? ` · ${m.maskedPhone}` : ""}
                        </span>
                        <Button
                          type="button"
                          size="default"
                          onClick={() => openDrawerForMember(m)}
                        >
                          <HandCoins className="size-4" aria-hidden="true" />
                          <span>Collect</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block">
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
                                {m.nameEn}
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
                            {m.wardNo ? `Ward ${m.wardNo}` : "—"}
                            {m.houseNo ? ` / #${m.houseNo}` : ""}
                          </TableCell>
                          <TableCell className="font-medium tabular-nums">
                            {formatInrFromPaise(m.currentMonthlyPaise)}
                          </TableCell>
                          <TableCell>
                            {m.totalPendingPaise > 0 ? (
                              <div className="flex flex-col">
                                <span className="font-bold text-destructive tabular-nums">
                                  {formatInrFromPaise(m.totalPendingPaise)}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {m.pendingMonths.length} month
                                  {m.pendingMonths.length === 1 ? "" : "s"}
                                </span>
                              </div>
                            ) : (
                              <Badge variant="success">Up to date</Badge>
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
                              <span>Collect</span>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between pt-2 text-sm">
                  <span className="text-muted-foreground tabular-nums">
                    Page {pendingPage} of {pendingTotalPages} ({pendingTotal}{" "}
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
                      <span>Prev</span>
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
                      <span>Next</span>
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
                  placeholder="Receipt #, member, UTR..."
                  aria-label="Search receipts"
                  className="pl-9"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger aria-label="Filter by receipt status">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="POSTED">Posted</SelectItem>
                  <SelectItem value="VOIDED">Voided</SelectItem>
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
                      {PAYMENT_METHOD_LABELS[m].en}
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
                <span>Loading receipts…</span>
              </div>
            ) : receiptItems.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No receipts match the current filters.
              </p>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Receipt #</TableHead>
                      <TableHead>Date (IST)</TableHead>
                      <TableHead>Member &amp; House</TableHead>
                      <TableHead>Allocations</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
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
                          {formatDateIst(r.paidDate, "en")}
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
                              {PAYMENT_METHOD_LABELS[r.paymentMethod].shortEn}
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
                            {formatInrFromPaise(r.totalAmountPaise)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {r.status === "POSTED" ? (
                            <Badge variant="success">Posted</Badge>
                          ) : (
                            <Badge variant="destructive">Voided</Badge>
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
                              <Printer className="size-3.5" aria-hidden="true" />
                              <span>Reprint</span>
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
                                <span>Void</span>
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {/* Pagination */}
                <div className="flex items-center justify-between pt-2 text-sm">
                  <span className="text-muted-foreground tabular-nums">
                    Page {receiptPage} of {receiptTotalPages} ({receiptTotal}{" "}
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
                      <span>Prev</span>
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
                      <span>Next</span>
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
              <span>Loading receipt details…</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-foreground">
                      {receiptDetail.organization.mahalluNameEn}
                    </p>
                    <p className="lang-ml text-xs font-medium text-primary">
                      {receiptDetail.organization.mahalluNameMl}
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
                    <span className="text-muted-foreground">Date (IST):</span>{" "}
                    <strong className="tabular-nums">
                      {formatDateIst(receiptDetail.paidDate, "en")}
                    </strong>
                  </div>
                  <div className="col-span-2">
                    <span className="text-muted-foreground">Member:</span>{" "}
                    <strong>{receiptDetail.memberNameEn}</strong>
                    {receiptDetail.memberNameMl && (
                      <span className="lang-ml ml-1.5 text-primary">
                        ({receiptDetail.memberNameMl})
                      </span>
                    )}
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
              <div className="rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Fund / Period</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {receiptDetail.allocations.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2">
                          <span className="font-medium text-foreground">
                            {a.fundNameEn}
                          </span>
                          <span className="lang-ml ml-1.5 text-xs text-muted-foreground">
                            {a.fundNameMl}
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
                          {formatInrFromPaise(a.allocatedPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-border bg-secondary/50 font-bold">
                    <tr>
                      <td className="px-3 py-2.5">Total Paid</td>
                      <td className="px-3 py-2.5 text-right text-primary tabular-nums">
                        {formatInrFromPaise(receiptDetail.totalAmountPaise)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div>
                  Mode:{" "}
                  <strong className="text-foreground">
                    {PAYMENT_METHOD_LABELS[receiptDetail.paymentMethod].en}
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
                  Current Remaining Monthly Vari Balance:{" "}
                  <strong>
                    {formatInrFromPaise(
                      receiptDetail.remainingVariBalancePaise,
                    )}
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

              <DialogFooter className="flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    receiptDetail.status !== "POSTED" ||
                    !receiptDetail.hasWhatsAppConsent ||
                    !receiptDetail.whatsAppUrl
                  }
                  onClick={() => {
                    if (receiptDetail.whatsAppUrl) {
                      window.open(
                        receiptDetail.whatsAppUrl,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }
                  }}
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  <span>
                    {receiptDetail.hasWhatsAppConsent
                      ? "Send WhatsApp"
                      : "WhatsApp (No Consent)"}
                  </span>
                </Button>

                <Button variant="default" asChild>
                  <a
                    href={`/api/exports/pdf?type=receipt&receiptId=${receiptDetail.id}&lang=bilingual`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    <span>Print / Download PDF</span>
                  </a>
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
              Receipts are never deleted. Voiding marks this entry as{" "}
              <strong>VOIDED</strong>, preserves the official receipt number,
              reverses the member&apos;s settled balance, and writes an
              immutable audit log.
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
              Cancel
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
