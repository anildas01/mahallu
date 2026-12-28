"use client";

import { useState, useTransition, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  FileSpreadsheet,
  Filter,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { listAuditLogsAction } from "@/actions/report.actions";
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
import { formatDateIst } from "@/lib/dates";
import { ROLE_LABELS } from "@/lib/rbac";
import type { AuditLogItem, AuditLogListResult } from "@/lib/reporting-engine";

const ENTITY_TYPE_OPTIONS = [
  { value: "ALL", label: "All Entities" },
  { value: "receipt", label: "Receipt" },
  { value: "expense", label: "Expense" },
  { value: "member", label: "Member" },
  { value: "household", label: "Household" },
  { value: "opening_balance", label: "Opening Balance" },
  { value: "organization_settings", label: "Org Settings" },
  { value: "user", label: "User Account" },
  { value: "report", label: "Report Export" },
] as const;

interface AuditLogClientProps {
  initialResult: AuditLogListResult;
}

export function AuditLogClient({ initialResult }: AuditLogClientProps) {
  const [result, setResult] = useState<AuditLogListResult>(initialResult);
  const [entityType, setEntityType] = useState<string>("ALL");
  const [actionFilter, setActionFilter] = useState<string>("");
  const [actorUserId, setActorUserId] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [pageSize, setPageSize] = useState<number>(initialResult.pageSize);
  const [selectedItem, setSelectedItem] = useState<AuditLogItem | null>(null);
  const [isPending, startTransition] = useTransition();

  function fetchPage(
    nextPage: number,
    overrides?: {
      entityType?: string;
      action?: string;
      actorUserId?: string;
      fromDate?: string;
      toDate?: string;
      pageSize?: number;
    },
  ) {
    const et = overrides?.entityType ?? entityType;
    const act = overrides?.action ?? actionFilter;
    const actor = overrides?.actorUserId ?? actorUserId;
    const from = overrides?.fromDate ?? fromDate;
    const to = overrides?.toDate ?? toDate;
    const size = overrides?.pageSize ?? pageSize;

    startTransition(async () => {
      const res = await listAuditLogsAction({
        entityType: et === "ALL" ? undefined : et,
        action: act.trim() || undefined,
        actorUserId: actor.trim() || undefined,
        fromDate: from || undefined,
        toDate: to || undefined,
        page: nextPage,
        pageSize: size,
      });

      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }

      setResult(res.data);
    });
  }

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    fetchPage(1);
  }

  function handleReset() {
    setEntityType("ALL");
    setActionFilter("");
    setActorUserId("");
    setFromDate("");
    setToDate("");
    setPageSize(25);
    fetchPage(1, {
      entityType: "ALL",
      action: "",
      actorUserId: "",
      fromDate: "",
      toDate: "",
      pageSize: 25,
    });
  }

  function buildAuditExportHref(): string {
    const params = new URLSearchParams({ type: "audit" });
    if (entityType !== "ALL") params.set("entityType", entityType);
    if (actionFilter.trim()) params.set("action", actionFilter.trim());
    if (actorUserId.trim()) params.set("actorUserId", actorUserId.trim());
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    return `/api/exports/excel?${params.toString()}`;
  }

  return (
    <div className="motion-fade-up space-y-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge variant="success">Verified Activity</Badge>
            <Badge variant="secondary" className="tabular-nums">
              {result.total} Entries
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            Committee Audit Log
          </h1>
          <p className="lang-ml text-sm text-muted-foreground">
            ഓഡിറ്റ് ലോഗ് — എല്ലാ സാമ്പത്തിക ഇടപാടുകളുടെയും റിപ്പോർട്ട്
            എക്സ്പോർട്ടുകളുടെയും രേഖകൾ
          </p>
        </div>

        <Button variant="outline" asChild>
          <a href={buildAuditExportHref()} download>
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            Export Audit Excel
          </a>
        </Button>
      </section>

      {/* Filter Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Filter className="size-4 text-primary" aria-hidden="true" />
            Filter Activity History
          </CardTitle>
          <CardDescription>
            Filter receipts, expenses, member updates, and report exports by
            category or date range.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleApplyFilters}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="space-y-1.5">
              <Label htmlFor="audit-entity-type">Entity Type</Label>
              <Select value={entityType} onValueChange={setEntityType}>
                <SelectTrigger id="audit-entity-type">
                  <SelectValue placeholder="All Entities" />
                </SelectTrigger>
                <SelectContent>
                  {ENTITY_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-action">Action</Label>
              <Input
                id="audit-action"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                placeholder="e.g. RECEIPT_POSTED"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-actor">Actor User ID</Label>
              <Input
                id="audit-actor"
                value={actorUserId}
                onChange={(e) => setActorUserId(e.target.value)}
                placeholder="User ID"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-from-date">From Date (IST)</Label>
              <Input
                id="audit-from-date"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audit-to-date">To Date (IST)</Label>
              <Input
                id="audit-to-date"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" disabled={isPending} className="flex-1">
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  "Apply"
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleReset}
                aria-label="Reset filters"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Audit Log Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardList
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Audit Events
            </CardTitle>
            <CardDescription className="tabular-nums">
              Showing page {result.page} of {result.totalPages} ({result.total}{" "}
              matching entries)
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Label htmlFor="audit-page-size" className="text-xs">
              Per page
            </Label>
            <div className="w-20">
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  const nextSize = Number(v);
                  setPageSize(nextSize);
                  fetchPage(1, { pageSize: nextSize });
                }}
              >
                <SelectTrigger id="audit-page-size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {result.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              No audit log entries match the selected filters.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp (IST)</TableHead>
                  <TableHead>Actor &amp; Role</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Request ID</TableHead>
                  <TableHead className="text-right">State Diff</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="tabular-nums text-xs whitespace-nowrap">
                      <div className="font-medium text-foreground">
                        {formatDateIst(item.createdAt, "en")}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {new Intl.DateTimeFormat("en-IN", {
                          timeZone: "Asia/Kolkata",
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        }).format(new Date(item.createdAt))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm font-medium text-foreground">
                        {item.actorName ?? item.actorUserId ?? "System"}
                      </div>
                      {item.actorRole && (
                        <Badge variant="secondary" className="mt-0.5 text-[10px]">
                          {ROLE_LABELS[item.actorRole].en}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          item.action.includes("VOID") ||
                          item.action.includes("DISABLED") ||
                          item.action.includes("ANONYMIZED")
                            ? "warning"
                            : "outline"
                        }
                        className="font-mono text-[11px]"
                      >
                        {item.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-semibold text-foreground">
                        {item.entityType}
                      </div>
                      <div className="tabular-nums font-mono text-[11px] text-muted-foreground">
                        {item.entityId}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-muted-foreground">
                      {item.requestId.slice(0, 8)}…
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedItem(item)}
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Inspect
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="tabular-nums text-xs text-muted-foreground">
              Page {result.page} of {result.totalPages} · {result.total} total
              records
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending || result.page <= 1}
                onClick={() => fetchPage(result.page - 1)}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending || result.page >= result.totalPages}
                onClick={() => fetchPage(result.page + 1)}
              >
                Next
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* State Diff Inspection Dialog */}
      <Dialog
        open={selectedItem !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedItem(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-mono text-base">
              {selectedItem?.action}
            </DialogTitle>
            <DialogDescription>
              Entity: {selectedItem?.entityType} / {selectedItem?.entityId} ·
              Request ID: {selectedItem?.requestId}
            </DialogDescription>
          </DialogHeader>

          {selectedItem && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Before State
                </p>
                <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs text-foreground">
                  {selectedItem.beforeState
                    ? JSON.stringify(selectedItem.beforeState, null, 2)
                    : "null"}
                </pre>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  After State
                </p>
                <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs text-foreground">
                  {selectedItem.afterState
                    ? JSON.stringify(selectedItem.afterState, null, 2)
                    : "null"}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
