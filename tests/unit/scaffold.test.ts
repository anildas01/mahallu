import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  formatDateIst,
  formatInrFromPaise,
  getCurrentIstDateString,
  getCurrentIstYearMonth,
  getMonthHalfOpenBounds,
  rupeesToPaise,
} from "@/lib/dates";
import {
  FatalSecurityError,
  assertSecureRuntimeEnv,
  getServerEnv,
  isLocalDatabaseUrl,
} from "@/lib/env";
import { err, formatZodFieldErrors, ok } from "@/lib/result";

describe("Security Runtime Environment Guard (src/lib/env.ts)", () => {
  const validLocalEnv: Record<string, string | undefined> = {
    NODE_ENV: "development",
    DATABASE_URL:
      "postgresql://mahallu_app:local_dev_pass@127.0.0.1:5000/mahallu_fund_dev",
    DATABASE_CA_CERT: "",
    BETTER_AUTH_SECRET: "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8",
    BETTER_AUTH_URL: "http://localhost:3000",
    APP_TIMEZONE: "Asia/Kolkata",
  };

  it("throws FatalSecurityError immediately when NODE_TLS_REJECT_UNAUTHORIZED=0", () => {
    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
    ).toThrow(FatalSecurityError);

    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: " 0 " }),
    ).toThrow(FatalSecurityError);

    expect(() =>
      getServerEnv({
        ...validLocalEnv,
        NODE_TLS_REJECT_UNAUTHORIZED: "0",
      }),
    ).toThrow(FatalSecurityError);
  });

  it("allows safe runtime environments when NODE_TLS_REJECT_UNAUTHORIZED is unset or 1", () => {
    expect(() => assertSecureRuntimeEnv({})).not.toThrow();
    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: "1" }),
    ).not.toThrow();

    const parsed = getServerEnv(validLocalEnv);
    expect(parsed.APP_TIMEZONE).toBe("Asia/Kolkata");
    expect(parsed.BETTER_AUTH_URL).toBe("http://localhost:3000");
    expect(isLocalDatabaseUrl(parsed.DATABASE_URL)).toBe(true);
  });

  it("requires DATABASE_CA_CERT for remote non-localhost DB in production", () => {
    const remoteProdWithoutCert: Record<string, string | undefined> = {
      ...validLocalEnv,
      NODE_ENV: "production",
      DATABASE_URL:
        "postgresql://mahallu_app:secret@db.staging.example.com:5432/mahallu_fund",
      DATABASE_CA_CERT: "",
    };

    expect(() => getServerEnv(remoteProdWithoutCert)).toThrow(
      FatalSecurityError,
    );

    const remoteProdWithCert = getServerEnv({
      ...remoteProdWithoutCert,
      DATABASE_CA_CERT:
        "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----",
    });
    expect(isLocalDatabaseUrl(remoteProdWithCert.DATABASE_URL)).toBe(false);
    expect(remoteProdWithCert.DATABASE_CA_CERT).toContain("BEGIN CERTIFICATE");
  });

  it("rejects short BETTER_AUTH_SECRET (< 32 chars) and non-IST APP_TIMEZONE", () => {
    expect(() =>
      getServerEnv({ ...validLocalEnv, BETTER_AUTH_SECRET: "too-short" }),
    ).toThrow(/BETTER_AUTH_SECRET/);

    expect(() =>
      getServerEnv({ ...validLocalEnv, APP_TIMEZONE: "UTC" }),
    ).toThrow(/APP_TIMEZONE/);
  });
});

describe("Exact Paisa Arithmetic & Indian Currency Formatting (src/lib/dates.ts)", () => {
  it("converts rupees to exact bigint paise without IEEE-754 float errors", () => {
    // Classic IEEE-754 bug: 19.99 * 100 === 1998.9999999999998
    expect(rupeesToPaise(19.99)).toBe(1999n);
    expect(rupeesToPaise("19.99")).toBe(1999n);

    // Classic IEEE-754 addition bug: 0.1 + 0.2 === 0.30000000000000004
    expect(rupeesToPaise(0.1) + rupeesToPaise(0.2)).toBe(30n);
    expect(rupeesToPaise("0.1") + rupeesToPaise("0.2")).toBe(
      rupeesToPaise("0.3"),
    );

    expect(rupeesToPaise("1,482,450")).toBe(148245000n);
    expect(rupeesToPaise("₹250.5")).toBe(25050n);
    expect(rupeesToPaise("-125.05")).toBe(-12505n);
    expect(rupeesToPaise(0)).toBe(0n);
  });

  it("rejects malformed or >2-decimal rupee inputs", () => {
    expect(() => rupeesToPaise("10.123")).toThrow(RangeError);
    expect(() => rupeesToPaise("abc")).toThrow(RangeError);
    expect(() => rupeesToPaise(Number.NaN)).toThrow(RangeError);
    expect(() => rupeesToPaise(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("formats paise using exact Indian lakh/crore grouping", () => {
    expect(formatInrFromPaise(148245000n)).toBe("₹14,82,450");
    expect(formatInrFromPaise(148245000n, { showDecimals: true })).toBe(
      "₹14,82,450.00",
    );
    expect(formatInrFromPaise(1999n)).toBe("₹19.99");
    expect(formatInrFromPaise(1999n, { showDecimals: false })).toBe("₹19");
    expect(formatInrFromPaise(0n)).toBe("₹0");
    expect(formatInrFromPaise(-25000n)).toBe("-₹250");
    expect(formatInrFromPaise(1000000000n)).toBe("₹1,00,00,000");
    expect(formatInrFromPaise(50000n, { includeSymbol: false })).toBe("500");
  });
});

describe("Asia/Kolkata (IST) Date & Half-Open Month Bounds (src/lib/dates.ts)", () => {
  it("computes leap-year February, non-leap February, and December->January bounds", () => {
    expect(getMonthHalfOpenBounds(2024, 2)).toEqual({
      start: "2024-02-01",
      endExclusive: "2024-03-01",
      lastDay: "2024-02-29",
      daysInMonth: 29,
    });

    expect(getMonthHalfOpenBounds(2025, 2)).toEqual({
      start: "2025-02-01",
      endExclusive: "2025-03-01",
      lastDay: "2025-02-28",
      daysInMonth: 28,
    });

    expect(getMonthHalfOpenBounds(2025, 12)).toEqual({
      start: "2025-12-01",
      endExclusive: "2026-01-01",
      lastDay: "2025-12-31",
      daysInMonth: 31,
    });

    expect(() => getMonthHalfOpenBounds(2025, 13)).toThrow(RangeError);
    expect(() => getMonthHalfOpenBounds(2025, 0)).toThrow(RangeError);
  });

  it("derives IST calendar date accurately across UTC midnight boundaries", () => {
    // 2025-03-31 18:30 UTC == 2025-04-01 00:00 IST
    const istMidnightRollover = new Date("2025-03-31T18:30:00.000Z");
    expect(getCurrentIstDateString(istMidnightRollover)).toBe("2025-04-01");
    expect(getCurrentIstYearMonth(istMidnightRollover)).toEqual({
      year: 2025,
      month: 4,
    });

    // 2025-03-31 18:29 UTC == 2025-03-31 23:59 IST
    const beforeIstMidnight = new Date("2025-03-31T18:29:00.000Z");
    expect(getCurrentIstDateString(beforeIstMidnight)).toBe("2025-03-31");
  });

  it("formats IST dates cleanly in English and Malayalam locales", () => {
    const enFormatted = formatDateIst("2026-03-15", "en");
    expect(enFormatted).toContain("2026");
    expect(enFormatted).toContain("15");

    const mlFormatted = formatDateIst("2026-03-15", "ml");
    expect(mlFormatted).toContain("2026");
  });
});

describe("Uniform ActionResult & Zod Error Envelope (src/lib/result.ts)", () => {
  it("constructs typed ok() and err() envelopes with UUID requestIds", () => {
    const success = ok({ receiptNo: 3001 });
    expect(success.ok).toBe(true);
    if (success.ok) {
      expect(success.data).toEqual({ receiptNo: 3001 });
      expect(success.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    }

    const failure = err(
      "VALIDATION_ERROR",
      "Invalid member payload",
      { phoneE164: ["Must be a valid Indian +91 mobile number"] },
      "req-fixed-123",
    );
    expect(failure.ok).toBe(false);
    if (!failure.ok) {
      expect(failure.error).toEqual({
        code: "VALIDATION_ERROR",
        message: "Invalid member payload",
        fieldErrors: {
          phoneE164: ["Must be a valid Indian +91 mobile number"],
        },
        requestId: "req-fixed-123",
      });
    }
  });

  it("formats ZodError issues into fieldErrors keyed by dot-path", () => {
    const schema = z.object({
      nameEn: z.string().min(2, "Name is too short"),
      allocations: z.array(
        z.object({
          amountPaise: z.number().positive("Amount must be positive"),
        }),
      ),
    });

    const parsed = schema.safeParse({
      nameEn: "A",
      allocations: [{ amountPaise: -5 }],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const formatted = formatZodFieldErrors(parsed.error);
      expect(formatted["nameEn"]).toEqual(["Name is too short"]);
      expect(formatted["allocations.0.amountPaise"]).toEqual([
        "Amount must be positive",
      ]);
    }
  });
});
