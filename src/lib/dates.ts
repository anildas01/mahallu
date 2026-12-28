export const APP_TIMEZONE = "Asia/Kolkata" as const;

const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns the canonical business date string (`YYYY-MM-DD`) in `Asia/Kolkata` (IST).
 * Never uses UTC `.toISOString().split("T")[0]` or host-local Date getters.
 */
export function getCurrentIstDateString(now: Date = new Date()): string {
  return IST_DATE_FORMATTER.format(now);
}

/**
 * Returns `{ year, month }` (1-indexed month 1..12) in `Asia/Kolkata` (IST).
 */
export function getCurrentIstYearMonth(now: Date = new Date()): {
  year: number;
  month: number;
} {
  const dateStr = getCurrentIstDateString(now);
  const [yearPart, monthPart] = dateStr.split("-");
  return {
    year: Number(yearPart),
    month: Number(monthPart),
  };
}

export interface MonthHalfOpenBounds {
  /** Inclusive first day of the month (`YYYY-MM-01`). */
  start: string;
  /** Exclusive first day of the following month (`YYYY-MM-01`). */
  endExclusive: string;
  /** Inclusive last calendar day of the month (`YYYY-MM-DD`), leap-year aware. */
  lastDay: string;
  /** Exact number of calendar days in `(year, month)`. */
  daysInMonth: number;
}

/**
 * Computes exact half-open PostgreSQL DATE bounds `[start, endExclusive)` for `(year, month)`.
 * Eliminates last-day exclusion and UTC/IST timezone shift bugs.
 */
export function getMonthHalfOpenBounds(
  year: number,
  month: number,
): MonthHalfOpenBounds {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new RangeError(`Invalid year: ${year}. Expected integer between 1900 and 2200.`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid month: ${month}. Expected integer between 1 and 12.`);
  }

  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  const nextYyyy = String(nextYear).padStart(4, "0");
  const nextMm = String(nextMonth).padStart(2, "0");
  const dd = String(daysInMonth).padStart(2, "0");

  return {
    start: `${yyyy}-${mm}-01`,
    endExclusive: `${nextYyyy}-${nextMm}-01`,
    lastDay: `${yyyy}-${mm}-${dd}`,
    daysInMonth,
  };
}

export type SupportedLocale = "en" | "ml" | "en-IN" | "ml-IN";

/**
 * Formats a PostgreSQL `DATE` (`YYYY-MM-DD`) or `Date` instant for display in IST.
 */
export function formatDateIst(
  dateStr: string | Date,
  locale: SupportedLocale = "en",
): string {
  const intlLocale = locale === "ml" || locale === "ml-IN" ? "ml-IN" : "en-IN";

  let instant: Date;
  if (typeof dateStr === "string") {
    const match = ISO_DATE_PATTERN.exec(dateStr.trim());
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      // 06:30 UTC == 12:00 IST, safely midday in Asia/Kolkata with zero boundary drift
      instant = new Date(Date.UTC(year, month - 1, day, 6, 30, 0));
      if (
        instant.getUTCFullYear() !== year ||
        instant.getUTCMonth() !== month - 1 ||
        instant.getUTCDate() !== day
      ) {
        throw new RangeError(`Invalid calendar date: ${dateStr}`);
      }
    } else {
      instant = new Date(dateStr);
      if (Number.isNaN(instant.getTime())) {
        throw new RangeError(`Invalid date string: ${dateStr}`);
      }
    }
  } else {
    instant = dateStr;
    if (Number.isNaN(instant.getTime())) {
      throw new RangeError("Invalid Date instance");
    }
  }

  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(instant);
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${leading},${lastThree}`;
}

export interface FormatInrOptions {
  /**
   * When `true`, always renders `.00` decimals.
   * When `false`, always omits decimal paise (whole rupees only).
   * When omitted (`undefined`), omits `.00` for exact rupee amounts and displays `.PP` when non-zero paise exist.
   */
  showDecimals?: boolean;
  /** Prepends the Indian Rupee symbol `₹` (default: `true`). */
  includeSymbol?: boolean;
}

/**
 * Formats integer paise (`BIGINT`) into exact Indian numbering system grouping (e.g. `148245000n` -> `"₹14,82,450"`).
 * Uses pure bigint division & string grouping with zero IEEE-754 floating-point loss.
 */
export function formatInrFromPaise(
  paise: bigint | number | string,
  opts: FormatInrOptions = {},
): string {
  let amount: bigint;
  if (typeof paise === "bigint") {
    amount = paise;
  } else if (typeof paise === "number") {
    if (!Number.isSafeInteger(paise)) {
      throw new RangeError(
        `Paise value must be a safe integer or bigint; received ${paise}`,
      );
    }
    amount = BigInt(paise);
  } else {
    const trimmed = paise.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) {
      throw new RangeError(`Invalid integer paise string: "${paise}"`);
    }
    amount = BigInt(trimmed);
  }

  const isNegative = amount < 0n;
  const absAmount = isNegative ? -amount : amount;
  const wholeRupees = absAmount / 100n;
  const remainderPaise = absAmount % 100n;

  const groupedRupees = groupIndianDigits(wholeRupees.toString());
  const shouldShowDecimals =
    opts.showDecimals === true ||
    (opts.showDecimals === undefined && remainderPaise !== 0n);

  const decimalSuffix = shouldShowDecimals
    ? `.${remainderPaise.toString().padStart(2, "0")}`
    : "";

  const symbol = opts.includeSymbol === false ? "" : "₹";
  const sign = isNegative ? "-" : "";

  return `${sign}${symbol}${groupedRupees}${decimalSuffix}`;
}

const RUPEE_DECIMAL_PATTERN = /^([+-])?(?:(\d+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/;

/**
 * Converts a rupee value (string or finite number) to exact `bigint` paise
 * via strict decimal string parsing — immune to IEEE-754 float multiplication bugs
 * (e.g., `19.99` -> `1999n`, never `1998.9999999999998`).
 */
export function rupeesToPaise(value: string | number): bigint {
  let raw: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Rupee amount must be a finite number; received ${value}`);
    }
    raw = String(value);
  } else {
    raw = value;
  }

  const normalized = raw
    .trim()
    .replace(/^([+-])?\s*₹\s*/, "$1")
    .replace(/,/g, "");

  const match = RUPEE_DECIMAL_PATTERN.exec(normalized);
  if (!match) {
    throw new RangeError(
      `Invalid rupee amount "${value}". Expected up to 2 decimal places (e.g. "250", "19.99").`,
    );
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const wholePart = match[2] ?? "0";
  const fracPart = (match[3] ?? match[4] ?? "").padEnd(2, "0");

  const paise = BigInt(wholePart) * 100n + BigInt(fracPart);
  return paise === 0n ? 0n : sign * paise;
}
