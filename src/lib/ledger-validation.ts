import { z } from "zod";
import { formatInrFromPaise, getCurrentIstDateString } from "@/lib/dates";

// ============================================================================
// CONSTANTS & CLIENT-SAFE TYPES (Zero Drizzle/Node imports for Client bundling)
// ============================================================================

export const LEDGER_PAYMENT_METHODS = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
] as const;

export type LedgerPaymentMethod = (typeof LEDGER_PAYMENT_METHODS)[number];

export const LEDGER_STATUSES_LIST = ["POSTED", "VOIDED"] as const;
export type LedgerStatusType = (typeof LEDGER_STATUSES_LIST)[number];

export const PAYMENT_METHOD_LABELS: Record<
  LedgerPaymentMethod,
  { en: string; shortEn: string; ml: string }
> = {
  CASH: { en: "Cash", shortEn: "Cash", ml: "പണം" },
  UPI: { en: "UPI / GPay", shortEn: "UPI / GPay", ml: "യു.പി.ഐ / ജിപേ" },
  BANK_TRANSFER: {
    en: "Bank Transfer",
    shortEn: "Bank",
    ml: "ബാങ്ക് ട്രാൻസ്ഫർ",
  },
  CHEQUE: { en: "Cheque", shortEn: "Cheque", ml: "ചെക്ക്" },
};

export const EXPENSE_CATEGORIES = [
  "Salary",
  "Electricity/Water",
  "Maintenance",
  "Charity/Zakat Payout",
  "Events",
  "Misc",
] as const;

export const MAX_SINGLE_AMOUNT_PAISE = 10_000_000_00; // ₹1,00,00,000
export const MAX_OPENING_BALANCE_PAISE = 100_000_000_00; // ₹10,00,00,000
export const PRIVATE_STORAGE_KEY_PATTERN = /^[a-zA-Z0-9/_.-]{3,200}$/;
export const UPI_VPA_PATTERN = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;
export const INDIAN_E164_PHONE_PATTERN = /^\+91[6-9][0-9]{9}$/;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatBillingPeriodLabel(year: number, month: number): string {
  const shortMonth = MONTH_SHORT_NAMES[month - 1] ?? String(month);
  return `${shortMonth} ${year}`;
}

export function isValidIsoDateString(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isDateNotAfterTodayIst(value: string): boolean {
  return value <= getCurrentIstDateString();
}

/**
 * Validates that an expense bill attachment key is a strict private storage object path:
 * - Never starts with `http://`, `https://`, `//`, or `/`
 * - Never contains `..` path traversal segments
 * - Matches `^[a-zA-Z0-9/_.-]{3,200}$`
 */
export function isValidPrivateBillAttachmentKey(value: string): boolean {
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/")
  ) {
    return false;
  }
  if (trimmed.includes("..")) {
    return false;
  }
  return PRIVATE_STORAGE_KEY_PATTERN.test(trimmed);
}

// ============================================================================
// PURE-TS FIPS 180-4 SHA-256 & DETERMINISTIC RFC-4122 BATCH ITEM UUID
// Runs identically in Node.js, Edge, Vitest, and Browser bundles.
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(input: string): Uint8Array {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

/**
 * Derives a deterministic RFC-4122-valid UUID (version 5, variant 10xx) via SHA-256
 * of `${batchIdempotencyKey}:${index}` so PostgreSQL `UUID` columns accept it cleanly
 * and batch retries produce identical per-item idempotency keys.
 */
export function deriveDeterministicBatchItemUuid(
  batchIdempotencyKey: string,
  index: number,
): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Batch item index must be a non-negative integer; received ${index}`);
  }

  const digest = sha256Bytes(`${batchIdempotencyKey.trim().toLowerCase()}:${index}`);
  const bytes = digest.slice(0, 16);

  // Set RFC-4122 version 5 (0101) and variant (10xx)
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// ============================================================================
// ZOD SCHEMAS (LOCKED TO SHARED CONTRACTS v1.1)
// ============================================================================

const uuidFieldSchema = z
  .string()
  .trim()
  .pipe(z.uuid("A valid UUID idempotency key is required."));

const optionalTrimmedString = (maxLen: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLen, `${label} must not exceed ${maxLen} characters.`)
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null));

const validIsoDateSchema = (label: string) =>
  z
    .string()
    .trim()
    .refine(isValidIsoDateString, {
      message: `${label} must be a valid calendar date (YYYY-MM-DD).`,
    });

const istDateNotFutureSchema = (label: string) =>
  validIsoDateSchema(label).refine(isDateNotAfterTodayIst, {
    message: `${label} cannot be in the future (Asia/Kolkata IST).`,
  });

export const receiptAllocationInputSchema = z
  .object({
    fundCategoryCode: z
      .string()
      .trim()
      .min(1, "Fund category code is required.")
      .max(40, "Fund category code is too long."),
    billingYear: z
      .number()
      .int("Billing year must be a whole number.")
      .min(2000, "Billing year must be 2000 or later.")
      .max(2100, "Billing year must be 2100 or earlier.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    billingMonth: z
      .number()
      .int("Billing month must be a whole number.")
      .min(1, "Billing month must be between 1 and 12.")
      .max(12, "Billing month must be between 1 and 12.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    amountPaise: z
      .number()
      .int("Amount must be integer paise.")
      .positive("Amount must be greater than zero.")
      .max(
        MAX_SINGLE_AMOUNT_PAISE,
        "Single allocation cannot exceed ₹1,00,00,000.",
      ),
  })
  .refine((val) => (val.billingYear === null) === (val.billingMonth === null), {
    message:
      "Billing year and billing month must both be provided or both omitted.",
    path: ["billingMonth"],
  });

const allocationsArraySchema = z
  .array(receiptAllocationInputSchema)
  .min(1, "At least one fund allocation is required.")
  .max(36, "A single receipt cannot contain more than 36 allocations.")
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const key = `${item.fundCategoryCode}:${item.billingYear ?? 0}:${item.billingMonth ?? 0}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index],
          message:
            "Duplicate fund and billing period inside the same receipt.",
        });
      }
      seen.add(key);
    });
  });

const receiptBodyShape = {
  memberId: z
    .number()
    .int("Member ID must be a whole number.")
    .positive("Select a valid member."),
  paymentMethod: z.enum(LEDGER_PAYMENT_METHODS, {
    error: "Select a valid payment method.",
  }),
  utrReference: optionalTrimmedString(64, "UTR / reference number"),
  paidDate: istDateNotFutureSchema("Payment date"),
  remarks: optionalTrimmedString(300, "Remarks"),
  allowAdvance: z.boolean().optional().default(false),
  allocations: allocationsArraySchema,
};

export const recordReceiptSchema = z.object({
  idempotencyKey: uuidFieldSchema,
  ...receiptBodyShape,
});

export type RecordReceiptInput = z.input<typeof recordReceiptSchema>;
export type ParsedRecordReceiptInput = z.output<typeof recordReceiptSchema>;

export const batchReceiptItemSchema = z.object({
  idempotencyKey: uuidFieldSchema.optional(),
  ...receiptBodyShape,
});

export type BatchReceiptItemInput = z.input<typeof batchReceiptItemSchema>;

export const recordBatchReceiptsSchema = z.object({
  batchIdempotencyKey: uuidFieldSchema,
  items: z
    .array(batchReceiptItemSchema)
    .min(1, "Batch must contain at least 1 receipt item.")
    .max(60, "Batch cannot exceed 60 receipts per atomic submission."),
});

export type RecordBatchReceiptsInput = z.input<typeof recordBatchReceiptsSchema>;

export const getReceiptDetailSchema = z.object({
  receiptId: z
    .number({ error: "Receipt ID must be a positive integer." })
    .int("Receipt ID must be a positive integer.")
    .positive("Receipt ID must be a positive integer.")
    .max(Number.MAX_SAFE_INTEGER, "Receipt ID exceeds safe integer bounds."),
});

export type GetReceiptDetailInput = z.input<typeof getReceiptDetailSchema>;

export const voidReceiptSchema = z.object({
  receiptId: z
    .number()
    .int("Receipt ID must be a whole number.")
    .positive("Valid receipt ID is required."),
  voidReason: z
    .string()
    .trim()
    .min(10, "Void reason must be at least 10 characters.")
    .max(300, "Void reason must not exceed 300 characters."),
});

export type VoidReceiptInput = z.input<typeof voidReceiptSchema>;

export const listReceiptsSchema = z
  .object({
    page: z.number().int().min(1).optional().default(1),
    pageSize: z.number().int().min(1).max(100).optional().default(25),
    status: z.enum(LEDGER_STATUSES_LIST).optional(),
    paymentMethod: z.enum(LEDGER_PAYMENT_METHODS).optional(),
    fromDate: validIsoDateSchema("From date").optional(),
    toDate: validIsoDateSchema("To date").optional(),
    memberId: z.number().int().positive().optional(),
    receiptNo: z.number().int().positive().optional(),
    query: z
      .string()
      .trim()
      .max(100, "Search query is too long.")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
  })
  .refine(
    (data) =>
      !data.fromDate || !data.toDate || data.fromDate <= data.toDate,
    {
      message: "From date cannot be after To date.",
      path: ["toDate"],
    },
  );

export type ListReceiptsInput = z.input<typeof listReceiptsSchema>;

export const listPendingForCollectionSchema = z.object({
  page: z.number().int().min(1).optional().default(1),
  pageSize: z.number().int().min(1).max(100).optional().default(25),
  query: z
    .string()
    .trim()
    .max(100, "Search query is too long.")
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  wardNo: z
    .string()
    .trim()
    .max(32, "Ward number is too long.")
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  onlyPending: z.boolean().optional().default(false),
});

export type ListPendingForCollectionInput = z.input<
  typeof listPendingForCollectionSchema
>;

export const recordExpenseSchema = z.object({
  idempotencyKey: uuidFieldSchema,
  title: z
    .string()
    .trim()
    .min(3, "Expense title must be at least 3 characters.")
    .max(120, "Expense title must not exceed 120 characters."),
  category: z
    .string()
    .trim()
    .min(2, "Expense category must be at least 2 characters.")
    .max(60, "Expense category must not exceed 60 characters."),
  fundCategoryCode: optionalTrimmedString(40, "Fund category"),
  amountPaise: z
    .number()
    .int("Expense amount must be integer paise.")
    .positive("Expense amount must be greater than zero.")
    .max(
      MAX_SINGLE_AMOUNT_PAISE,
      "Single expense cannot exceed ₹1,00,00,000.",
    ),
  paymentMethod: z.enum(LEDGER_PAYMENT_METHODS, {
    error: "Select a valid payment method.",
  }),
  referenceNo: optionalTrimmedString(64, "Reference number"),
  expenseDate: istDateNotFutureSchema("Expense date"),
  billAttachmentKey: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine(
      (val) => val === null || isValidPrivateBillAttachmentKey(val),
      {
        message:
          "Bill attachment key must be a private storage path (3–200 safe chars, no URLs or '..').",
      },
    ),
  description: optionalTrimmedString(500, "Description"),
});

export type RecordExpenseInput = z.input<typeof recordExpenseSchema>;

export const voidExpenseSchema = z.object({
  expenseId: z
    .number()
    .int("Expense ID must be a whole number.")
    .positive("Valid expense ID is required."),
  voidReason: z
    .string()
    .trim()
    .min(10, "Void reason must be at least 10 characters.")
    .max(300, "Void reason must not exceed 300 characters."),
});

export type VoidExpenseInput = z.input<typeof voidExpenseSchema>;

export const listExpensesSchema = z
  .object({
    page: z.number().int().min(1).optional().default(1),
    pageSize: z.number().int().min(1).max(100).optional().default(25),
    category: z
      .string()
      .trim()
      .max(60)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    paymentMethod: z.enum(LEDGER_PAYMENT_METHODS).optional(),
    status: z.enum(LEDGER_STATUSES_LIST).optional(),
    fromDate: validIsoDateSchema("From date").optional(),
    toDate: validIsoDateSchema("To date").optional(),
    query: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
  })
  .refine(
    (data) =>
      !data.fromDate || !data.toDate || data.fromDate <= data.toDate,
    {
      message: "From date cannot be after To date.",
      path: ["toDate"],
    },
  );

export type ListExpensesInput = z.input<typeof listExpensesSchema>;

export const upsertOpeningBalanceSchema = z.object({
  asOfDate: validIsoDateSchema("As-of date"),
  paymentMethod: z.enum(LEDGER_PAYMENT_METHODS, {
    error: "Select a valid payment method.",
  }),
  fundCategoryCode: optionalTrimmedString(40, "Fund category"),
  balancePaise: z
    .number()
    .int("Opening balance must be integer paise.")
    .min(
      -MAX_OPENING_BALANCE_PAISE,
      "Opening balance exceeds minimum supported range.",
    )
    .max(
      MAX_OPENING_BALANCE_PAISE,
      "Opening balance exceeds maximum supported range.",
    ),
  notes: optionalTrimmedString(300, "Notes"),
});

export type UpsertOpeningBalanceInput = z.input<
  typeof upsertOpeningBalanceSchema
>;

// ============================================================================
// UPI DEEP-LINK URI & SAFE WHATSAPP RECEIPT URL BUILDERS
// ============================================================================

export interface BuildUpiPayUriParams {
  vpa: string | null | undefined;
  payeeName?: string | null;
  amountPaise?: number | bigint | null;
  note?: string | null;
  txnRef?: string | null;
}

function sanitizeInlineText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Constructs a safe NPCI `upi://pay?...` URI for zero-fee QR code generation.
 * Returns `null` if `vpa` is unset or fails VPA format validation.
 */
export function buildUpiPayUri(params: BuildUpiPayUriParams): string | null {
  const cleanVpa = params.vpa?.trim() ?? "";
  if (!cleanVpa || !UPI_VPA_PATTERN.test(cleanVpa)) {
    return null;
  }

  const payee = sanitizeInlineText(
    params.payeeName?.trim() || "Mahallu Fund",
    80,
  );

  const queryParts: string[] = [
    `pa=${encodeURIComponent(cleanVpa)}`,
    `pn=${encodeURIComponent(payee)}`,
  ];

  if (params.amountPaise !== undefined && params.amountPaise !== null) {
    const amountBig =
      typeof params.amountPaise === "bigint"
        ? params.amountPaise
        : Number.isSafeInteger(params.amountPaise)
          ? BigInt(params.amountPaise)
          : null;

    if (amountBig !== null && amountBig > 0n) {
      const whole = amountBig / 100n;
      const frac = (amountBig % 100n).toString().padStart(2, "0");
      queryParts.push(`am=${whole.toString()}.${frac}`);
    }
  }

  queryParts.push("cu=INR");

  if (params.note && params.note.trim().length > 0) {
    const cleanNote = sanitizeInlineText(params.note, 80);
    if (cleanNote.length > 0) {
      queryParts.push(`tn=${encodeURIComponent(cleanNote)}`);
    }
  }

  if (params.txnRef && params.txnRef.trim().length > 0) {
    const cleanRef = params.txnRef
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 35);
    if (cleanRef.length > 0) {
      queryParts.push(`tr=${encodeURIComponent(cleanRef)}`);
    }
  }

  return `upi://pay?${queryParts.join("&")}`;
}

export interface BuildSafeWhatsAppReceiptUrlParams {
  phoneE164: string | null | undefined;
  hasWhatsAppConsent: boolean;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  memberName: string;
  totalPaise: number | bigint;
  paidDate: string;
  paymentMethod: LedgerPaymentMethod | string;
  mahalluName: string;
}

/**
 * Strips any URL scheme, localhost reference, or internal admin route segments
 * so no internal/admin URL can ever appear in a WhatsApp receipt message.
 */
function stripUnsafeUrlFragments(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\/\/\S+/g, "")
    .replace(/\blocalhost(?::\d+)?\S*/gi, "")
    .replace(/\/(?:dashboard|receipts|collections|expenses|members|users|audit|api)\b\S*/gi, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Builds a DPDP-compliant, consent-gated `https://wa.me/91XXXXXXXXXX?text=...` URL.
 * - Returns `null` if `!hasWhatsAppConsent` or `phoneE164` is missing/invalid.
 * - Strips `+` to E.164 digits (`91XXXXXXXXXX`).
 * - Guarantees ZERO internal/admin URLs (`http://`, `https://`, `localhost`, `/dashboard`, `/receipts`)
 *   inside the message body. Safe for `window.open(url, "_blank", "noopener,noreferrer")`.
 */
export function buildSafeWhatsAppReceiptUrl(
  params: BuildSafeWhatsAppReceiptUrlParams,
): string | null {
  if (!params.hasWhatsAppConsent) {
    return null;
  }

  const normalizedPhone = params.phoneE164?.trim() ?? "";
  if (!INDIAN_E164_PHONE_PATTERN.test(normalizedPhone)) {
    return null;
  }

  const waDigits = normalizedPhone.slice(1); // strips '+' -> 91XXXXXXXXXX
  const safeMahallu =
    stripUnsafeUrlFragments(params.mahalluName) || "Mahallu Jama-ath";
  const safeMember =
    stripUnsafeUrlFragments(params.memberName) || "Mahallu Member";
  const safeDate = stripUnsafeUrlFragments(params.paidDate);

  const methodMeta =
    PAYMENT_METHOD_LABELS[params.paymentMethod as LedgerPaymentMethod];
  const safeMode = methodMeta
    ? methodMeta.en
    : stripUnsafeUrlFragments(String(params.paymentMethod));

  const amountFormatted = formatInrFromPaise(params.totalPaise);
  const receiptLabel =
    params.receiptNo !== null ? `#${params.receiptNo}` : "Official Receipt";

  const lines = [
    `${safeMahallu}`,
    `Official Receipt ${receiptLabel} (Book ${params.bookNo}, Page ${params.pageNo})`,
    `Member: ${safeMember}`,
    `Amount Received: ${amountFormatted}`,
    `Mode: ${safeMode}`,
    `Date: ${safeDate} (IST)`,
    `JazakAllahu Khairan for your contribution.`,
  ];

  const message = lines.join("\n");
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
}

// ============================================================================
// SHARED SERIALIZABLE DTO INTERFACES (JSON/RSC-Safe `number` Paise)
// ============================================================================

export interface FundCategoryDto {
  id: number;
  code: string;
  nameEn: string;
  nameMl: string;
  requiresBillingPeriod: boolean;
  sortOrder: number;
}

export interface ReceiptAllocationDto {
  id: number;
  fundCategoryId: number;
  fundCategoryCode: string;
  fundNameEn: string;
  fundNameMl: string;
  billingYear: number | null;
  billingMonth: number | null;
  amountDueSnapshotPaise: number | null;
  allocatedPaise: number;
}

export interface ReceiptSummaryDto {
  id: number;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  idempotencyKey: string;
  memberId: number;
  memberNameEn: string;
  memberNameMl: string | null;
  memberCode: string | null;
  houseNameEn: string;
  wardNo: string | null;
  houseNo: string | null;
  totalAmountPaise: number;
  paymentMethod: LedgerPaymentMethod;
  utrReference: string | null;
  paidDate: string;
  status: LedgerStatusType;
  remarks: string | null;
  collectedBy: string;
  collectorName: string;
  collectorCode: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  createdAt: string;
  allocations: ReceiptAllocationDto[];
  hasWhatsAppConsent: boolean;
  whatsAppUrl: string | null;
  deduplicated?: boolean;
}

export interface ReceiptDetailDto extends ReceiptSummaryDto {
  memberPhoneE164: string | null;
  memberCurrentMonthlyPaise: number;
  houseNameMl: string | null;
  houseAddress: string | null;
  voidedByName: string | null;
  remainingVariBalancePaise: number;
  remainingVariPendingMonths: number;
  organization: {
    mahalluNameEn: string;
    mahalluNameMl: string;
    addressEn: string;
    addressMl: string;
    registrationNo: string | null;
    receiptBookSize: number;
    upiVpa: string | null;
    upiPayeeName: string | null;
  };
}

export interface BatchReceiptResultDto {
  batchIdempotencyKey: string;
  count: number;
  deduplicatedCount: number;
  cashTotalPaise: number;
  upiTotalPaise: number;
  bankTotalPaise: number;
  chequeTotalPaise: number;
  grandTotalPaise: number;
  minReceiptNo: number | null;
  maxReceiptNo: number | null;
  receipts: ReceiptSummaryDto[];
}

export interface PendingMonthDto {
  year: number;
  month: number;
  label: string;
  duePaise: number;
  paidPaise: number;
  remainingPaise: number;
}

export interface PendingCollectionMemberDto {
  memberId: number;
  memberCode: string | null;
  nameEn: string;
  nameMl: string | null;
  householdId: number;
  houseNameEn: string;
  houseNameMl: string | null;
  wardNo: string | null;
  houseNo: string | null;
  maskedPhone: string | null;
  phoneE164: string | null;
  hasWhatsAppConsent: boolean;
  currentMonthlyPaise: number;
  joinedDate: string;
  pendingMonths: PendingMonthDto[];
  totalPendingPaise: number;
  nextAdvanceYear: number;
  nextAdvanceMonth: number;
}

export interface CollectionOrgSettingsDto {
  mahalluNameEn: string;
  mahalluNameMl: string;
  receiptBookSize: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
}

export interface ExpenseItemDto {
  id: number;
  voucherNo: number;
  idempotencyKey: string;
  title: string;
  category: string;
  fundCategoryId: number | null;
  fundCategoryCode: string | null;
  fundNameEn: string | null;
  fundNameMl: string | null;
  amountPaise: number;
  paymentMethod: LedgerPaymentMethod;
  referenceNo: string | null;
  expenseDate: string;
  billAttachmentKey: string | null;
  description: string | null;
  status: LedgerStatusType;
  recordedBy: string;
  recordedByName: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  createdAt: string;
  deduplicated?: boolean;
}

export interface OpeningBalanceDto {
  id: number;
  asOfDate: string;
  paymentMethod: LedgerPaymentMethod;
  fundCategoryId: number | null;
  fundCategoryCode: string | null;
  fundNameEn: string | null;
  fundNameMl: string | null;
  balancePaise: number;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}
