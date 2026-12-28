/**
 * Indian numbering system amount-in-words converter (English + Malayalam).
 * Operates strictly on exact integer paise (`bigint` or safe integer `number`)
 * with zero IEEE-754 floating-point drift.
 */

const EN_ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const;

const EN_TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const;

const ML_UNDER_20 = [
  "",
  "ഒന്ന്",
  "രണ്ട്",
  "മൂന്ന്",
  "നാല്",
  "അഞ്ച്",
  "ആറ്",
  "ഏഴ്",
  "എട്ട്",
  "ഒൻപത്",
  "പത്ത്",
  "പതിനൊന്ന്",
  "പന്ത്രണ്ട്",
  "പതിമൂന്ന്",
  "പതിനാല്",
  "പതിനഞ്ച്",
  "പതിനാറ്",
  "പതിനേഴ്",
  "പതിനെട്ട്",
  "പത്തൊൻപത്",
] as const;

const ML_TENS_STANDALONE = [
  "",
  "പത്ത്",
  "ഇരുപത്",
  "മുപ്പത്",
  "നാല്പത്",
  "അൻപത്",
  "അറുപത്",
  "എഴുപത്",
  "എൺപത്",
  "തൊണ്ണൂറ്",
] as const;

const ML_TENS_PREFIX = [
  "",
  "പതി",
  "ഇരുപത്തി",
  "മുപ്പത്തി",
  "നാല്പത്തി",
  "അൻപത്തി",
  "അറുപത്തി",
  "എഴുപത്തി",
  "എൺപത്തി",
  "തൊണ്ണൂറ്റി",
] as const;

const ML_HUNDREDS_STANDALONE = [
  "",
  "നൂറ്",
  "ഇരുന്നൂറ്",
  "മുന്നൂറ്",
  "നാനൂറ്",
  "അഞ്ഞൂറ്",
  "അറുന്നൂറ്",
  "എഴുന്നൂറ്",
  "എണ്ണൂറ്",
  "തൊള്ളായിരം",
] as const;

const ML_HUNDREDS_PREFIX = [
  "",
  "നൂറ്റി",
  "ഇരുന്നൂറ്റി",
  "മുന്നൂറ്റി",
  "നാനൂറ്റി",
  "അഞ്ഞൂറ്റി",
  "അറുന്നൂറ്റി",
  "എഴുന്നൂറ്റി",
  "എണ്ണൂറ്റി",
  "തൊള്ളായിരത്തി",
] as const;

const ML_THOUSANDS_EXACT: Record<number, string> = {
  1: "ആയിരം",
  2: "രണ്ടായിരം",
  3: "മൂവായിരം",
  4: "നാലായിരം",
  5: "അയ്യായിരം",
  6: "ആറായിരം",
  7: "ഏഴായിരം",
  8: "എട്ടായിരം",
  9: "ഒൻപതിനായിരം",
  10: "പതിനായിരം",
};

const ML_THOUSANDS_PREFIX: Record<number, string> = {
  1: "ആയിരത്തി",
  2: "രണ്ടായിരത്തി",
  3: "മൂവായിരത്തി",
  4: "നാലായിരത്തി",
  5: "അയ്യായിരത്തി",
  6: "ആറായിരത്തി",
  7: "ഏഴായിരത്തി",
  8: "എട്ടായിരത്തി",
  9: "ഒൻപതിനായിരത്തി",
  10: "പതിനായിരത്തി",
};

function normalizePaise(paise: bigint | number): bigint {
  if (typeof paise === "bigint") {
    return paise;
  }
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError(
      `Amount in paise must be a safe integer or bigint; received ${paise}`,
    );
  }
  return BigInt(paise);
}

function englishUnder100(n: number): string {
  if (n < 20) {
    return EN_ONES[n] ?? "";
  }
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one === 0 ? (EN_TENS[ten] ?? "") : `${EN_TENS[ten]}-${EN_ONES[one]}`;
}

function englishUnder1000(n: number): string {
  if (n === 0) {
    return "";
  }
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) {
    parts.push(`${EN_ONES[hundred]} Hundred`);
  }
  if (rest > 0) {
    parts.push(englishUnder100(rest));
  }
  return parts.join(" ");
}

function englishIndianInteger(value: bigint): string {
  if (value === 0n) {
    return "Zero";
  }

  const parts: string[] = [];
  const crores = value / 10_000_000n;
  let rem = value % 10_000_000n;

  if (crores > 0n) {
    parts.push(`${englishIndianInteger(crores)} Crore`);
  }

  const lakhs = Number(rem / 100_000n);
  rem = rem % 100_000n;
  if (lakhs > 0) {
    parts.push(`${englishUnder100(lakhs)} Lakh`);
  }

  const thousands = Number(rem / 1_000n);
  rem = rem % 1_000n;
  if (thousands > 0) {
    parts.push(`${englishUnder100(thousands)} Thousand`);
  }

  const underThousand = Number(rem);
  if (underThousand > 0) {
    parts.push(englishUnder1000(underThousand));
  }

  return parts.join(" ");
}

function malayalamUnder100(n: number): string {
  if (n <= 0) {
    return "";
  }
  if (n < 20) {
    return ML_UNDER_20[n] ?? "";
  }
  const ten = Math.floor(n / 10);
  const one = n % 10;
  if (one === 0) {
    return ML_TENS_STANDALONE[ten] ?? "";
  }
  return `${ML_TENS_PREFIX[ten]}${ML_UNDER_20[one]}`;
}

function malayalamUnder1000(n: number): string {
  if (n <= 0) {
    return "";
  }
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  if (hundred === 0) {
    return malayalamUnder100(rest);
  }
  if (rest === 0) {
    return ML_HUNDREDS_STANDALONE[hundred] ?? "";
  }
  return `${ML_HUNDREDS_PREFIX[hundred]} ${malayalamUnder100(rest)}`;
}

function malayalamIndianInteger(value: bigint): string {
  if (value === 0n) {
    return "പൂജ്യം";
  }

  const parts: string[] = [];
  const crores = value / 10_000_000n;
  let rem = value % 10_000_000n;

  if (crores > 0n) {
    const croreLabel =
      crores === 1n ? "ഒരു കോടി" : `${malayalamIndianInteger(crores)} കോടി`;
    parts.push(croreLabel);
  }

  const lakhs = Number(rem / 100_000n);
  rem = rem % 100_000n;
  if (lakhs > 0) {
    const hasLower = rem > 0n;
    if (lakhs === 1) {
      parts.push(hasLower ? "ഒരു ലക്ഷത്തി" : "ഒരു ലക്ഷം");
    } else {
      const prefix = malayalamUnder100(lakhs);
      parts.push(hasLower ? `${prefix} ലക്ഷത്തി` : `${prefix} ലക്ഷം`);
    }
  }

  const thousands = Number(rem / 1_000n);
  rem = rem % 1_000n;
  if (thousands > 0) {
    const hasLower = rem > 0n;
    const exactForm = hasLower
      ? ML_THOUSANDS_PREFIX[thousands]
      : ML_THOUSANDS_EXACT[thousands];
    if (exactForm) {
      parts.push(exactForm);
    } else {
      const prefix = malayalamUnder100(thousands);
      parts.push(hasLower ? `${prefix} ആയിരത്തി` : `${prefix} ആയിരം`);
    }
  }

  const underThousand = Number(rem);
  if (underThousand > 0) {
    parts.push(malayalamUnder1000(underThousand));
  }

  return parts.join(" ");
}

/**
 * Converts exact integer paise into Indian numbering English receipt words.
 * Example: `12500000n` (₹1,25,000.00) -> `"Rupees One Lakh Twenty-Five Thousand Only"`
 */
export function paiseToEnglishWords(paise: bigint | number): string {
  const amount = normalizePaise(paise);
  const isNegative = amount < 0n;
  const abs = isNegative ? -amount : amount;
  const rupees = abs / 100n;
  const remPaise = Number(abs % 100n);

  const prefix = isNegative ? "Minus " : "";

  if (rupees === 0n && remPaise === 0) {
    return "Rupees Zero Only";
  }

  if (rupees > 0n && remPaise === 0) {
    return `${prefix}Rupees ${englishIndianInteger(rupees)} Only`;
  }

  const paiseWord = `${englishUnder100(remPaise)} ${remPaise === 1 ? "Paisa" : "Paise"}`;

  if (rupees === 0n) {
    return `${prefix}${paiseWord} Only`;
  }

  return `${prefix}Rupees ${englishIndianInteger(rupees)} and ${paiseWord} Only`;
}

/**
 * Converts exact integer paise into Indian numbering Malayalam receipt words.
 * Example: `100000n` (₹1,000.00) -> `"ആയിരം രൂപ മാത്രം"`
 */
export function paiseToMalayalamWords(paise: bigint | number): string {
  const amount = normalizePaise(paise);
  const isNegative = amount < 0n;
  const abs = isNegative ? -amount : amount;
  const rupees = abs / 100n;
  const remPaise = Number(abs % 100n);

  const prefix = isNegative ? "മൈനസ് " : "";

  if (rupees === 0n && remPaise === 0) {
    return "പൂജ്യം രൂപ മാത്രം";
  }

  if (rupees > 0n && remPaise === 0) {
    return `${prefix}${malayalamIndianInteger(rupees)} രൂപ മാത്രം`;
  }

  const paiseWord = `${malayalamUnder100(remPaise)} പൈസ`;

  if (rupees === 0n) {
    return `${prefix}${paiseWord} മാത്രം`;
  }

  return `${prefix}${malayalamIndianInteger(rupees)} രൂപ ${paiseWord} മാത്രം`;
}

export function paiseToBilingualWords(paise: bigint | number): {
  en: string;
  ml: string;
} {
  return {
    en: paiseToEnglishWords(paise),
    ml: paiseToMalayalamWords(paise),
  };
}
