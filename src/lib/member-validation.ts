import { z } from "zod";
import {
  CONSENT_PURPOSES,
  MEMBER_STATUSES,
  type ConsentPurpose,
  type LedgerStatus,
  type MemberStatus,
  type PaymentMethod,
} from "@/db/schema";
import { getMonthHalfOpenBounds, rupeesToPaise } from "@/lib/dates";

export const ARCHIVE_MEMBER_STATUSES = [
  "INACTIVE",
  "MOVED",
  "DECEASED",
  "ARCHIVED",
] as const;
export type ArchiveMemberStatus = (typeof ARCHIVE_MEMBER_STATUSES)[number];

export const CONSENT_CHANNELS = [
  "PAPER_FORM",
  "IN_PERSON_VERBAL",
  "DIGITAL",
] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number];

export const MEMBER_STATUS_LABELS: Record<
  MemberStatus,
  { en: string; ml: string }
> = {
  ACTIVE: { en: "Active", ml: "സജീവം" },
  INACTIVE: { en: "Inactive", ml: "നിഷ്‌ക്രിയം" },
  MOVED: { en: "Moved Out", ml: "സ്ഥലം മാറി" },
  DECEASED: { en: "Deceased", ml: "അന്തരിച്ചു" },
  ARCHIVED: { en: "Archived", ml: "ആർക്കൈവ് ചെയ്തു" },
};

export const CONSENT_PURPOSE_LABELS: Record<
  ConsentPurpose,
  { en: string; ml: string; descriptionEn: string; descriptionMl: string }
> = {
  CORE_LEDGER: {
    en: "Core Vari & Fund Ledger",
    ml: "മാസവരി & ഫണ്ട് ലെഡ്ജർ പരിപാലനം",
    descriptionEn:
      "Required to maintain household membership, monthly vari dues, and official receipts.",
    descriptionMl:
      "കുടുംബ അംഗത്വം, മാസവരി കുടിശ്ശിക, ഔദ്യോഗിക രസീതുകൾ എന്നിവ സൂക്ഷിക്കുന്നതിന് ആവശ്യമാണ്.",
  },
  WHATSAPP_RECEIPTS: {
    en: "WhatsApp Digital Receipts",
    ml: "വാട്സ്ആപ്പ് ഡിജിറ്റൽ രസീതുകൾ",
    descriptionEn:
      "Optional consent to send official payment receipt confirmations via WhatsApp.",
    descriptionMl:
      "പണമടവ് രസീത് വിവരങ്ങൾ വാട്സ്ആപ്പ് വഴി അയക്കുന്നതിനുള്ള സമ്മതം.",
  },
  DUES_REMINDERS: {
    en: "Monthly Vari Reminders",
    ml: "മാസവരി ഓർമ്മപ്പെടുത്തലുകൾ",
    descriptionEn:
      "Optional consent to receive polite reminders regarding pending monthly vari dues.",
    descriptionMl:
      "ബാക്കിയുള്ള മാസവരിയെക്കുറിച്ചുള്ള ഓർമ്മപ്പെടുത്തലുകൾ ലഭിക്കുന്നതിനുള്ള സമ്മതം.",
  },
};

export const MEMBER_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;
export const UPI_VPA_PATTERN = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,64}$/;
export const POLICY_VERSION_PATTERN = /^[A-Za-z0-9._-]+$/;
export const E164_INDIAN_MOBILE_PATTERN = /^\+91[6-9]\d{9}$/;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_MONTHLY_VARI_PAISE = 10_000_000n; // ₹1,00,000.00 max monthly vari

/**
 * Normalizes a 10-digit (`9847012345`), `0`-prefixed, `91`-prefixed, or `+91`-prefixed
 * Indian mobile number into strict E.164 format (`+91[6-9]\d{9}`).
 *
 * Returns `null` when input is empty/whitespace/null/undefined.
 * Throws a `RangeError` when input is non-empty but not a valid Indian mobile number.
 */
export function normalizeIndianPhoneE164(
  raw: string | null | undefined,
): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const compact = trimmed.replace(/[\s\-().]/g, "");

  let tenDigits: string | null = null;
  const plus91Match = /^\+91([6-9]\d{9})$/.exec(compact);
  if (plus91Match) {
    tenDigits = plus91Match[1] ?? null;
  } else {
    const bare91Match = /^91([6-9]\d{9})$/.exec(compact);
    if (bare91Match) {
      tenDigits = bare91Match[1] ?? null;
    } else {
      const zeroPrefixedMatch = /^0([6-9]\d{9})$/.exec(compact);
      if (zeroPrefixedMatch) {
        tenDigits = zeroPrefixedMatch[1] ?? null;
      } else {
        const plainTenMatch = /^([6-9]\d{9})$/.exec(compact);
        if (plainTenMatch) {
          tenDigits = plainTenMatch[1] ?? null;
        }
      }
    }
  }

  if (!tenDigits) {
    throw new RangeError(
      "Enter a valid Indian mobile number (10 digits starting with 6–9, optionally prefixed with 0, 91, or +91).",
    );
  }

  const normalized = `+91${tenDigits}`;
  if (!E164_INDIAN_MOBILE_PATTERN.test(normalized)) {
    throw new RangeError("Enter a valid Indian mobile number.");
  }

  return normalized;
}

/**
 * Masks middle digits of an Indian E.164 phone number for bulk list views
 * (e.g., `+919847012345` -> `+91 98470 •••45`).
 */
export function maskPhoneE164(phone: string | null | undefined): string | null {
  if (!phone) {
    return null;
  }
  const trimmed = phone.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const directMatch = /^\+91([6-9]\d{9})$/.exec(trimmed);
  if (directMatch && directMatch[1]) {
    const digits = directMatch[1];
    return `+91 ${digits.slice(0, 5)} •••${digits.slice(-2)}`;
  }

  try {
    const normalized = normalizeIndianPhoneE164(trimmed);
    if (normalized) {
      const digits = normalized.slice(3);
      return `+91 ${digits.slice(0, 5)} •••${digits.slice(-2)}`;
    }
  } catch {
    // Fallback below ensures raw numbers are never exposed unmasked.
  }

  const visibleTail = trimmed.slice(-2);
  return `•••${visibleTail}`;
}

export function isValidIsoDateString(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const instant = new Date(Date.UTC(year, month - 1, day));
  return (
    instant.getUTCFullYear() === year &&
    instant.getUTCMonth() === month - 1 &&
    instant.getUTCDate() === day
  );
}

export function isValidFirstOfMonthDate(value: string): boolean {
  return isValidIsoDateString(value) && value.trim().endsWith("-01");
}

/**
 * Truncates any valid `YYYY-MM-DD` date string to the 1st of its calendar month (`YYYY-MM-01`).
 */
export function getFirstOfMonthDate(isoDate: string): string {
  if (!isValidIsoDateString(isoDate)) {
    throw new RangeError(`Invalid ISO date string: "${isoDate}"`);
  }
  const [year, month] = isoDate.trim().split("-");
  return `${year}-${month}-01`;
}

/**
 * Given a first-of-month date `YYYY-MM-01`, returns the exact leap-year-aware
 * last calendar day (`YYYY-MM-DD`) of the immediately preceding month.
 */
export function getLastDayOfPreviousMonth(firstOfMonthIso: string): string {
  if (!isValidFirstOfMonthDate(firstOfMonthIso)) {
    throw new RangeError(
      `Expected first-of-month date (YYYY-MM-01); received "${firstOfMonthIso}".`,
    );
  }
  const [yearStr, monthStr] = firstOfMonthIso.trim().split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return getMonthHalfOpenBounds(prevYear, prevMonth).lastDay;
}

const optionalNullableTrimmedString = (maxLength: number, label: string) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((val) => {
      if (val === null || val === undefined) {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= maxLength, {
      message: `${label} must be at most ${maxLength} characters.`,
    });

const patchableNullableTrimmedString = (maxLength: number, label: string) =>
  z
    .string()
    .nullable()
    .transform((val) => {
      if (val === null) {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= maxLength, {
      message: `${label} must be at most ${maxLength} characters.`,
    })
    .optional();

const optionalNullableIndianPhoneSchema = z
  .string()
  .nullable()
  .optional()
  .transform((val, ctx): string | null => {
    if (val === null || val === undefined || val.trim().length === 0) {
      return null;
    }
    try {
      return normalizeIndianPhoneE164(val);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message:
          error instanceof Error
            ? error.message
            : "Enter a valid Indian mobile number.",
      });
      return z.NEVER;
    }
  });

const patchableNullableIndianPhoneSchema = z
  .string()
  .nullable()
  .transform((val, ctx): string | null => {
    if (val === null || val.trim().length === 0) {
      return null;
    }
    try {
      return normalizeIndianPhoneE164(val);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message:
          error instanceof Error
            ? error.message
            : "Enter a valid Indian mobile number.",
      });
      return z.NEVER;
    }
  })
  .optional();

const positiveMonthlyRupeesSchema = z
  .union([z.number(), z.string()])
  .transform((val, ctx): string => {
    const raw = typeof val === "number" ? String(val) : val.trim();
    if (raw.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Monthly vari amount is required.",
      });
      return z.NEVER;
    }

    let paise: bigint;
    try {
      paise = rupeesToPaise(raw);
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "Enter a valid rupee amount with up to 2 decimal places (e.g., 250 or 250.50).",
      });
      return z.NEVER;
    }

    if (paise <= 0n) {
      ctx.addIssue({
        code: "custom",
        message: "Monthly vari amount must be greater than ₹0.",
      });
      return z.NEVER;
    }

    if (paise > MAX_MONTHLY_VARI_PAISE) {
      ctx.addIssue({
        code: "custom",
        message: "Monthly vari amount cannot exceed ₹1,00,000.",
      });
      return z.NEVER;
    }

    return raw;
  });

// ============================================================================
// 1. ORGANIZATION SETTINGS SCHEMA
// ============================================================================

export const updateOrgSettingsSchema = z.object({
  mahalluNameEn: z
    .string()
    .trim()
    .min(2, "Mahallu name (English) must be at least 2 characters.")
    .max(150, "Mahallu name (English) must be at most 150 characters."),
  mahalluNameMl: z
    .string()
    .trim()
    .min(2, "Mahallu name (Malayalam) must be at least 2 characters.")
    .max(200, "Mahallu name (Malayalam) must be at most 200 characters."),
  addressEn: z
    .string()
    .trim()
    .min(5, "Address (English) must be at least 5 characters.")
    .max(300, "Address (English) must be at most 300 characters."),
  addressMl: z
    .string()
    .trim()
    .min(5, "Address (Malayalam) must be at least 5 characters.")
    .max(400, "Address (Malayalam) must be at most 400 characters."),
  registrationNo: optionalNullableTrimmedString(80, "Registration number"),
  receiptBookSize: z.coerce
    .number()
    .int("Receipt book size must be a whole number.")
    .min(10, "Receipt book size must be at least 10.")
    .max(500, "Receipt book size must be at most 500."),
  upiVpa: optionalNullableTrimmedString(100, "UPI VPA").refine(
    (val) => val === null || UPI_VPA_PATTERN.test(val),
    {
      message: "Enter a valid UPI VPA (e.g., mahallufund@sbi).",
    },
  ),
  upiPayeeName: optionalNullableTrimmedString(100, "UPI payee name"),
  grievanceOfficerName: z
    .string()
    .trim()
    .min(2, "Grievance Officer name must be at least 2 characters.")
    .max(120, "Grievance Officer name must be at most 120 characters."),
  grievanceOfficerContact: z
    .string()
    .trim()
    .min(5, "Grievance Officer contact must be at least 5 characters.")
    .max(160, "Grievance Officer contact must be at most 160 characters."),
  privacyPolicyVersion: z
    .string()
    .trim()
    .min(1, "Privacy policy version is required.")
    .max(32, "Privacy policy version must be at most 32 characters.")
    .regex(
      POLICY_VERSION_PATTERN,
      "Privacy policy version may only contain letters, numbers, dots, underscores, or hyphens.",
    ),
});

export type UpdateOrgSettingsInput = z.input<typeof updateOrgSettingsSchema>;

// ============================================================================
// 2. CREATE HOUSEHOLD & MEMBER SCHEMA (DPDP Sec 9 + Consent Enforced)
// ============================================================================

export const createHouseholdAndMemberSchema = z
  .object({
    existingHouseholdId: z
      .number()
      .int()
      .positive()
      .nullable()
      .optional()
      .transform((val) => (typeof val === "number" ? val : null)),
    wardNo: optionalNullableTrimmedString(24, "Ward number"),
    houseNo: optionalNullableTrimmedString(32, "House number"),
    houseNameEn: optionalNullableTrimmedString(150, "House name (English)"),
    houseNameMl: optionalNullableTrimmedString(200, "House name (Malayalam)"),
    address: optionalNullableTrimmedString(300, "Household address"),
    memberCode: optionalNullableTrimmedString(32, "Member code")
      .refine((val) => val === null || MEMBER_CODE_PATTERN.test(val), {
        message:
          "Member code may only contain letters, numbers, hyphens, or underscores.",
      })
      .transform((val) => (val ? val.toUpperCase() : null)),
    nameEn: z
      .string()
      .trim()
      .min(2, "Member full name (English) must be at least 2 characters.")
      .max(120, "Member full name (English) must be at most 120 characters."),
    nameMl: optionalNullableTrimmedString(150, "Member full name (Malayalam)"),
    phoneE164: optionalNullableIndianPhoneSchema,
    isHeadOfHousehold: z.boolean().default(true),
    isAdultAttested: z.literal(true, {
      error:
        "You must attest that the member is 18+ or Head of Household (DPDP Act Section 9).",
    }),
    monthlyRupees: positiveMonthlyRupeesSchema,
    joinedDate: z
      .string()
      .trim()
      .refine(isValidIsoDateString, {
        message: "Joined date must be a valid calendar date (YYYY-MM-DD).",
      }),
    consents: z
      .array(
        z.enum(CONSENT_PURPOSES, {
          error: "Invalid DPDP consent purpose.",
        }),
      )
      .default(["CORE_LEDGER", "WHATSAPP_RECEIPTS"])
      .refine((arr) => arr.length >= 1 && arr.includes("CORE_LEDGER"), {
        message:
          "Core Vari & Fund Ledger (CORE_LEDGER) consent is mandatory to enroll a member.",
      })
      .transform((arr) => Array.from(new Set(arr))),
    consentChannel: z
      .enum(CONSENT_CHANNELS, {
        error: "Select a valid consent capture channel.",
      })
      .default("PAPER_FORM"),
  })
  .superRefine((data, ctx) => {
    if (data.existingHouseholdId === null) {
      if (!data.houseNameEn || data.houseNameEn.length < 2) {
        ctx.addIssue({
          code: "custom",
          path: ["houseNameEn"],
          message:
            "House name (English) must be at least 2 characters when creating a new household.",
        });
      }
    }
  });

export type CreateHouseholdAndMemberInput = z.input<
  typeof createHouseholdAndMemberSchema
>;

// ============================================================================
// 3. UPDATE MEMBER SCHEMA (With Effective-Dated Fee Change Support)
// ============================================================================

export const updateMemberSchema = z.object({
  memberId: z.coerce.number().int().positive("Valid member ID is required."),
  nameEn: z
    .string()
    .trim()
    .min(2, "Member full name (English) must be at least 2 characters.")
    .max(120, "Member full name (English) must be at most 120 characters."),
  nameMl: patchableNullableTrimmedString(150, "Member full name (Malayalam)"),
  phoneE164: patchableNullableIndianPhoneSchema,
  memberCode: z
    .string()
    .nullable()
    .transform((val) => {
      if (val === null) {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed.toUpperCase() : null;
    })
    .refine((val) => val === null || val.length <= 32, {
      message: "Member code must be at most 32 characters.",
    })
    .refine((val) => val === null || MEMBER_CODE_PATTERN.test(val), {
      message:
        "Member code may only contain letters, numbers, hyphens, or underscores.",
    })
    .optional(),
  isHeadOfHousehold: z.boolean().optional(),
  status: z
    .enum(MEMBER_STATUSES, {
      error: "Select a valid member status.",
    })
    .optional(),
  newMonthlyRupees: z
    .union([z.number(), z.string()])
    .nullable()
    .transform((val, ctx): string | undefined => {
      if (val === null) {
        return undefined;
      }
      const raw = typeof val === "number" ? String(val) : val.trim();
      if (raw.length === 0) {
        return undefined;
      }
      let paise: bigint;
      try {
        paise = rupeesToPaise(raw);
      } catch {
        ctx.addIssue({
          code: "custom",
          message:
            "Enter a valid rupee amount with up to 2 decimal places (e.g., 250 or 250.50).",
        });
        return z.NEVER;
      }
      if (paise <= 0n) {
        ctx.addIssue({
          code: "custom",
          message: "Monthly vari amount must be greater than ₹0.",
        });
        return z.NEVER;
      }
      if (paise > MAX_MONTHLY_VARI_PAISE) {
        ctx.addIssue({
          code: "custom",
          message: "Monthly vari amount cannot exceed ₹1,00,000.",
        });
        return z.NEVER;
      }
      return raw;
    })
    .optional(),
  feeEffectiveFrom: z
    .string()
    .nullable()
    .transform((val) => {
      if (val === null) {
        return undefined;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .refine((val) => val === undefined || isValidFirstOfMonthDate(val), {
      message:
        "Fee effective date must be the 1st of a calendar month (YYYY-MM-01).",
    })
    .optional(),
  // Optional household updates when explicitly provided
  wardNo: patchableNullableTrimmedString(24, "Ward number"),
  houseNo: patchableNullableTrimmedString(32, "House number"),
  houseNameEn: z
    .string()
    .trim()
    .min(2, "House name (English) must be at least 2 characters.")
    .max(150, "House name (English) must be at most 150 characters.")
    .optional(),
  houseNameMl: patchableNullableTrimmedString(200, "House name (Malayalam)"),
  address: patchableNullableTrimmedString(300, "Household address"),
});

export type UpdateMemberInput = z.input<typeof updateMemberSchema>;

// ============================================================================
// 4. SOFT-ARCHIVE MEMBER SCHEMA (ZERO Hard Deletes)
// ============================================================================

export const archiveMemberSchema = z.object({
  memberId: z.coerce.number().int().positive("Valid member ID is required."),
  status: z.enum(ARCHIVE_MEMBER_STATUSES, {
    error: "Select a valid archive status (INACTIVE, MOVED, DECEASED, ARCHIVED).",
  }),
  reason: z
    .string()
    .trim()
    .min(5, "Archive reason must be at least 5 characters.")
    .max(300, "Archive reason must be at most 300 characters."),
});

export type ArchiveMemberInput = z.input<typeof archiveMemberSchema>;

// ============================================================================
// 5. LIST MEMBERS SCHEMA (Server-Side Pagination + pg_trgm Search)
// ============================================================================

export const listMembersSchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be an integer.")
    .min(1, "Page must be at least 1.")
    .default(1),
  pageSize: z.coerce
    .number()
    .int("Page size must be an integer.")
    .min(1, "Page size must be at least 1.")
    .max(100, "Page size cannot exceed 100 rows per request.")
    .default(25),
  query: z
    .string()
    .nullable()
    .transform((val) => {
      if (val === null) {
        return undefined;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .refine((val) => val === undefined || val.length <= 100, {
      message: "Search query must be at most 100 characters.",
    })
    .optional(),
  wardNo: z
    .string()
    .nullable()
    .transform((val) => {
      if (val === null) {
        return undefined;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 && trimmed !== "ALL" ? trimmed : undefined;
    })
    .refine((val) => val === undefined || val.length <= 24, {
      message: "Ward filter must be at most 24 characters.",
    })
    .optional(),
  status: z
    .union([z.enum(MEMBER_STATUSES), z.literal("ALL")])
    .nullable()
    .transform((val) => (val && val !== "ALL" ? val : undefined))
    .optional(),
});

export type ListMembersInput = z.input<typeof listMembersSchema>;

// ============================================================================
// 6. GET MEMBER LEDGER SCHEMA
// ============================================================================

export const getMemberLedgerSchema = z.object({
  memberId: z.coerce.number().int().positive("Valid member ID is required."),
});

export type GetMemberLedgerInput = z.input<typeof getMemberLedgerSchema>;

// ============================================================================
// 7. UPDATE MEMBER CONSENT SCHEMA (DPDP Act 2023 Sec 6)
// ============================================================================

export const updateMemberConsentSchema = z.object({
  memberId: z.coerce.number().int().positive("Valid member ID is required."),
  purpose: z.enum(CONSENT_PURPOSES, {
    error: "Select a valid DPDP consent purpose.",
  }),
  granted: z.boolean(),
  channel: z
    .enum(CONSENT_CHANNELS, {
      error: "Select a valid consent channel.",
    })
    .default("IN_PERSON_VERBAL"),
  reason: optionalNullableTrimmedString(300, "Reason"),
});

export type UpdateMemberConsentInput = z.input<
  typeof updateMemberConsentSchema
>;

// ============================================================================
// 8. ANONYMIZE MEMBER PII SCHEMA (DPDP Act 2023 Sec 12 — PRESIDENT_ADMIN ONLY)
// ============================================================================

export const anonymizeMemberPiiSchema = z.object({
  memberId: z.coerce.number().int().positive("Valid member ID is required."),
  confirmationText: z.literal("ANONYMIZE", {
    error: 'Type "ANONYMIZE" exactly to confirm permanent PII anonymization.',
  }),
  reason: z
    .string()
    .trim()
    .min(10, "Anonymization reason must be at least 10 characters.")
    .max(500, "Anonymization reason must be at most 500 characters."),
});

export type AnonymizeMemberPiiInput = z.input<typeof anonymizeMemberPiiSchema>;

// ============================================================================
// 9. PRESIDENT DIGITAL SIGNATURE SCHEMA (PRESIDENT_ADMIN ONLY)
// ============================================================================

export const MAX_SIGNATURE_BYTES = 300 * 1024; // 300 KB raw binary ceiling
const SIGNATURE_DATA_URL_RE =
  /^data:image\/(png|webp);base64,([A-Za-z0-9+/=]+)$/;

/**
 * Validates that a signature data URI is a genuine PNG or WebP binary image
 * via strict magic-byte inspection (rejects SVG/HTML/JS/oversized payloads).
 */
export function validateSignatureImageDataUrl(dataUrl: string): {
  valid: true;
  mime: "image/png" | "image/webp";
  byteLength: number;
} | {
  valid: false;
  reason: string;
} {
  const trimmed = dataUrl.trim();
  if (trimmed.length > 420_000) {
    return {
      valid: false,
      reason: "Signature image exceeds the maximum 300 KB limit.",
    };
  }

  const match = SIGNATURE_DATA_URL_RE.exec(trimmed);
  if (!match || !match[1] || !match[2]) {
    return {
      valid: false,
      reason: "Signature must be a valid PNG or WebP image.",
    };
  }

  const subtype = match[1];
  const raw = Buffer.from(match[2], "base64");
  if (raw.byteLength < 16) {
    return { valid: false, reason: "Signature image data is empty or corrupt." };
  }
  if (raw.byteLength > MAX_SIGNATURE_BYTES) {
    return {
      valid: false,
      reason: "Signature image exceeds the maximum 300 KB limit.",
    };
  }

  if (subtype === "png") {
    const isPng =
      raw[0] === 0x89 &&
      raw[1] === 0x50 &&
      raw[2] === 0x4e &&
      raw[3] === 0x47 &&
      raw[4] === 0x0d &&
      raw[5] === 0x0a &&
      raw[6] === 0x1a &&
      raw[7] === 0x0a;
    if (!isPng) {
      return {
        valid: false,
        reason: "Uploaded file failed PNG binary verification.",
      };
    }
    return { valid: true, mime: "image/png", byteLength: raw.byteLength };
  }

  // WebP magic bytes: "RIFF" .... "WEBP"
  const isWebp =
    raw[0] === 0x52 &&
    raw[1] === 0x49 &&
    raw[2] === 0x46 &&
    raw[3] === 0x46 &&
    raw[8] === 0x57 &&
    raw[9] === 0x45 &&
    raw[10] === 0x42 &&
    raw[11] === 0x50;
  if (!isWebp) {
    return {
      valid: false,
      reason: "Uploaded file failed WebP binary verification.",
    };
  }
  return { valid: true, mime: "image/webp", byteLength: raw.byteLength };
}

export const updatePresidentSignatureSchema = z.object({
  presidentSignatureDataUrl: z
    .string()
    .trim()
    .min(1, "Please upload or draw a signature image.")
    .max(420_000, "Signature image exceeds the 300 KB size limit."),
  presidentSignatoryName: z
    .string()
    .trim()
    .min(2, "Signatory name must be at least 2 characters.")
    .max(100, "Signatory name must be at most 100 characters."),
  presidentSignatoryTitle: z
    .string()
    .trim()
    .min(2, "Signatory title must be at least 2 characters.")
    .max(60, "Signatory title must be at most 60 characters.")
    .default("President"),
});

export type UpdatePresidentSignatureInput = z.input<
  typeof updatePresidentSignatureSchema
>;

// ============================================================================
// SERIALIZABLE DTO INTERFACES (Safe integer paise as `number` for JSON/RSC)
// ============================================================================

export interface OrgSettingsDto {
  id: number;
  mahalluNameEn: string;
  mahalluNameMl: string;
  addressEn: string;
  addressMl: string;
  registrationNo: string | null;
  receiptBookSize: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
  grievanceOfficerName: string;
  grievanceOfficerContact: string;
  privacyPolicyVersion: string;
  presidentSignatureDataUrl: string | null;
  presidentSignatoryName: string | null;
  presidentSignatoryTitle: string;
  presidentSignatureUpdatedAt: string | null;
  updatedByUserId: string | null;
  updatedAt: string | null;
}

export interface PublicPrivacyNoticeDto {
  mahalluNameEn: string;
  mahalluNameMl: string;
  addressEn: string;
  addressMl: string;
  registrationNo: string | null;
  grievanceOfficerName: string;
  grievanceOfficerContact: string;
  privacyPolicyVersion: string;
  updatedAt: string | null;
}

export interface HouseholdOptionDto {
  id: number;
  wardNo: string | null;
  houseNo: string | null;
  houseNameEn: string;
  houseNameMl: string | null;
}

export interface MemberListItemDto {
  id: number;
  householdId: number;
  memberCode: string | null;
  nameEn: string;
  nameMl: string | null;
  phoneMasked: string | null;
  isHeadOfHousehold: boolean;
  currentMonthlyPaise: number;
  status: MemberStatus;
  joinedDate: string;
  anonymizedAt: string | null;
  wardNo: string | null;
  houseNo: string | null;
  houseNameEn: string;
  houseNameMl: string | null;
}

export interface ListMembersResultDto {
  items: MemberListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  wards: string[];
}

export interface MemberFeeScheduleDto {
  id: number;
  monthlyAmountPaise: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

export interface MemberConsentDto {
  id: number;
  purpose: ConsentPurpose;
  policyVersion: string;
  channel: string;
  grantedAt: string;
  grantedByUserId: string;
  withdrawnAt: string | null;
  withdrawnBy: string | null;
}

export type MemberLedgerMonthStatus =
  | "PAID"
  | "PARTIAL"
  | "PENDING"
  | "ADVANCE";

export interface MemberLedgerMonthDto {
  year: number;
  month: number;
  monthStart: string;
  duePaise: number;
  paidPaise: number;
  pendingPaise: number;
  status: MemberLedgerMonthStatus;
  isFutureMonth: boolean;
}

export interface MemberReceiptAllocationDto {
  id: number;
  receiptId: number;
  fundCategoryId: number;
  fundCode: string;
  fundNameEn: string;
  fundNameMl: string;
  billingYear: number | null;
  billingMonth: number | null;
  amountDueSnapshotPaise: number | null;
  allocatedPaise: number;
}

export interface MemberReceiptDto {
  id: number;
  receiptNo: number | null;
  bookNo: number;
  pageNo: number;
  totalAmountPaise: number;
  paymentMethod: PaymentMethod;
  utrReference: string | null;
  paidDate: string;
  status: LedgerStatus;
  remarks: string | null;
  collectedByName: string;
  voidedAt: string | null;
  voidedByName: string | null;
  voidReason: string | null;
  allocations: MemberReceiptAllocationDto[];
}

export interface MemberOtherDonationDto {
  allocationId: number;
  receiptId: number;
  receiptNo: number | null;
  paidDate: string;
  paymentMethod: PaymentMethod;
  receiptStatus: LedgerStatus;
  fundCode: string;
  fundNameEn: string;
  fundNameMl: string;
  allocatedPaise: number;
}

export interface MemberLedgerDto {
  member: {
    id: number;
    householdId: number;
    memberCode: string | null;
    nameEn: string;
    nameMl: string | null;
    phoneE164: string | null;
    phoneMasked: string | null;
    isHeadOfHousehold: boolean;
    isAdultAttested: boolean;
    currentMonthlyPaise: number;
    status: MemberStatus;
    joinedDate: string;
    archivedAt: string | null;
    archivedBy: string | null;
    anonymizedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  household: {
    id: number;
    wardNo: string | null;
    houseNo: string | null;
    houseNameEn: string;
    houseNameMl: string | null;
    address: string | null;
  };
  feeSchedules: MemberFeeScheduleDto[];
  consents: MemberConsentDto[];
  activeConsentPurposes: ConsentPurpose[];
  monthlyTimeline: MemberLedgerMonthDto[];
  receipts: MemberReceiptDto[];
  otherFundDonations: MemberOtherDonationDto[];
  summary: {
    currentIstYear: number;
    currentIstMonth: number;
    totalVariPaidPaise: number;
    totalAdvanceVariPaise: number;
    totalOtherFundsPaidPaise: number;
    totalPaidAllFundsPaise: number;
    totalPendingVariPaise: number;
  };
}
