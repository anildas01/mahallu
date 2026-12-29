"use client";

import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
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
import {
  downloadExportFile,
  triggerBlobDownload,
} from "@/lib/download-file";
import type {
  ColumnMapping,
  ImportCommitSummary,
  ImportDryRunSummary,
  ImportTargetField,
  ParsedWorkbookSummary,
} from "@/lib/excel-import";
import type {
  MatrixCommitSummary,
  MatrixDryRunSummary,
} from "@/lib/matrix-workbook-import";
import { formatRupeesIn } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const UNMAPPED_VALUE = "__UNMAPPED__";

interface FieldMeta {
  key: ImportTargetField;
  labelEn: string;
  labelMl: string;
  required?: boolean;
  group: "member" | "payment";
}

const FIELD_LIST: readonly FieldMeta[] = [
  { key: "memberNameEn", labelEn: "Member Name", labelMl: "അംഗത്തിന്റെ പേര്", required: true, group: "member" },
  { key: "houseNameEn", labelEn: "House Name", labelMl: "വീട്ടുപേര്", group: "member" },
  { key: "wardNo", labelEn: "Ward", labelMl: "വാർഡ്", group: "member" },
  { key: "houseNo", labelEn: "House No", labelMl: "വീട്ടു നമ്പർ", group: "member" },
  { key: "memberNameMl", labelEn: "Member Name (Malayalam)", labelMl: "പേര് (മലയാളം)", group: "member" },
  { key: "memberCode", labelEn: "Member Code", labelMl: "അംഗത്വ കോഡ്", group: "member" },
  { key: "phone", labelEn: "Phone / Mobile", labelMl: "മൊബൈൽ നമ്പർ", group: "member" },
  { key: "monthlyVariRupees", labelEn: "Monthly Vari (₹)", labelMl: "മാസവരി (₹)", group: "member" },
  { key: "joinedDate", labelEn: "Joined Date", labelMl: "ചേർന്ന തീയതി", group: "member" },
  { key: "fundCategory", labelEn: "Fund Category", labelMl: "ഫണ്ട് വിഭാഗം", group: "payment" },
  { key: "billingYear", labelEn: "Billing Year", labelMl: "വർഷം", group: "payment" },
  { key: "billingMonth", labelEn: "Billing Month", labelMl: "മാസം", group: "payment" },
  { key: "paidAmountRupees", labelEn: "Paid Amount (₹)", labelMl: "അടച്ച തുക (₹)", group: "payment" },
  { key: "paymentMethod", labelEn: "Payment Mode", labelMl: "പണമടവ് രീതി", group: "payment" },
  { key: "receiptNo", labelEn: "Receipt No", labelMl: "രസീത് നമ്പർ", group: "payment" },
  { key: "utrReference", labelEn: "UTR / Ref No", labelMl: "UTR / റഫറൻസ്", group: "payment" },
  { key: "paidDate", labelEn: "Paid Date", labelMl: "പണമടച്ച തീയതി", group: "payment" },
  { key: "remarks", labelEn: "Remarks", labelMl: "കുറിപ്പ്", group: "payment" },
];

type WizardStep = 1 | 2 | 3 | 4;

export function ExcelImportWizard() {
  const { locale } = usePreferences();
  const isMl = locale === "ml";

  const [step, setStep] = useState<WizardStep>(1);
  const [file, setFile] = useState<File | null>(null);
  const [workbook, setWorkbook] = useState<ParsedWorkbookSummary | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>("");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [dryRun, setDryRun] = useState<ImportDryRunSummary | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitSummary | null>(
    null,
  );
  const [matrixMode, setMatrixMode] = useState(false);
  const [matrixDryRun, setMatrixDryRun] = useState<MatrixDryRunSummary | null>(
    null,
  );
  const [matrixCommit, setMatrixCommit] = useState<MatrixCommitSummary | null>(
    null,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSheet = useMemo(() => {
    if (!workbook) return null;
    return (
      workbook.sheets.find((s) => s.name === selectedSheetName) ??
      workbook.sheets[0] ??
      null
    );
  }, [workbook, selectedSheetName]);

  async function handleDownloadTemplate() {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      await downloadExportFile(
        "/api/import/template",
        "mahallu-fund-import-template.xlsx",
      );
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function processUploadedFile(selected: File) {
    const lower = selected.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
      toast.error(
        isMl
          ? ".xlsx അല്ലെങ്കിൽ .csv ഫയൽ മാത്രം തിരഞ്ഞെടുക്കുക."
          : "Only .xlsx and .csv files are supported.",
      );
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      toast.error(
        isMl
          ? "ഫയൽ വലിപ്പം 10 MB-യിൽ കൂടാൻ പാടില്ല."
          : "File exceeds the 10 MB maximum upload size.",
      );
      return;
    }

    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", selected);
      const res = await fetch("/api/import/parse", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = (await res.json()) as
        | { ok: true; data: ParsedWorkbookSummary }
        | { ok: false; error: { message: string } };

      if (!res.ok || !json.ok) {
        toast.error(
          !json.ok ? json.error.message : "Unable to read spreadsheet file.",
        );
        return;
      }

      const firstSheet = json.data.sheets[0];
      if (!firstSheet) {
        toast.error("No readable worksheets found in this file.");
        return;
      }

      setFile(selected);
      setWorkbook(json.data);
      setSelectedSheetName(firstSheet.name);
      setMapping(firstSheet.suggestedMapping);
      setDryRun(null);
      setCommitResult(null);
      setMatrixDryRun(null);
      setMatrixCommit(null);

      if (json.data.matrixDetected) {
        setMatrixMode(true);
        // Automatically run zero-write matrix dry-run so user sees exact totals immediately
        const dryFd = new FormData();
        dryFd.append("file", selected);
        dryFd.append("meta", JSON.stringify({ mode: "matrix_dry_run" }));
        const dryRes = await fetch("/api/import/execute", {
          method: "POST",
          credentials: "include",
          body: dryFd,
        });
        const dryJson = (await dryRes.json()) as
          | { ok: true; data: { mode: "matrix_dry_run"; summary: MatrixDryRunSummary } }
          | { ok: false; error: { message: string } };
        if (dryRes.ok && dryJson.ok) {
          setMatrixDryRun(dryJson.data.summary);
          setStep(3);
        } else {
          setMatrixMode(false);
          setStep(2);
        }
      } else {
        setMatrixMode(false);
        setStep(2);
      }
    } catch {
      toast.error("Unable to parse uploaded file. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) void processUploadedFile(f);
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void processUploadedFile(f);
  }

  function handleSheetChange(sheetName: string) {
    setSelectedSheetName(sheetName);
    const nextSheet = workbook?.sheets.find((s) => s.name === sheetName);
    if (nextSheet) {
      setMapping(nextSheet.suggestedMapping);
      setDryRun(null);
    }
  }

  function updateFieldMapping(field: ImportTargetField, header: string) {
    setMapping((prev) => {
      const next = { ...prev };
      if (header === UNMAPPED_VALUE) {
        delete next[field];
      } else {
        next[field] = header;
      }
      return next;
    });
  }

  async function runImport(mode: "dry_run" | "commit") {
    if (!file || !activeSheet) return;
    if (!mapping.memberNameEn) {
      toast.error(
        isMl
          ? "അംഗത്തിന്റെ പേര് (Member Name) കോളം തിരഞ്ഞെടുക്കുക."
          : "Please map the Member Name column first.",
      );
      return;
    }

    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append(
        "meta",
        JSON.stringify({
          mode,
          sheetName: activeSheet.name,
          mapping,
        }),
      );

      const res = await fetch("/api/import/execute", {
        method: "POST",
        credentials: "include",
        body: fd,
      });

      const json = (await res.json()) as
        | {
            ok: true;
            data:
              | { mode: "dry_run"; summary: ImportDryRunSummary }
              | { mode: "commit"; summary: ImportCommitSummary };
          }
        | { ok: false; error: { message: string } };

      if (!res.ok || !json.ok) {
        toast.error(
          !json.ok ? json.error.message : "Import request failed.",
        );
        return;
      }

      if (json.data.mode === "dry_run") {
        setDryRun(json.data.summary);
        setStep(3);
      } else {
        setCommitResult(json.data.summary);
        setStep(4);
        toast.success(
          isMl
            ? "എക്സൽ വിവരങ്ങൾ വിജയകരമായി ഇംപോർട്ട് ചെയ്തു."
            : "Excel records imported cleanly.",
        );
      }
    } catch {
      toast.error("Network error during Excel import. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleDownloadErrorsCsv(csvContent: string) {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    triggerBlobDownload(blob, "import_errors.csv");
  }

  async function runMatrixCommit() {
    if (!file) return;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("meta", JSON.stringify({ mode: "matrix_commit" }));
      const res = await fetch("/api/import/execute", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = (await res.json()) as
        | { ok: true; data: { mode: "matrix_commit"; summary: MatrixCommitSummary } }
        | { ok: false; error: { message: string } };

      if (!res.ok || !json.ok) {
        toast.error(!json.ok ? json.error.message : "Register import failed.");
        return;
      }
      setMatrixCommit(json.data.summary);
      setStep(4);
      toast.success(
        isMl
          ? "മുഴുവൻ രജിസ്റ്റർ വിവരങ്ങളും വിജയകരമായി ഇംപോർട്ട് ചെയ്തു."
          : "Full register imported with zero data loss.",
      );
    } catch {
      toast.error("Network error during import. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function resetWizard() {
    setStep(1);
    setFile(null);
    setWorkbook(null);
    setSelectedSheetName("");
    setMapping({});
    setDryRun(null);
    setCommitResult(null);
    setMatrixMode(false);
    setMatrixDryRun(null);
    setMatrixCommit(null);
  }

  const steps: ReadonlyArray<{ id: WizardStep; label: string }> = [
    { id: 1, label: isMl ? "1. ഫയൽ അപ്‌ലോഡ്" : "1. Upload" },
    { id: 2, label: isMl ? "2. കോളം മാപ്പിംഗ്" : "2. Map Columns" },
    { id: 3, label: isMl ? "3. പരിശോധന" : "3. Preview & Validate" },
    { id: 4, label: isMl ? "4. സംഗ്രഹം" : "4. Summary" },
  ];

  return (
    <div className="motion-fade-up space-y-6">
      {/* Compact 4-Step Indicator */}
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((s) => {
          const active = step === s.id;
          const completed = step > s.id;
          return (
            <li
              key={s.id}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors",
                active
                  ? "border-primary bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : completed
                    ? "border-emerald-200 bg-card text-foreground dark:border-emerald-900"
                    : "border-border bg-card text-muted-foreground",
              )}
            >
              {completed ? (
                <CheckCircle2
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
              ) : (
                <span
                  className={cn(
                    "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px]",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {s.id}
                </span>
              )}
              <span className="truncate">{s.label}</span>
            </li>
          );
        })}
      </ol>

      {/* STEP 1: UPLOAD OR DOWNLOAD TEMPLATE */}
      {step === 1 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                {isMl ? "എക്സൽ അല്ലെങ്കിൽ CSV ഫയൽ അപ്‌ലോഡ് ചെയ്യുക" : "Upload Excel or CSV File"}
              </CardTitle>
              <CardDescription>
                {isMl
                  ? "പഴയ മഹല്ല് എക്സൽ ഫയൽ (.xlsx / .csv, പരമാവധി 10 MB) നേരിട്ട് അപ്‌ലോഡ് ചെയ്യാം."
                  : "Upload your existing Mahallu spreadsheet (.xlsx or .csv, max 10 MB) — no reformatting needed."}
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadingTemplate}
              onClick={handleDownloadTemplate}
            >
              {downloadingTemplate ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-4" aria-hidden="true" />
              )}
              <span>
                {isMl
                  ? "സാമ്പിൾ ടെംപ്ലേറ്റ് ഡൗൺലോഡ്"
                  : "Download Sample Excel Template"}
              </span>
            </Button>
          </CardHeader>

          <CardContent>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={handleFileInputChange}
              className="hidden"
              aria-label="Upload Excel or CSV file"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
                isDragging
                  ? "border-primary bg-emerald-50/70 dark:bg-emerald-950/30"
                  : "border-border bg-muted/25",
              )}
            >
              <span className="inline-flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                {loading ? (
                  <Loader2 className="size-6 animate-spin" aria-hidden="true" />
                ) : (
                  <FileSpreadsheet className="size-6" aria-hidden="true" />
                )}
              </span>

              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {loading
                    ? isMl
                      ? "ഫയൽ വായിക്കുന്നു…"
                      : "Reading workbook…"
                    : isMl
                      ? "ഫയൽ ഇവിടെ വലിച്ചിടുക അല്ലെങ്കിൽ തിരഞ്ഞെടുക്കുക"
                      : "Drag & drop your Excel (.xlsx) or CSV file here"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {isMl
                    ? "പരമാവധി 10 MB · ഒരേ ഫയൽ വീണ്ടും അപ്‌ലോഡ് ചെയ്താൽ ഡ്യൂപ്ലിക്കേറ്റുകൾ ഒഴിവാക്കും"
                    : "Max 10 MB · Up to 5,000 rows · Safe duplicate detection included"}
                </p>
              </div>

              <Button
                type="button"
                size="sm"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-4" aria-hidden="true" />
                <span>{isMl ? "ഫയൽ തിരഞ്ഞെടുക്കുക" : "Choose File"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* STEP 2: SMART COLUMN MAPPER */}
      {step === 2 && workbook && activeSheet && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                {isMl ? "കോളങ്ങൾ മാപ്പ് ചെയ്യുക" : "Map Spreadsheet Columns"}
              </CardTitle>
              <CardDescription>
                {workbook.filename} · {activeSheet.rowCount}{" "}
                {isMl ? "വരികൾ" : "rows detected"}
              </CardDescription>
            </div>

            {workbook.sheets.length > 1 && (
              <div className="w-56">
                <Select
                  value={activeSheet.name}
                  onValueChange={handleSheetChange}
                >
                  <SelectTrigger aria-label="Select worksheet">
                    <SelectValue placeholder="Worksheet" />
                  </SelectTrigger>
                  <SelectContent>
                    {workbook.sheets.map((s) => (
                      <SelectItem key={s.name} value={s.name}>
                        {s.name} ({s.rowCount})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              {FIELD_LIST.map((field) => {
                const mappedHeader = mapping[field.key] ?? UNMAPPED_VALUE;
                const autoDetected =
                  activeSheet.suggestedMapping[field.key] === mappedHeader &&
                  mappedHeader !== UNMAPPED_VALUE;

                return (
                  <div
                    key={field.key}
                    className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {isMl ? field.labelMl : field.labelEn}
                        {field.required && (
                          <span className="ml-1 text-destructive">*</span>
                        )}
                      </span>
                      {autoDetected && (
                        <Badge variant="success" className="text-[10px]">
                          {isMl ? "ഓട്ടോ-മാപ്പ്" : "Auto-mapped"}
                        </Badge>
                      )}
                    </div>
                    <Select
                      value={mappedHeader}
                      onValueChange={(v) => updateFieldMapping(field.key, v)}
                    >
                      <SelectTrigger aria-label={field.labelEn}>
                        <SelectValue placeholder="Ignore column" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNMAPPED_VALUE}>
                          — {isMl ? "ഒഴിവാക്കുക" : "Ignore / Not mapped"} —
                        </SelectItem>
                        {activeSheet.headers.map((header) => (
                          <SelectItem key={header} value={header}>
                            {header}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>

            {/* First 3 Sample Rows */}
            {activeSheet.sampleRows.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {isMl ? "ആദ്യ വരികളുടെ പ്രിവ്യൂ" : "Sample Rows Preview"}
                </p>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {activeSheet.headers.slice(0, 8).map((h) => (
                          <TableHead key={h} className="whitespace-nowrap text-xs">
                            {h}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeSheet.sampleRows.slice(0, 3).map((row, idx) => (
                        <TableRow key={idx}>
                          {activeSheet.headers.slice(0, 8).map((h) => (
                            <TableCell
                              key={h}
                              className="max-w-[160px] truncate text-xs"
                            >
                              {row[h] || "—"}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(1)}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>{isMl ? "തിരികെ" : "Back"}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={loading || !mapping.memberNameEn}
                onClick={() => void runImport("dry_run")}
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="size-4" aria-hidden="true" />
                )}
                <span>
                  {isMl ? "പരിശോധന നടത്തുക" : "Validate & Preview"}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* STEP 3 (MATRIX REGISTER MODE): MULTI-YEAR PENDING & RECEIPT BOOK PREVIEW */}
      {step === 3 && matrixMode && matrixDryRun && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">
                  {matrixDryRun.title}
                </CardTitle>
                <CardDescription>
                  {isMl
                    ? "മുഴുവൻ വാർഷിക കുടിശ്ശിക, അഡ്വാൻസ്, രസീത് ബുക്ക് വിവരങ്ങൾ കണ്ടെത്തി — ഒന്നും ഒഴിവാക്കിയിട്ടില്ല."
                    : "Multi-year register detected — all active members, advances, receipt book slips, and historical archive rows included."}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMatrixMode(false);
                  setStep(2);
                }}
              >
                {isMl ? "മാനുവൽ മാപ്പിംഗ്" : "Manual Column Mapping"}
              </Button>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {isMl ? "സജീവ അംഗങ്ങൾ" : "Active Members"}
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {matrixDryRun.activeMembersTotal}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {matrixDryRun.activeMembersMatched} matched · {matrixDryRun.activeMembersNew} new
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {isMl ? "ആകെ കുടിശ്ശിക (സജീവം)" : "Gross Active Pending"}
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                    {formatRupeesIn(matrixDryRun.grossActivePendingPaise, true)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {isMl ? "അഡ്വാൻസ്:" : "Advances:"}{" "}
                    {formatRupeesIn(matrixDryRun.advanceCreditPaise, true)} ·{" "}
                    {isMl ? "നെറ്റ്:" : "Net:"}{" "}
                    {formatRupeesIn(matrixDryRun.netActivePendingPaise, true)}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {isMl ? "രസീത് ബുക്ക് എൻട്രികൾ" : "Receipt Book Slips"}
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-primary">
                    {formatRupeesIn(matrixDryRun.officialBookReceiptsTotalPaise, true)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {matrixDryRun.officialBookReceiptsNew} new · {matrixDryRun.officialBookReceiptsSkipped} existing
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {isMl ? "മുൻകാല അംഗങ്ങൾ (ആർക്കൈവ്)" : "Former Archive Debtors"}
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {matrixDryRun.formerMembersTotal}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatRupeesIn(matrixDryRun.formerPendingPaise, true)} preserved (Inactive)
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-1">
                <p>
                  {isMl ? "ഷീറ്റുകൾ:" : "Sheets included:"}{" "}
                  <span className="font-medium text-foreground">
                    {[
                      matrixDryRun.registerSheetName,
                      matrixDryRun.receiptBookSheetName,
                      matrixDryRun.formerDebtorsSheetName,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </p>
                <p>
                  {isMl
                    ? `ക്യാഷ്ബുക്ക് ഓപ്പണിംഗ് ആങ്കർ: ${matrixDryRun.openingAnchorDate} (തത്സമയ ക്യാഷ്ബുക്ക് ബാധിക്കില്ല)`
                    : `Live Cashbook opening anchor set at ${matrixDryRun.openingAnchorDate} so historical settled records do not distort current Cash-in-Hand.`}
                </p>
                {matrixDryRun.phonesCleanedCount > 0 && (
                  <p>
                    {matrixDryRun.phonesCleanedCount}{" "}
                    {isMl
                      ? "മൊബൈൽ നമ്പറിലെ +91 പിശക് സ്വയം തിരുത്തി."
                      : "phone number formatting issue auto-corrected to +91."}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={resetWizard}
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span>{isMl ? "തിരികെ" : "Back"}</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={loading}
                  onClick={() => void runMatrixCommit()}
                >
                  {loading ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  )}
                  <span>
                    {loading
                      ? isMl
                        ? "ഇംപോർട്ട് ചെയ്യുന്നു…"
                        : "Importing Full Register…"
                      : isMl
                        ? "മുഴുവൻ ഡാറ്റയും ഇംപോർട്ട് ചെയ്യുക"
                        : "Confirm & Import All Data"}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 3: DRY-RUN PREVIEW & VALIDATION */}
      {step === 3 && !matrixMode && dryRun && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              { label: isMl ? "ആകെ വരികൾ" : "Total Rows", value: String(dryRun.totalRows) },
              { label: isMl ? "പുതിയ വീടുകൾ" : "New Households", value: String(dryRun.newHouseholds) },
              { label: isMl ? "പുതിയ അംഗങ്ങൾ" : "New Members", value: String(dryRun.newMembers) },
              { label: isMl ? "രസീതുകൾ" : "Historical Receipts", value: String(dryRun.historicalReceipts) },
              {
                label: isMl ? "ആകെ തുക (₹)" : "Total ₹ to Import",
                value: formatRupeesIn(dryRun.totalAmountPaise, true),
                accent: "text-primary",
              },
              {
                label: isMl ? "ഒഴിവാക്കിയവ / പിശക്" : "Duplicates / Errors",
                value: `${dryRun.duplicatesToSkip} / ${dryRun.errorCount}`,
                accent: dryRun.errorCount > 0 ? "text-destructive" : undefined,
              },
            ].map((kpi) => (
              <Card key={kpi.label}>
                <CardContent className="p-4">
                  <p className="text-xs font-medium text-muted-foreground">
                    {kpi.label}
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-lg font-bold tabular-nums text-foreground",
                      kpi.accent,
                    )}
                  >
                    {kpi.value}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          {dryRun.errors.length > 0 && (
            <Card className="border-destructive/40">
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base text-destructive">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <span>
                      {dryRun.errors.length}{" "}
                      {isMl ? "വരികളിൽ പിശകുകൾ" : "Validation Errors Found"}
                    </span>
                  </CardTitle>
                  <CardDescription>
                    {isMl
                      ? "പിശകുള്ള വരികൾ ഒഴിവാക്കി ശരിയായ വരികൾ മാത്രം ഇംപോർട്ട് ചെയ്യാം, അല്ലെങ്കിൽ ഫയൽ തിരുത്താം."
                      : "Error rows will be skipped if you proceed, or fix them in Excel and re-upload."}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleDownloadErrorsCsv(dryRun.errorsCsv)}
                >
                  <Download className="size-4" aria-hidden="true" />
                  <span>Download import_errors.csv</span>
                </Button>
              </CardHeader>
              <CardContent>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-20">Row #</TableHead>
                        <TableHead>Field</TableHead>
                        <TableHead>Issue</TableHead>
                        <TableHead>Value</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dryRun.errors.slice(0, 100).map((e, i) => (
                        <TableRow key={`${e.rowNumber}-${i}`}>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {e.rowNumber}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {e.field}
                          </TableCell>
                          <TableCell className="text-xs text-destructive">
                            {e.message}
                          </TableCell>
                          <TableCell className="max-w-[160px] truncate text-xs text-muted-foreground">
                            {e.rawValue || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(2)}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>{isMl ? "മാപ്പിംഗ് മാറ്റുക" : "Edit Mapping"}</span>
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={
                  loading ||
                  (dryRun.newMembers === 0 && dryRun.historicalReceipts === 0)
                }
                onClick={() => void runImport("commit")}
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                )}
                <span>
                  {loading
                    ? isMl
                      ? "ഇംപോർട്ട് ചെയ്യുന്നു…"
                      : "Importing to Database…"
                    : isMl
                      ? "ഡാറ്റാബേസിലേക്ക് ഇംപോർട്ട് ചെയ്യുക"
                      : "Confirm & Import to Database"}
                </span>
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 4 (MATRIX REGISTER MODE): COMMITTED SUMMARY */}
      {step === 4 && matrixMode && matrixCommit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <span>
                {isMl ? "മുഴുവൻ രജിസ്റ്ററും ഇംപോർട്ട് ചെയ്തു" : "Full Register Imported"}
              </span>
            </CardTitle>
            <CardDescription>
              {matrixCommit.title} ·{" "}
              {isMl
                ? "എല്ലാ കുടിശ്ശികയും അഡ്വാൻസും രസീതുകളും കൃത്യമായി ചേർത്തു."
                : "All active members, advances, receipt book slips, and former archive records are now live."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Active Members</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {matrixCommit.membersCreated + matrixCommit.membersUpdated}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {matrixCommit.membersUpdated} updated · {matrixCommit.membersCreated} new
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Gross Active Pending</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatRupeesIn(matrixCommit.grossActivePendingPaise, true)}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Advances: {formatRupeesIn(matrixCommit.advanceCreditPaise, true)}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Receipt Book Imported
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                  {formatRupeesIn(matrixCommit.officialBookReceiptsTotalPaise, true)}
                </p>
                <p className="mt-0.5 text-xs text-emerald-700/80 dark:text-emerald-400/80">
                  {matrixCommit.officialBookReceiptsInserted} slips · {matrixCommit.allocationsInserted} month rows
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Former Archive Debtors</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {matrixCommit.formerMembersCreated + matrixCommit.formerMembersUpdated}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatRupeesIn(matrixCommit.formerPendingPaise, true)} preserved
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <Link href="/members">
                    <Users className="size-4" aria-hidden="true" />
                    <span>View Members</span>
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/collections">
                    <FileSpreadsheet className="size-4" aria-hidden="true" />
                    <span>View Collections</span>
                  </Link>
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetWizard}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>{isMl ? "മറ്റൊരു ഫയൽ ഇംപോർട്ട്" : "Import Another File"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* STEP 4: COMMITTED IMPORT SUMMARY */}
      {step === 4 && !matrixMode && commitResult && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <span>
                {isMl ? "ഇംപോർട്ട് പൂർത്തിയായി" : "Import Completed"}
              </span>
            </CardTitle>
            <CardDescription>
              {isMl
                ? "താഴെ കാണുന്ന തുക നിങ്ങളുടെ എക്സൽ SUM() മായി ഒത്തുനോക്കാം."
                : "Verify the grand total below against your spreadsheet SUM()."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Households Added</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {commitResult.importedHouseholds}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Members Added</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {commitResult.importedMembers}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Receipts Created</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {commitResult.importedReceipts}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">
                  Duplicates Skipped
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {commitResult.skippedDuplicates}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Grand Total Imported
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                  {formatRupeesIn(commitResult.totalImportedPaise, true)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <Link href="/members">
                    <Users className="size-4" aria-hidden="true" />
                    <span>View Members</span>
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/collections">
                    <FileSpreadsheet className="size-4" aria-hidden="true" />
                    <span>View Collections</span>
                  </Link>
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetWizard}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>{isMl ? "മറ്റൊരു ഫയൽ ഇംപോർട്ട്" : "Import Another File"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
