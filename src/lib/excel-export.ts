import { Workbook, type Fill, type Row, type Worksheet } from "exceljs";
import { PAYMENT_METHODS } from "@/db/schema";
import { formatDateIst } from "@/lib/dates";
import {
  PAYMENT_METHOD_LABELS,
  type AuditLogItem,
  type CashbookEntryRow,
  type CashbookSummary,
  type DuesRegisterReport,
  type MemberLedgerExportData,
  type OrganizationSettingsDto,
  type YearlyCashbookReport,
} from "@/lib/reporting-engine";

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;
const ILLEGAL_SHEET_CHARS_RE = /[\\/*?:[\]]/g;
const MAX_SHEET_NAME_LEN = 31;

// Excel Indian Rupee (en-IN locale 0x4009) currency format
const INR_NUM_FMT = "[$₹-4009]#,##0.00;-[$₹-4009]#,##0.00;[$₹-4009]0.00";

const EMERALD_HEADER_FILL: Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF065F46" },
};

const EMERALD_SUBHEADER_FILL: Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFE7F3EE" },
};

const ZEBRA_ROW_FILL: Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF7FAF8" },
};

const THIN_BORDER_COLOR = { argb: "FFD2E0D9" };

/**
 * Strips Excel-forbidden characters (`\ / * ? : [ ]`), trims leading/trailing
 * apostrophes and whitespace, truncates cleanly to <=31 characters, and
 * deduplicates case-insensitively (`_2`, `_3`, ...) so long Kerala member/house
 * names never crash ExcelJS.
 */
export function sanitizeWorksheetName(
  rawName: string,
  usedNames: Set<string> = new Set(),
): string {
  const cleaned = rawName
    .replace(ILLEGAL_SHEET_CHARS_RE, " ")
    .replace(/^'+|'+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const baseChars = Array.from(cleaned.length > 0 ? cleaned : "Sheet");
  const initialCandidate = baseChars
    .slice(0, MAX_SHEET_NAME_LEN)
    .join("")
    .trim();
  const baseName = initialCandidate.length > 0 ? initialCandidate : "Sheet";

  if (!usedNames.has(baseName.toLowerCase())) {
    usedNames.add(baseName.toLowerCase());
    return baseName;
  }

  let counter = 2;
  while (counter < 10_000) {
    const suffix = `_${counter}`;
    const maxPrefixLen = Math.max(1, MAX_SHEET_NAME_LEN - suffix.length);
    const prefix = Array.from(baseName)
      .slice(0, maxPrefixLen)
      .join("")
      .trimEnd();
    const candidate = `${prefix || "S"}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }

  const fallback = `Sheet_${Date.now().toString().slice(-6)}`;
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) by prefixing any string
 * beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'`.
 */
export function neutralizeFormulaCell<T>(value: T): T | string {
  if (typeof value === "string" && FORMULA_INJECTION_RE.test(value)) {
    return `'${value}`;
  }
  return value;
}

function safeText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return neutralizeFormulaCell(value);
}

function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

function styleHeaderRow(row: Row): void {
  row.height = 24;
  row.eachCell((cell) => {
    cell.fill = EMERALD_HEADER_FILL;
    cell.font = {
      name: "Calibri",
      size: 11,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF064E3B" } },
      bottom: { style: "medium", color: { argb: "FF064E3B" } },
      left: { style: "thin", color: { argb: "FF064E3B" } },
      right: { style: "thin", color: { argb: "FF064E3B" } },
    };
  });
}

function styleTotalRow(row: Row, currencyCols: number[] = []): void {
  row.height = 22;
  row.eachCell((cell, colNumber) => {
    cell.fill = EMERALD_SUBHEADER_FILL;
    cell.font = {
      name: "Calibri",
      size: 11,
      bold: true,
      color: { argb: "FF064E3B" },
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FF065F46" } },
      bottom: { style: "double", color: { argb: "FF065F46" } },
      left: { style: "thin", color: THIN_BORDER_COLOR },
      right: { style: "thin", color: THIN_BORDER_COLOR },
    };
    if (currencyCols.includes(colNumber)) {
      cell.numFmt = INR_NUM_FMT;
      cell.alignment = { vertical: "middle", horizontal: "right" };
    } else {
      cell.alignment = { vertical: "middle", horizontal: "left" };
    }
  });
}

function styleDataRow(
  row: Row,
  rowIndex: number,
  currencyCols: number[] = [],
): void {
  row.eachCell((cell, colNumber) => {
    if (rowIndex % 2 === 1) {
      cell.fill = ZEBRA_ROW_FILL;
    }
    cell.font = { name: "Calibri", size: 10.5, color: { argb: "FF0D1F1A" } };
    cell.border = {
      top: { style: "thin", color: THIN_BORDER_COLOR },
      bottom: { style: "thin", color: THIN_BORDER_COLOR },
      left: { style: "thin", color: THIN_BORDER_COLOR },
      right: { style: "thin", color: THIN_BORDER_COLOR },
    };
    if (currencyCols.includes(colNumber)) {
      cell.numFmt = INR_NUM_FMT;
      cell.alignment = { vertical: "middle", horizontal: "right" };
    } else {
      cell.alignment = { vertical: "middle", horizontal: "left" };
    }
  });
}

function freezeTopRow(sheet: Worksheet, headerRowNumber: number = 1): void {
  sheet.views = [{ state: "frozen", ySplit: headerRowNumber }];
}

function createBaseWorkbook(title: string): Workbook {
  const wb = new Workbook();
  wb.creator = "Mahallu Fund v2";
  wb.lastModifiedBy = "Mahallu Fund Reporting Engine";
  wb.created = new Date();
  wb.modified = new Date();
  wb.title = safeText(title);
  return wb;
}

async function workbookToNodeBuffer(wb: Workbook): Promise<Buffer> {
  const raw = (await wb.xlsx.writeBuffer()) as unknown;
  if (Buffer.isBuffer(raw)) {
    return raw;
  }
  if (raw instanceof Uint8Array) {
    return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return Buffer.from(raw as ArrayBuffer);
}

// ============================================================================
// 1. CASHBOOK WORKBOOK BUILDER (Monthly or Yearly + Transactions)
// ============================================================================

export interface BuildCashbookWorkbookInput {
  organization: OrganizationSettingsDto;
  periodLabel: string;
  summary: CashbookSummary;
  yearly?: YearlyCashbookReport | null;
  entries: CashbookEntryRow[];
  sheetNamePrefix?: string;
}

export async function buildCashbookWorkbook(
  input: BuildCashbookWorkbookInput,
): Promise<Buffer> {
  const wb = createBaseWorkbook(
    `${input.organization.mahalluNameEn} - Cashbook ${input.periodLabel}`,
  );
  const usedNames = new Set<string>();

  // Sheet 1: Cashbook Summary (Payment Methods + 6 V1 Fund Categories)
  const summarySheetName = sanitizeWorksheetName(
    input.sheetNamePrefix
      ? `${input.sheetNamePrefix} Summary`
      : "Cashbook Summary",
    usedNames,
  );
  const summarySheet = wb.addWorksheet(summarySheetName);
  summarySheet.columns = [
    { key: "col1", width: 32 },
    { key: "col2", width: 20 },
    { key: "col3", width: 20 },
    { key: "col4", width: 20 },
    { key: "col5", width: 20 },
    { key: "col6", width: 14 },
    { key: "col7", width: 14 },
  ];

  const headerRow = summarySheet.addRow([
    safeText("Payment Mode / Treasury Account"),
    safeText("Opening Balance (₹)"),
    safeText("Period Inflows (₹)"),
    safeText("Period Outflows (₹)"),
    safeText("Closing Balance (₹)"),
    safeText("Receipts"),
    safeText("Vouchers"),
  ]);
  styleHeaderRow(headerRow);
  freezeTopRow(summarySheet, 1);

  PAYMENT_METHODS.forEach((method, idx) => {
    const m = input.summary.byPaymentMethod[method];
    const row = summarySheet.addRow([
      safeText(
        `${PAYMENT_METHOD_LABELS[method].en} (${PAYMENT_METHOD_LABELS[method].ml})`,
      ),
      paiseToRupees(m.openingBalancePaise),
      paiseToRupees(m.inflowsPaise),
      paiseToRupees(m.outflowsPaise),
      paiseToRupees(m.closingBalancePaise),
      m.receiptCount,
      m.expenseCount,
    ]);
    styleDataRow(row, idx, [2, 3, 4, 5]);
  });

  const methodTotalRow = summarySheet.addRow([
    safeText(`TOTAL (${input.periodLabel})`),
    paiseToRupees(input.summary.openingBalancePaise),
    paiseToRupees(input.summary.periodInflowsPaise),
    paiseToRupees(input.summary.periodOutflowsPaise),
    paiseToRupees(input.summary.closingBalancePaise),
    input.summary.receiptCount,
    input.summary.expenseCount,
  ]);
  styleTotalRow(methodTotalRow, [2, 3, 4, 5]);

  summarySheet.addRow([]);
  const fundHdr = summarySheet.addRow([
    safeText("Fund Category (EN)"),
    safeText("Fund Category (ML)"),
    safeText("Period Inflows (₹)"),
    safeText("Period Outflows (₹)"),
    safeText("Net Movement (₹)"),
    safeText("Receipts"),
    safeText("Vouchers"),
  ]);
  styleHeaderRow(fundHdr);

  input.summary.byFundCategory.forEach((fund, idx) => {
    const row = summarySheet.addRow([
      safeText(fund.nameEn),
      safeText(fund.nameMl),
      paiseToRupees(fund.inflowsPaise),
      paiseToRupees(fund.outflowsPaise),
      paiseToRupees(fund.netPaise),
      fund.receiptCount,
      fund.expenseCount,
    ]);
    styleDataRow(row, idx, [3, 4, 5]);
  });

  if (input.summary.unallocatedOutflowsPaise > 0) {
    const unallocRow = summarySheet.addRow([
      safeText("General / Unallocated Expenses"),
      safeText("പൊതു ചെലവുകൾ"),
      0,
      paiseToRupees(input.summary.unallocatedOutflowsPaise),
      paiseToRupees(-input.summary.unallocatedOutflowsPaise),
      0,
      0,
    ]);
    styleDataRow(unallocRow, input.summary.byFundCategory.length, [3, 4, 5]);
  }

  summarySheet.addRow([]);
  summarySheet.addRow([
    safeText("Organization"),
    safeText(
      `${input.organization.mahalluNameEn} | ${input.organization.mahalluNameMl}`,
    ),
  ]);
  summarySheet.addRow([
    safeText("Period (IST Half-Open Bounds)"),
    safeText(`${input.summary.startDate} to < ${input.summary.endDate}`),
  ]);

  // Sheet 2: Yearly 12-Month Breakdown (when yearly report is supplied)
  if (input.yearly) {
    const yearlySheet = wb.addWorksheet(
      sanitizeWorksheetName(`Yearly ${input.yearly.year}`, usedNames),
    );
    yearlySheet.columns = [
      { key: "month", width: 24 },
      { key: "opening", width: 20 },
      { key: "inflows", width: 20 },
      { key: "outflows", width: 20 },
      { key: "net", width: 20 },
      { key: "closing", width: 20 },
      { key: "cash", width: 18 },
      { key: "upi", width: 18 },
      { key: "rcpts", width: 12 },
      { key: "vchs", width: 12 },
    ];

    const yHdr = yearlySheet.addRow([
      safeText("Month"),
      safeText("Opening Balance (₹)"),
      safeText("Inflows (₹)"),
      safeText("Outflows (₹)"),
      safeText("Net Movement (₹)"),
      safeText("Closing Balance (₹)"),
      safeText("Cash Inflows (₹)"),
      safeText("UPI Inflows (₹)"),
      safeText("Receipts"),
      safeText("Vouchers"),
    ]);
    styleHeaderRow(yHdr);
    freezeTopRow(yearlySheet, 1);

    input.yearly.months.forEach((m, idx) => {
      const row = yearlySheet.addRow([
        safeText(`${m.labelEn} (${m.labelMl})`),
        paiseToRupees(m.openingBalancePaise),
        paiseToRupees(m.inflowsPaise),
        paiseToRupees(m.outflowsPaise),
        paiseToRupees(m.netMovementPaise),
        paiseToRupees(m.closingBalancePaise),
        paiseToRupees(m.cashInflowsPaise),
        paiseToRupees(m.upiInflowsPaise),
        m.receiptCount,
        m.expenseCount,
      ]);
      styleDataRow(row, idx, [2, 3, 4, 5, 6, 7, 8]);
    });

    const ann = input.yearly.annualSummary;
    const yTotal = yearlySheet.addRow([
      safeText(`ANNUAL TOTAL (${input.yearly.year})`),
      paiseToRupees(ann.openingBalancePaise),
      paiseToRupees(ann.periodInflowsPaise),
      paiseToRupees(ann.periodOutflowsPaise),
      paiseToRupees(ann.netMovementPaise),
      paiseToRupees(ann.closingBalancePaise),
      paiseToRupees(ann.byPaymentMethod.CASH.inflowsPaise),
      paiseToRupees(ann.byPaymentMethod.UPI.inflowsPaise),
      ann.receiptCount,
      ann.expenseCount,
    ]);
    styleTotalRow(yTotal, [2, 3, 4, 5, 6, 7, 8]);
  }

  // Sheet 3: Transactions Ledger
  const txSheet = wb.addWorksheet(
    sanitizeWorksheetName("Transactions", usedNames),
  );
  txSheet.columns = [
    { key: "date", width: 15 },
    { key: "type", width: 12 },
    { key: "ref", width: 16 },
    { key: "party", width: 30 },
    { key: "fund", width: 28 },
    { key: "mode", width: 16 },
    { key: "utr", width: 22 },
    { key: "inflow", width: 18 },
    { key: "outflow", width: 18 },
    { key: "remarks", width: 32 },
    { key: "by", width: 22 },
  ];

  const txHdr = txSheet.addRow([
    safeText("Date (IST)"),
    safeText("Type"),
    safeText("Ref #"),
    safeText("Member / Voucher Title"),
    safeText("Fund / Category"),
    safeText("Payment Mode"),
    safeText("UTR / Reference"),
    safeText("Inflow (₹)"),
    safeText("Outflow (₹)"),
    safeText("Remarks"),
    safeText("Recorded By"),
  ]);
  styleHeaderRow(txHdr);
  freezeTopRow(txSheet, 1);

  input.entries.forEach((entry, idx) => {
    const row = txSheet.addRow([
      safeText(entry.date),
      safeText(entry.entryType),
      safeText(entry.referenceNumber),
      safeText(entry.partyOrTitle),
      safeText(entry.categorySummaryEn),
      safeText(PAYMENT_METHOD_LABELS[entry.paymentMethod].en),
      safeText(entry.utrOrRef),
      paiseToRupees(entry.inflowPaise),
      paiseToRupees(entry.outflowPaise),
      safeText(entry.remarks),
      safeText(entry.recordedByName),
    ]);
    styleDataRow(row, idx, [8, 9]);
  });

  return workbookToNodeBuffer(wb);
}

// ============================================================================
// 2. MONTHLY VARI DUES REGISTER WORKBOOK BUILDER
// ============================================================================

export interface BuildDuesWorkbookInput {
  organization: OrganizationSettingsDto;
  dues: DuesRegisterReport;
}

export async function buildDuesWorkbook(
  input: BuildDuesWorkbookInput,
): Promise<Buffer> {
  const periodLabel = `${input.dues.year}-${String(input.dues.month).padStart(2, "0")}`;
  const wb = createBaseWorkbook(
    `${input.organization.mahalluNameEn} - Dues Register ${periodLabel}`,
  );
  const usedNames = new Set<string>();

  // Sheet 1: Member Dues Register
  const memberSheet = wb.addWorksheet(
    sanitizeWorksheetName(`Dues ${periodLabel}`, usedNames),
  );
  memberSheet.columns = [
    { key: "code", width: 14 },
    { key: "nameEn", width: 30 },
    { key: "nameMl", width: 28 },
    { key: "house", width: 28 },
    { key: "ward", width: 10 },
    { key: "houseNo", width: 12 },
    { key: "due", width: 16 },
    { key: "paid", width: 16 },
    { key: "pending", width: 16 },
    { key: "overpaid", width: 16 },
    { key: "status", width: 14 },
  ];

  const mHdr = memberSheet.addRow([
    safeText("Member Code"),
    safeText("Member Name (EN)"),
    safeText("Member Name (ML)"),
    safeText("House Name"),
    safeText("Ward"),
    safeText("House No"),
    safeText("Monthly Due (₹)"),
    safeText("Paid (₹)"),
    safeText("Pending (₹)"),
    safeText("Overpaid (₹)"),
    safeText("Status"),
  ]);
  styleHeaderRow(mHdr);
  freezeTopRow(memberSheet, 1);

  input.dues.rows.forEach((item, idx) => {
    const row = memberSheet.addRow([
      safeText(item.memberCode),
      safeText(item.nameEn),
      safeText(item.nameMl),
      safeText(item.houseNameEn),
      safeText(item.wardNo),
      safeText(item.houseNo),
      paiseToRupees(item.duePaise),
      paiseToRupees(item.paidPaise),
      paiseToRupees(item.pendingPaise),
      paiseToRupees(item.overpaidPaise),
      safeText(item.paymentStatus),
    ]);
    styleDataRow(row, idx, [7, 8, 9, 10]);
  });

  const totalRow = memberSheet.addRow([
    safeText("TOTAL"),
    safeText(`${input.dues.memberCount} Members`),
    safeText(
      `Paid: ${input.dues.paidCount} | Partial: ${input.dues.partialCount} | Unpaid: ${input.dues.unpaidCount}`,
    ),
    safeText(""),
    safeText(input.dues.wardNo ?? "ALL"),
    safeText(""),
    paiseToRupees(input.dues.totalDuePaise),
    paiseToRupees(input.dues.totalPaidPaise),
    paiseToRupees(input.dues.totalPendingPaise),
    paiseToRupees(input.dues.totalOverpaidPaise),
    safeText(""),
  ]);
  styleTotalRow(totalRow, [7, 8, 9, 10]);

  // Sheet 2: Ward Summary
  const wardSheet = wb.addWorksheet(
    sanitizeWorksheetName("Ward Summary", usedNames),
  );
  wardSheet.columns = [
    { key: "ward", width: 18 },
    { key: "members", width: 14 },
    { key: "paidCount", width: 12 },
    { key: "partialCount", width: 12 },
    { key: "unpaidCount", width: 12 },
    { key: "due", width: 18 },
    { key: "paid", width: 18 },
    { key: "pending", width: 18 },
  ];

  const wHdr = wardSheet.addRow([
    safeText("Ward"),
    safeText("Members"),
    safeText("Paid"),
    safeText("Partial"),
    safeText("Unpaid"),
    safeText("Total Due (₹)"),
    safeText("Total Paid (₹)"),
    safeText("Total Pending (₹)"),
  ]);
  styleHeaderRow(wHdr);
  freezeTopRow(wardSheet, 1);

  input.dues.wardBreakdown.forEach((w, idx) => {
    const row = wardSheet.addRow([
      safeText(w.wardNo),
      w.memberCount,
      w.paidCount,
      w.partialCount,
      w.unpaidCount,
      paiseToRupees(w.totalDuePaise),
      paiseToRupees(w.totalPaidPaise),
      paiseToRupees(w.totalPendingPaise),
    ]);
    styleDataRow(row, idx, [6, 7, 8]);
  });

  return workbookToNodeBuffer(wb);
}

// ============================================================================
// 3. MEMBER LEDGER WORKBOOK BUILDER (Safe >35-char Kerala Names)
// ============================================================================

export async function buildMemberWorkbook(
  ledger: MemberLedgerExportData,
): Promise<Buffer> {
  const wb = createBaseWorkbook(
    `${ledger.organization.mahalluNameEn} - Member Ledger - ${ledger.member.nameEn}`,
  );
  const usedNames = new Set<string>();

  // Sheet 1: Monthly Vari Schedule (sanitizes >31-char Kerala member names safely!)
  const scheduleSheet = wb.addWorksheet(
    sanitizeWorksheetName(`${ledger.member.nameEn} Ledger`, usedNames),
  );
  scheduleSheet.columns = [
    { key: "period", width: 18 },
    { key: "periodMl", width: 20 },
    { key: "due", width: 18 },
    { key: "paid", width: 18 },
    { key: "pending", width: 18 },
    { key: "status", width: 18 },
    { key: "note", width: 28 },
  ];

  const sHdr = scheduleSheet.addRow([
    safeText("Billing Month (EN)"),
    safeText("Billing Month (ML)"),
    safeText("Scheduled Due (₹)"),
    safeText("Paid (₹)"),
    safeText("Pending (₹)"),
    safeText("Status"),
    safeText("Notes"),
  ]);
  styleHeaderRow(sHdr);
  freezeTopRow(scheduleSheet, 1);

  ledger.monthlyVariSchedule.forEach((m, idx) => {
    const row = scheduleSheet.addRow([
      safeText(m.periodLabelEn),
      safeText(m.periodLabelMl),
      paiseToRupees(m.duePaise),
      paiseToRupees(m.paidPaise),
      paiseToRupees(m.pendingPaise),
      safeText(m.status),
      safeText(m.isAdvanceMonth ? "Advance payment" : ""),
    ]);
    styleDataRow(row, idx, [3, 4, 5]);
  });

  const sTotal = scheduleSheet.addRow([
    safeText("SUMMARY TO DATE"),
    safeText(ledger.member.nameEn),
    paiseToRupees(ledger.totals.totalDueToDatePaise),
    paiseToRupees(ledger.totals.totalVariPaidPaise),
    paiseToRupees(ledger.totals.totalPendingToDatePaise),
    safeText(`Advance: ₹${(ledger.totals.totalAdvancePaidPaise / 100).toFixed(2)}`),
    safeText(
      `Other Funds: ₹${(ledger.totals.totalOtherFundsPaidPaise / 100).toFixed(2)}`,
    ),
  ]);
  styleTotalRow(sTotal, [3, 4, 5]);

  // Sheet 2: Itemized Receipts History (deduplicates >31-char name collisions automatically!)
  const receiptsSheet = wb.addWorksheet(
    sanitizeWorksheetName(`${ledger.member.nameEn} Receipts`, usedNames),
  );
  receiptsSheet.columns = [
    { key: "rcptNo", width: 16 },
    { key: "bookPage", width: 14 },
    { key: "paidDate", width: 14 },
    { key: "status", width: 12 },
    { key: "mode", width: 16 },
    { key: "utr", width: 22 },
    { key: "funds", width: 34 },
    { key: "amount", width: 18 },
    { key: "collector", width: 22 },
    { key: "remarks", width: 32 },
  ];

  const rHdr = receiptsSheet.addRow([
    safeText("Receipt #"),
    safeText("Book / Page"),
    safeText("Paid Date (IST)"),
    safeText("Status"),
    safeText("Mode"),
    safeText("UTR / Ref"),
    safeText("Allocations"),
    safeText("Total (₹)"),
    safeText("Collected By"),
    safeText("Remarks"),
  ]);
  styleHeaderRow(rHdr);
  freezeTopRow(receiptsSheet, 1);

  ledger.receipts.forEach((r, idx) => {
    const allocDesc = r.allocations
      .map((a) =>
        a.billingYear && a.billingMonth
          ? `${a.fundNameEn} (${a.periodLabelEn}): ₹${(a.allocatedPaise / 100).toFixed(2)}`
          : `${a.fundNameEn}: ₹${(a.allocatedPaise / 100).toFixed(2)}`,
      )
      .join("; ");

    const row = receiptsSheet.addRow([
      safeText(r.receiptNo !== null ? `#${r.receiptNo}` : `Legacy #${r.id}`),
      safeText(`B${r.bookNo}/P${r.pageNo}`),
      safeText(r.paidDate),
      safeText(r.status),
      safeText(PAYMENT_METHOD_LABELS[r.paymentMethod].en),
      safeText(r.utrReference),
      safeText(allocDesc),
      paiseToRupees(r.totalAmountPaise),
      safeText(r.collectorName),
      safeText(r.remarks),
    ]);
    styleDataRow(row, idx, [8]);
  });

  const rTotal = receiptsSheet.addRow([
    safeText("POSTED TOTAL"),
    safeText(`${ledger.totals.postedReceiptCount} Posted`),
    safeText(`${ledger.totals.voidedReceiptCount} Voided`),
    safeText(""),
    safeText(""),
    safeText(""),
    safeText(
      `${ledger.member.houseNameEn}${ledger.member.wardNo ? ` (Ward ${ledger.member.wardNo})` : ""}`,
    ),
    paiseToRupees(ledger.totals.totalPostedReceiptsPaise),
    safeText(""),
    safeText(""),
  ]);
  styleTotalRow(rTotal, [8]);

  return workbookToNodeBuffer(wb);
}

// ============================================================================
// 4. AUDIT LOG WORKBOOK BUILDER (Formula-Safe JSON & Actor Fields)
// ============================================================================

export interface BuildAuditWorkbookInput {
  organization: OrganizationSettingsDto;
  logs: AuditLogItem[];
  filtersLabel?: string;
}

export async function buildAuditWorkbook(
  input: BuildAuditWorkbookInput,
): Promise<Buffer> {
  const wb = createBaseWorkbook(
    `${input.organization.mahalluNameEn} - Audit Log`,
  );
  const usedNames = new Set<string>();

  const sheet = wb.addWorksheet(
    sanitizeWorksheetName("Audit Log", usedNames),
  );
  sheet.columns = [
    { key: "id", width: 10 },
    { key: "ts", width: 22 },
    { key: "actor", width: 24 },
    { key: "role", width: 18 },
    { key: "action", width: 24 },
    { key: "entityType", width: 18 },
    { key: "entityId", width: 22 },
    { key: "requestId", width: 38 },
    { key: "before", width: 42 },
    { key: "after", width: 42 },
  ];

  const hdr = sheet.addRow([
    safeText("ID"),
    safeText("Timestamp (IST)"),
    safeText("Actor"),
    safeText("Role"),
    safeText("Action"),
    safeText("Entity Type"),
    safeText("Entity ID"),
    safeText("Request ID"),
    safeText("Before State"),
    safeText("After State"),
  ]);
  styleHeaderRow(hdr);
  freezeTopRow(sheet, 1);

  input.logs.forEach((log, idx) => {
    const row = sheet.addRow([
      log.id,
      safeText(formatDateIst(log.createdAt, "en")),
      safeText(log.actorName ?? log.actorUserId ?? "System"),
      safeText(log.actorRole ?? ""),
      safeText(log.action),
      safeText(log.entityType),
      safeText(log.entityId),
      safeText(log.requestId),
      safeText(log.beforeState ? JSON.stringify(log.beforeState) : ""),
      safeText(log.afterState ? JSON.stringify(log.afterState) : ""),
    ]);
    styleDataRow(row, idx);
  });

  if (input.filtersLabel) {
    sheet.addRow([]);
    sheet.addRow([safeText("Applied Filters"), safeText(input.filtersLabel)]);
  }

  return workbookToNodeBuffer(wb);
}
