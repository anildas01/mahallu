"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Phone,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { listMembersAction } from "@/actions/member.actions";
import { AddMemberDialog } from "@/components/members/AddMemberDialog";
import { ArchiveMemberDialog } from "@/components/members/ArchiveMemberDialog";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { MEMBER_STATUSES, type MemberStatus } from "@/db/schema";
import { formatRupeesIn, t } from "@/lib/i18n";
import {
  MEMBER_STATUS_LABELS,
  type HouseholdOptionDto,
  type ListMembersResultDto,
} from "@/lib/member-validation";
import type { Role } from "@/lib/rbac";

interface MembersDirectoryClientProps {
  initialData: ListMembersResultDto;
  households: HouseholdOptionDto[];
  defaultJoinedDateIst: string;
  actorRole: Role;
}

function getStatusBadgeVariant(
  status: MemberStatus,
): "success" | "secondary" | "warning" | "destructive" | "outline" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "INACTIVE":
      return "warning";
    case "MOVED":
      return "secondary";
    case "DECEASED":
      return "outline";
    case "ARCHIVED":
      return "destructive";
  }
}

export function MembersDirectoryClient({
  initialData,
  households,
  defaultJoinedDateIst,
  actorRole,
}: MembersDirectoryClientProps) {
  const { locale } = usePreferences();
  const [directory, setDirectory] = useState<ListMembersResultDto>(initialData);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [wardFilter, setWardFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState<number>(initialData.page);
  const [pageSize, setPageSize] = useState<number>(initialData.pageSize);
  const [loading, setLoading] = useState(false);

  const didMountRef = useRef(false);
  const fetchCounterRef = useRef(0);
  const deepLinkAppliedRef = useRef(false);

  const canCreateOrEdit =
    actorRole === "PRESIDENT_ADMIN" ||
    actorRole === "SECRETARY" ||
    actorRole === "TREASURER";
  const canArchive =
    actorRole === "PRESIDENT_ADMIN" || actorRole === "SECRETARY";

  // Support `?query=` deep-link from Cmd+K Global Search Households group
  useEffect(() => {
    if (deepLinkAppliedRef.current) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const q = params.get("query")?.trim();
    if (!q) {
      return;
    }
    deepLinkAppliedRef.current = true;
    const timer = window.setTimeout(() => {
      setSearchInput(q);
      setDebouncedQuery(q);
      setPage(1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // 300ms debounced search input
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  const fetchMembers = useCallback(
    async (params: {
      page: number;
      pageSize: number;
      query: string;
      wardNo: string;
      status: string;
    }) => {
      const requestSeq = ++fetchCounterRef.current;
      setLoading(true);
      try {
        const result = await listMembersAction({
          page: params.page,
          pageSize: params.pageSize,
          query: params.query || undefined,
          wardNo: params.wardNo === "ALL" ? undefined : params.wardNo,
          status:
            params.status === "ALL"
              ? undefined
              : (params.status as MemberStatus),
        });

        if (requestSeq !== fetchCounterRef.current) {
          return;
        }

        if (!result.ok) {
          toast.error(result.error.message);
          return;
        }

        setDirectory(result.data);
      } catch {
        if (requestSeq === fetchCounterRef.current) {
          toast.error("Unable to refresh members directory.");
        }
      } finally {
        if (requestSeq === fetchCounterRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }

    void fetchMembers({
      page,
      pageSize,
      query: debouncedQuery,
      wardNo: wardFilter,
      status: statusFilter,
    });
  }, [page, pageSize, debouncedQuery, wardFilter, statusFilter, fetchMembers]);

  const refreshCurrentView = useCallback(() => {
    void fetchMembers({
      page,
      pageSize,
      query: debouncedQuery,
      wardNo: wardFilter,
      status: statusFilter,
    });
  }, [fetchMembers, page, pageSize, debouncedQuery, wardFilter, statusFilter]);

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    wardFilter !== "ALL" ||
    statusFilter !== "ALL";

  const startRow =
    directory.totalCount === 0
      ? 0
      : (directory.page - 1) * directory.pageSize + 1;
  const endRow = Math.min(
    directory.totalCount,
    directory.page * directory.pageSize,
  );
  const displayTotalPages = Math.max(1, directory.totalPages);

  return (
    <div className="motion-fade-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="tabular-nums">
              <Users className="size-3" aria-hidden="true" />
              {directory.totalCount} {t(locale, "members.members")}
            </Badge>
            <Badge variant="outline">{t(locale, "members.dpdpMasked")}</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t(locale, "members.title")}
          </h1>
          <p className="lang-ml text-base font-medium text-primary">
            {locale === "ml"
              ? t("en", "members.title")
              : t("ml", "members.title")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateOrEdit && (
            <Button variant="outline" asChild>
              <Link href="/settings/organization">
                <Building2 className="size-4" aria-hidden="true" />
                <span>{t(locale, "members.settings")}</span>
              </Link>
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link href="/privacy">
              <ShieldCheck className="size-4" aria-hidden="true" />
              <span>{t(locale, "nav.privacy")}</span>
            </Link>
          </Button>
          {canCreateOrEdit && (
            <AddMemberDialog
              households={households}
              defaultJoinedDateIst={defaultJoinedDateIst}
              onCreated={refreshCurrentView}
            />
          )}
        </div>
      </div>

      {/* Search & Filters */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {t(locale, "members.searchTitle")}
          </CardTitle>
          <CardDescription>
            Server-side search across English/Malayalam names, house names,
            member codes, and mobile digits (masked in bulk list per DPDP).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t(locale, "members.searchPlaceholder")}
                aria-label="Search members by name, house, member code, or phone"
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                value={wardFilter}
                onValueChange={(value) => {
                  setWardFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by ward">
                  <SelectValue placeholder={t(locale, "common.allWards")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    {t(locale, "common.allWards")}
                  </SelectItem>
                  {directory.wards.map((ward) => (
                    <SelectItem key={ward} value={ward}>
                      {t(locale, "common.ward")} {ward}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by member status">
                  <SelectValue placeholder={t(locale, "members.allStatuses")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    {t(locale, "members.allStatuses")}
                  </SelectItem>
                  {MEMBER_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {locale === "ml"
                        ? MEMBER_STATUS_LABELS[st].ml
                        : MEMBER_STATUS_LABELS[st].en}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Rows per page">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25 / page</SelectItem>
                  <SelectItem value="50">50 / page</SelectItem>
                  <SelectItem value="100">100 / page</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {hasActiveFilters && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted-foreground">
                Showing filtered results from PostgreSQL.
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                  setWardFilter("ALL");
                  setStatusFilter("ALL");
                  setPage(1);
                }}
              >
                <X className="size-3.5" aria-hidden="true" />
                <span>{t(locale, "common.clearFilters")}</span>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Directory Content */}
      <Card>
        <CardContent className="pt-5">
          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="mb-3 flex items-center gap-2 text-xs font-medium text-primary"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>{t(locale, "common.loading")}</span>
            </div>
          )}

          {directory.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Users
                className="size-10 text-muted-foreground/60"
                aria-hidden="true"
              />
              <p className="text-base font-semibold text-foreground">
                {t(locale, "members.noResults")}
              </p>
              <p className="max-w-md text-sm text-muted-foreground">
                Try clearing your search or filters, or enroll a new Mahallu
                household and member.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Household &amp; Ward</TableHead>
                      <TableHead>Masked Mobile</TableHead>
                      <TableHead className="text-right">
                        {t(locale, "members.monthlyVari")}
                      </TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {directory.items.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell>
                          <div className="flex flex-col">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/members/${member.id}`}
                                className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                              >
                                {locale === "ml" && member.nameMl
                                  ? member.nameMl
                                  : member.nameEn}
                              </Link>
                              {member.memberCode && (
                                <Badge
                                  variant="outline"
                                  className="tabular-nums text-[11px]"
                                >
                                  {member.memberCode}
                                </Badge>
                              )}
                              {member.anonymizedAt && (
                                <Badge
                                  variant="secondary"
                                  className="text-[11px]"
                                >
                                  DPDP Anonymized
                                </Badge>
                              )}
                            </div>
                            {member.nameMl && locale === "en" && (
                              <span className="lang-ml text-xs text-muted-foreground">
                                {member.nameMl}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium text-foreground">
                              {locale === "ml" && member.houseNameMl
                                ? member.houseNameMl
                                : member.houseNameEn}
                            </span>
                            {member.houseNameMl && locale === "en" && (
                              <span className="lang-ml text-xs text-muted-foreground">
                                {member.houseNameMl}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {member.wardNo
                                ? `${t(locale, "common.ward")} ${member.wardNo}`
                                : `${t(locale, "common.ward")} —`}
                              {member.houseNo ? ` · #${member.houseNo}` : ""}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="tabular-nums text-muted-foreground">
                          {member.phoneMasked ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Phone
                                className="size-3.5 text-primary"
                                aria-hidden="true"
                              />
                              {member.phoneMasked}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>

                        <TableCell className="text-right font-semibold text-foreground tabular-nums">
                          {formatRupeesIn(member.currentMonthlyPaise)}
                        </TableCell>

                        <TableCell>
                          <Badge variant={getStatusBadgeVariant(member.status)}>
                            {locale === "ml"
                              ? MEMBER_STATUS_LABELS[member.status].ml
                              : MEMBER_STATUS_LABELS[member.status].en}
                          </Badge>
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button size="sm" variant="secondary" asChild>
                              <Link href={`/members/${member.id}`}>
                                <BookOpen
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                <span>{t(locale, "members.ledger")}</span>
                              </Link>
                            </Button>
                            {canArchive && member.status === "ACTIVE" && (
                              <ArchiveMemberDialog
                                memberId={member.id}
                                memberNameEn={member.nameEn}
                                triggerVariant="ghost"
                                triggerSize="sm"
                                onArchived={refreshCurrentView}
                              />
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile 360px-safe Card List */}
              <div className="space-y-3 md:hidden">
                {directory.items.map((member) => (
                  <div
                    key={member.id}
                    className="motion-card space-y-3 rounded-lg border border-border bg-card p-4 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <Link
                          href={`/members/${member.id}`}
                          className="block truncate text-base font-semibold text-foreground hover:text-primary"
                        >
                          {locale === "ml" && member.nameMl
                            ? member.nameMl
                            : member.nameEn}
                        </Link>
                        {member.nameMl && locale === "en" && (
                          <p className="lang-ml truncate text-xs text-muted-foreground">
                            {member.nameMl}
                          </p>
                        )}
                      </div>
                      <Badge variant={getStatusBadgeVariant(member.status)}>
                        {locale === "ml"
                          ? MEMBER_STATUS_LABELS[member.status].ml
                          : MEMBER_STATUS_LABELS[member.status].en}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="block text-muted-foreground">
                          Household
                        </span>
                        <span className="block truncate font-medium text-foreground">
                          {locale === "ml" && member.houseNameMl
                            ? member.houseNameMl
                            : member.houseNameEn}
                        </span>
                        <span className="block text-muted-foreground tabular-nums">
                          {member.wardNo
                            ? `${t(locale, "common.ward")} ${member.wardNo}`
                            : `${t(locale, "common.ward")} —`}
                          {member.houseNo ? ` · #${member.houseNo}` : ""}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-muted-foreground">
                          {t(locale, "members.monthlyVari")}
                        </span>
                        <span className="text-sm font-bold text-foreground tabular-nums">
                          {formatRupeesIn(member.currentMonthlyPaise)}
                        </span>
                        <span className="block text-muted-foreground tabular-nums">
                          {member.phoneMasked ?? "No phone"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                      {member.memberCode ? (
                        <Badge variant="outline" className="tabular-nums">
                          {member.memberCode}
                        </Badge>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-2">
                        {canArchive && member.status === "ACTIVE" && (
                          <ArchiveMemberDialog
                            memberId={member.id}
                            memberNameEn={member.nameEn}
                            triggerVariant="outline"
                            triggerSize="sm"
                            onArchived={refreshCurrentView}
                          />
                        )}
                        <Button size="sm" asChild>
                          <Link href={`/members/${member.id}`}>
                            <BookOpen className="size-3.5" aria-hidden="true" />
                            <span>{t(locale, "members.viewLedger")}</span>
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Server Pagination Footer */}
          <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-border pt-4 sm:flex-row">
            <p className="text-sm text-muted-foreground tabular-nums">
              {t(locale, "members.showing")}{" "}
              <span className="font-semibold text-foreground">
                {startRow}–{endRow}
              </span>{" "}
              {t(locale, "common.of")}{" "}
              <span className="font-semibold text-foreground">
                {directory.totalCount}
              </span>{" "}
              {t(locale, "members.members")} ({t(locale, "common.page")}{" "}
              {directory.page} {t(locale, "common.of")} {displayTotalPages})
            </p>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || directory.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span>{t(locale, "common.previous")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  loading ||
                  directory.totalPages === 0 ||
                  directory.page >= directory.totalPages
                }
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
              >
                <span>{t(locale, "common.next")}</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
