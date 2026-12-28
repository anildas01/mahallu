"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Landmark,
  Loader2,
  Plus,
  Receipt,
  Search,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import {
  listExpensesAction,
  recordExpenseAction,
  voidExpenseAction,
} from "@/actions/expense.actions";
import {
  listOpeningBalancesAction,
  upsertOpeningBalanceAction,
} from "@/actions/opening-balance.actions";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateIst, formatInrFromPaise, rupeesToPaise } from "@/lib/dates";
import {
  EXPENSE_CATEGORIES,
  LEDGER_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type ExpenseItemDto,
  type FundCategoryDto,
  type LedgerPaymentMethod,
  type LedgerStatusType,
  type OpeningBalanceDto,
} from "@/lib/ledger-validation";
import { cn } from "@/lib/utils";

interface ExpensesClientProps {
  canWrite: boolean;
  currentIstDate: string;
  initialExpenses: {
    items: ExpenseItemDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    totalPostedPaise: number;
    categories: string[];
    fundCategories: FundCategoryDto[];
  };
  initialOpeningBalances: OpeningBalanceDto[];
}

export function ExpensesClient({
  canWrite,
  currentIstDate,
  initialExpenses,
  initialOpeningBalances,
}: ExpensesClientProps) {
  // Expenses ledger state
  const [items, setItems] = useState<ExpenseItemDto[]>(initialExpenses.items);
  const [totalCount, setTotalCount] = useState(initialExpenses.totalCount);
  const [page, setPage] = useState(initialExpenses.page);
  const [totalPages, setTotalPages] = useState(initialExpenses.totalPages);
  const [totalPostedPaise, setTotalPostedPaise] = useState(
    initialExpenses.totalPostedPaise,
  );
  const [categories, setCategories] = useState<string[]>(
    Array.from(new Set([...EXPENSE_CATEGORIES, ...initialExpenses.categories])),
  );
  const [fundCategories] = useState<FundCategoryDto[]>(
    initialExpenses.fundCategories,
  );
  const [openingBalances, setOpeningBalances] = useState<OpeningBalanceDto[]>(
    initialOpeningBalances,
  );

  // Filters
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(false);

  // Add Expense Dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [expIdempotencyKey, setExpIdempotencyKey] = useState(() =>
    globalThis.crypto.randomUUID(),
  );
  const [expTitle, setExpTitle] = useState("");
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expFundCode, setExpFundCode] = useState<string>("NONE");
  const [expAmountRupees, setExpAmountRupees] = useState("");
  const [expPaymentMethod, setExpPaymentMethod] =
    useState<LedgerPaymentMethod>("CASH");
  const [expReferenceNo, setExpReferenceNo] = useState("");
  const [expDate, setExpDate] = useState(currentIstDate);
  const [expAttachmentKey, setExpAttachmentKey] = useState("");
  const [expDescription, setExpDescription] = useState("");
  const [expSubmitting, setExpSubmitting] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);
  const [expFieldErrors, setExpFieldErrors] = useState<
    Record<string, string[]>
  >({});

  // Void Expense Dialog state
  const [voidTarget, setVoidTarget] = useState<ExpenseItemDto | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  // Opening Balance Modal state
  const [obOpen, setObOpen] = useState(false);
  const [obAsOfDate, setObAsOfDate] = useState(currentIstDate);
  const [obPaymentMethod, setObPaymentMethod] =
    useState<LedgerPaymentMethod>("CASH");
  const [obFundCode, setObFundCode] = useState<string>("NONE");
  const [obBalanceRupees, setObBalanceRupees] = useState("");
  const [obNotes, setObNotes] = useState("");
  const [obSubmitting, setObSubmitting] = useState(false);
  const [obError, setObError] = useState<string | null>(null);

  const isFirstMount = useRef(true);

  const fetchExpenses = useCallback(
    async (
      nextPage: number,
      q: string,
      cat: string,
      method: string,
      status: string,
      from: string,
      to: string,
    ) => {
      setLoading(true);
      try {
        const res = await listExpensesAction({
          page: nextPage,
          pageSize: 25,
          query: q.trim() || undefined,
          category: cat === "ALL" ? undefined : cat,
          paymentMethod:
            method === "ALL" ? undefined : (method as LedgerPaymentMethod),
          status: status === "ALL" ? undefined : (status as LedgerStatusType),
          fromDate: from || undefined,
          toDate: to || undefined,
        });
        if (!res.ok) {
          toast.error(res.error.message);
          return;
        }
        setItems(res.data.items);
        setTotalCount(res.data.totalCount);
        setPage(res.data.page);
        setTotalPages(res.data.totalPages);
        setTotalPostedPaise(res.data.totalPostedPaise);
        setCategories(
          Array.from(new Set([...EXPENSE_CATEGORIES, ...res.data.categories])),
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const refreshOpeningBalances = useCallback(async () => {
    const res = await listOpeningBalancesAction();
    if (res.ok) {
      setOpeningBalances(res.data);
    }
  }, []);

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchExpenses(
        1,
        query,
        categoryFilter,
        methodFilter,
        statusFilter,
        fromDate,
        toDate,
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [
    fetchExpenses,
    query,
    categoryFilter,
    methodFilter,
    statusFilter,
    fromDate,
    toDate,
  ]);

  function resetAddExpenseForm() {
    setExpIdempotencyKey(globalThis.crypto.randomUUID());
    setExpTitle("");
    setExpCategory(EXPENSE_CATEGORIES[0]);
    setExpFundCode("NONE");
    setExpAmountRupees("");
    setExpPaymentMethod("CASH");
    setExpReferenceNo("");
    setExpDate(currentIstDate);
    setExpAttachmentKey("");
    setExpDescription("");
    setExpError(null);
    setExpFieldErrors({});
  }

  async function handleAddExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (expSubmitting) {
      return;
    }

    setExpError(null);
    setExpFieldErrors({});

    let amountPaise: number;
    try {
      const paiseBig = rupeesToPaise(expAmountRupees);
      if (paiseBig <= 0n) {
        setExpFieldErrors({ amountPaise: ["Amount must be greater than zero."] });
        return;
      }
      amountPaise = Number(paiseBig);
    } catch {
      setExpFieldErrors({
        amountPaise: ["Enter a valid rupee amount (up to 2 decimal places)."],
      });
      return;
    }

    setExpSubmitting(true);
    try {
      const res = await recordExpenseAction({
        idempotencyKey: expIdempotencyKey,
        title: expTitle,
        category: expCategory,
        fundCategoryCode: expFundCode === "NONE" ? null : expFundCode,
        amountPaise,
        paymentMethod: expPaymentMethod,
        referenceNo: expReferenceNo.trim() || null,
        expenseDate: expDate,
        billAttachmentKey: expAttachmentKey.trim() || null,
        description: expDescription.trim() || null,
      });

      if (!res.ok) {
        setExpError(res.error.message);
        setExpFieldErrors(res.error.fieldErrors ?? {});
        toast.error(res.error.message);
        return;
      }

      toast.success(
        `Voucher #${res.data.voucherNo} recorded for ${formatInrFromPaise(res.data.amountPaise)}.`,
      );
      setAddOpen(false);
      resetAddExpenseForm();
      void fetchExpenses(
        1,
        query,
        categoryFilter,
        methodFilter,
        statusFilter,
        fromDate,
        toDate,
      );
    } catch {
      setExpError("Unable to record expense voucher. Please try again.");
    } finally {
      setExpSubmitting(false);
    }
  }

  async function handleVoidExpense() {
    if (!voidTarget || voidSubmitting) {
      return;
    }
    setVoidError(null);
    setVoidSubmitting(true);
    try {
      const res = await voidExpenseAction({
        expenseId: voidTarget.id,
        voidReason,
      });
      if (!res.ok) {
        setVoidError(res.error.message);
        toast.error(res.error.message);
        return;
      }
      toast.success(
        `Expense voucher #${res.data.voucherNo} marked VOIDED and logged.`,
      );
      setVoidTarget(null);
      setVoidReason("");
      void fetchExpenses(
        page,
        query,
        categoryFilter,
        methodFilter,
        statusFilter,
        fromDate,
        toDate,
      );
    } catch {
      setVoidError("Unable to void expense voucher.");
    } finally {
      setVoidSubmitting(false);
    }
  }

  async function handleSaveOpeningBalance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (obSubmitting) {
      return;
    }
    setObError(null);

    let balancePaise: number;
    try {
      balancePaise = Number(rupeesToPaise(obBalanceRupees));
    } catch {
      setObError("Enter a valid rupee balance (up to 2 decimal places).");
      return;
    }

    setObSubmitting(true);
    try {
      const res = await upsertOpeningBalanceAction({
        asOfDate: obAsOfDate,
        paymentMethod: obPaymentMethod,
        fundCategoryCode: obFundCode === "NONE" ? null : obFundCode,
        balancePaise,
        notes: obNotes.trim() || null,
      });

      if (!res.ok) {
        setObError(res.error.message);
        toast.error(res.error.message);
        return;
      }

      toast.success(
        `Opening balance saved (${PAYMENT_METHOD_LABELS[res.data.paymentMethod].en}: ${formatInrFromPaise(res.data.balancePaise)}).`,
      );
      setObOpen(false);
      setObBalanceRupees("");
      setObNotes("");
      void refreshOpeningBalances();
    } catch {
      setObError("Unable to save opening balance anchor.");
    } finally {
      setObSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Expenses &amp; Opening Balances
          </h1>
          <p className="lang-ml text-base font-medium text-primary">
            ചെലവ് വൗച്ചറുകളും പ്രാരംഭ ബാലൻസും
          </p>
          <p className="text-sm text-muted-foreground">
            Immutable expense vouchers with sequential voucher numbers, private
            bill references, and treasury opening balance anchors.
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setObError(null);
                setObOpen(true);
              }}
            >
              <Landmark className="size-4" aria-hidden="true" />
              <span>Opening Balance</span>
            </Button>

            <Button
              type="button"
              onClick={() => {
                resetAddExpenseForm();
                setAddOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Add Expense</span>
            </Button>
          </div>
        )}
      </div>

      {/* Summary KPI + Treasury Opening Anchors */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Posted Expenses (Current Filter)</CardDescription>
            <CardTitle className="text-2xl text-foreground tabular-nums">
              {formatInrFromPaise(totalPostedPaise)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {totalCount} total voucher{totalCount === 1 ? "" : "s"} matching
            filters
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="size-4 text-primary" aria-hidden="true" />
              <span>Treasury Opening Balance Anchors</span>
            </CardTitle>
            <CardDescription>
              Authoritative starting Cash-in-Hand and Bank/UPI balances feeding
              the Cashbook &amp; Dashboard.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {openingBalances.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No opening balance anchors configured yet.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {openingBalances.slice(0, 6).map((ob) => (
                  <div
                    key={ob.id}
                    className="rounded-lg border border-border bg-muted/40 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary">
                        {PAYMENT_METHOD_LABELS[ob.paymentMethod].shortEn}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {ob.asOfDate}
                      </span>
                    </div>
                    <p className="mt-1.5 text-base font-bold text-foreground tabular-nums">
                      {formatInrFromPaise(ob.balancePaise)}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {ob.fundNameEn ?? "General Treasury"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Expense Vouchers Register */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Receipt className="size-4 text-primary" aria-hidden="true" />
            <span>Expense Voucher Register</span>
          </CardTitle>
          <CardDescription>
            Server-paginated vouchers with IST date bounds. Voided vouchers
            remain in the audit register and are excluded from cashbook
            outflows.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Filters */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search voucher #, title, reference..."
                aria-label="Search expenses"
                className="pl-9"
              />
            </div>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger aria-label="Filter by expense category">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={methodFilter} onValueChange={setMethodFilter}>
              <SelectTrigger aria-label="Filter by payment method">
                <SelectValue placeholder="All Modes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Modes</SelectItem>
                {LEDGER_PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m].en}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter by voucher status">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="POSTED">Posted</SelectItem>
                <SelectItem value="VOIDED">Voided</SelectItem>
              </SelectContent>
            </Select>

            <div className="grid grid-cols-2 gap-1.5 sm:col-span-2 lg:col-span-6 lg:max-w-md">
              <Input
                type="date"
                value={fromDate}
                max={currentIstDate}
                aria-label="Expense from IST date"
                onChange={(e) => setFromDate(e.target.value)}
              />
              <Input
                type="date"
                value={toDate}
                max={currentIstDate}
                aria-label="Expense to IST date"
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2
                className="mr-2 size-4 animate-spin text-primary"
                aria-hidden="true"
              />
              <span>Loading expense vouchers…</span>
            </div>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No expense vouchers match the current filters.
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Voucher #</TableHead>
                    <TableHead>Date (IST)</TableHead>
                    <TableHead>Title &amp; Category</TableHead>
                    <TableHead>Mode / Ref</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    {canWrite && (
                      <TableHead className="text-right">Action</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((exp) => (
                    <TableRow key={exp.id}>
                      <TableCell className="font-bold tabular-nums">
                        V-{exp.voucherNo}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatDateIst(exp.expenseDate, "en")}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-foreground">
                            {exp.title}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Badge variant="outline">{exp.category}</Badge>
                            {exp.fundNameEn && (
                              <Badge variant="secondary">
                                {exp.fundNameEn}
                              </Badge>
                            )}
                            <span>By {exp.recordedByName}</span>
                          </div>
                          {exp.voidReason && (
                            <span className="text-xs text-destructive">
                              Void reason: {exp.voidReason}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-sm font-medium">
                            {PAYMENT_METHOD_LABELS[exp.paymentMethod].shortEn}
                          </span>
                          {exp.referenceNo && (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {exp.referenceNo}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-bold tabular-nums">
                        <span
                          className={
                            exp.status === "VOIDED"
                              ? "text-muted-foreground line-through"
                              : "text-foreground"
                          }
                        >
                          {formatInrFromPaise(exp.amountPaise)}
                        </span>
                      </TableCell>
                      <TableCell>
                        {exp.status === "POSTED" ? (
                          <Badge variant="success">Posted</Badge>
                        ) : (
                          <Badge variant="destructive">Voided</Badge>
                        )}
                      </TableCell>
                      {canWrite && (
                        <TableCell className="text-right">
                          {exp.status === "POSTED" ? (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => {
                                setVoidTarget(exp);
                                setVoidReason("");
                                setVoidError(null);
                              }}
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                              <span>Void</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {/* Pagination */}
              <div className="flex items-center justify-between pt-2 text-sm">
                <span className="text-muted-foreground tabular-nums">
                  Page {page} of {totalPages} ({totalCount} vouchers)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || loading}
                    onClick={() =>
                      void fetchExpenses(
                        page - 1,
                        query,
                        categoryFilter,
                        methodFilter,
                        statusFilter,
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
                    disabled={page >= totalPages || loading}
                    onClick={() =>
                      void fetchExpenses(
                        page + 1,
                        query,
                        categoryFilter,
                        methodFilter,
                        statusFilter,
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

      {/* ADD EXPENSE DIALOG */}
      <Dialog
        open={addOpen}
        onOpenChange={(nextOpen) => {
          setAddOpen(nextOpen);
          if (!nextOpen) {
            resetAddExpenseForm();
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record Expense Voucher</DialogTitle>
            <DialogDescription>
              Posts an immutable expense voucher with an automatic sequential
              voucher number and audit log entry.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddExpense} className="space-y-4" noValidate>
            {expError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{expError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="exp-title">Expense Title</Label>
              <Input
                id="exp-title"
                required
                maxLength={120}
                disabled={expSubmitting}
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="e.g. KSEB Monthly Electricity Bill"
                aria-invalid={Boolean(expFieldErrors.title)}
              />
              {expFieldErrors.title && (
                <p className="text-xs text-destructive">
                  {expFieldErrors.title[0]}
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="exp-category">Category</Label>
                <Select
                  value={expCategory}
                  onValueChange={setExpCategory}
                  disabled={expSubmitting}
                >
                  <SelectTrigger id="exp-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-fund">Fund Source (optional)</Label>
                <Select
                  value={expFundCode}
                  onValueChange={setExpFundCode}
                  disabled={expSubmitting}
                >
                  <SelectTrigger id="exp-fund">
                    <SelectValue placeholder="General Treasury" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">General Treasury</SelectItem>
                    {fundCategories.map((f) => (
                      <SelectItem key={f.code} value={f.code}>
                        {f.nameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="exp-amount">Amount (₹ Rupees)</Label>
                <Input
                  id="exp-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={expSubmitting}
                  value={expAmountRupees}
                  onChange={(e) => setExpAmountRupees(e.target.value)}
                  placeholder="4250.00"
                  className="tabular-nums"
                  aria-invalid={Boolean(expFieldErrors.amountPaise)}
                />
                {expFieldErrors.amountPaise && (
                  <p className="text-xs text-destructive">
                    {expFieldErrors.amountPaise[0]}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-date">Expense Date (IST)</Label>
                <Input
                  id="exp-date"
                  type="date"
                  required
                  max={currentIstDate}
                  disabled={expSubmitting}
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  aria-invalid={Boolean(expFieldErrors.expenseDate)}
                />
                {expFieldErrors.expenseDate && (
                  <p className="text-xs text-destructive">
                    {expFieldErrors.expenseDate[0]}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Payment Mode</Label>
              <div
                role="radiogroup"
                aria-label="Expense payment method"
                className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1 sm:grid-cols-4"
              >
                {LEDGER_PAYMENT_METHODS.map((m) => {
                  const active = expPaymentMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={expSubmitting}
                      onClick={() => setExpPaymentMethod(m)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-md px-2 py-2 text-xs font-semibold transition-colors",
                        active
                          ? "bg-primary text-primary-foreground shadow-2xs"
                          : "text-foreground hover:bg-card",
                      )}
                    >
                      {PAYMENT_METHOD_LABELS[m].shortEn}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="exp-ref">Reference / Bill No (optional)</Label>
                <Input
                  id="exp-ref"
                  maxLength={64}
                  disabled={expSubmitting}
                  value={expReferenceNo}
                  onChange={(e) => setExpReferenceNo(e.target.value)}
                  placeholder="UTR / Cheque / Bill #"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-key">
                  Private Bill Storage Key (optional)
                </Label>
                <Input
                  id="exp-key"
                  maxLength={200}
                  disabled={expSubmitting}
                  value={expAttachmentKey}
                  onChange={(e) => setExpAttachmentKey(e.target.value)}
                  placeholder="expenses/2026/bill-101.pdf"
                  aria-invalid={Boolean(expFieldErrors.billAttachmentKey)}
                />
                {expFieldErrors.billAttachmentKey && (
                  <p className="text-xs text-destructive">
                    {expFieldErrors.billAttachmentKey[0]}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="exp-desc">Description (optional)</Label>
              <Input
                id="exp-desc"
                maxLength={500}
                disabled={expSubmitting}
                value={expDescription}
                onChange={(e) => setExpDescription(e.target.value)}
                placeholder="Committee resolution or voucher notes"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={expSubmitting}
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={expSubmitting}
                aria-busy={expSubmitting}
              >
                {expSubmitting ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Saving Voucher…</span>
                  </>
                ) : (
                  "Save Expense Voucher"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* VOID EXPENSE DIALOG */}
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
              <span>Void Voucher V-{voidTarget?.voucherNo}</span>
            </DialogTitle>
            <DialogDescription>
              Vouchers are append-only and cannot be deleted. Enter a mandatory
              reason (minimum 10 characters) to mark this voucher as VOIDED.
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
              <Label htmlFor="void-expense-reason">
                Mandatory Audit Reason (min 10 characters)
              </Label>
              <Input
                id="void-expense-reason"
                value={voidReason}
                maxLength={300}
                disabled={voidSubmitting}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Vendor cancelled invoice prior to payout"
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
              onClick={handleVoidExpense}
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

      {/* OPENING BALANCE MODAL */}
      <Dialog open={obOpen} onOpenChange={setObOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set Opening Balance Anchor</DialogTitle>
            <DialogDescription>
              Upserts the authoritative opening balance for an as-of date,
              payment mode, and optional fund category.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSaveOpeningBalance}
            className="space-y-4"
            noValidate
          >
            {obError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{obError}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ob-date">As-Of Date (IST)</Label>
                <Input
                  id="ob-date"
                  type="date"
                  required
                  disabled={obSubmitting}
                  value={obAsOfDate}
                  onChange={(e) => setObAsOfDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ob-mode">Payment Mode</Label>
                <Select
                  value={obPaymentMethod}
                  onValueChange={(val) =>
                    setObPaymentMethod(val as LedgerPaymentMethod)
                  }
                  disabled={obSubmitting}
                >
                  <SelectTrigger id="ob-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEDGER_PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m].en}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ob-fund">Fund Scope</Label>
                <Select
                  value={obFundCode}
                  onValueChange={setObFundCode}
                  disabled={obSubmitting}
                >
                  <SelectTrigger id="ob-fund">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">
                      All Funds (General Treasury)
                    </SelectItem>
                    {fundCategories.map((f) => (
                      <SelectItem key={f.code} value={f.code}>
                        {f.nameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ob-amount">Opening Balance (₹ Rupees)</Label>
                <Input
                  id="ob-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={obSubmitting}
                  value={obBalanceRupees}
                  onChange={(e) => setObBalanceRupees(e.target.value)}
                  placeholder="150000"
                  className="tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ob-notes">Audit Notes (optional)</Label>
              <Input
                id="ob-notes"
                maxLength={300}
                disabled={obSubmitting}
                value={obNotes}
                onChange={(e) => setObNotes(e.target.value)}
                placeholder="e.g. FY2026 audited closing cash brought forward"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={obSubmitting}
                onClick={() => setObOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={obSubmitting}
                aria-busy={obSubmitting}
              >
                {obSubmitting ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Saving Anchor…</span>
                  </>
                ) : (
                  "Save Opening Balance"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
