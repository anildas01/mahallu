const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

/**
 * Validates and normalizes an internal redirect target to prevent open redirects.
 * Only same-origin relative paths starting with a single `/` (and not `//`, `\`,
 * control characters, or external schemes) are permitted.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!candidate || typeof candidate !== "string") {
    return fallback;
  }

  const trimmed = candidate.trim();
  if (
    trimmed.length === 0 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_PATTERN.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, "http://mahallu.local");
    if (
      parsed.origin !== "http://mahallu.local" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//")
    ) {
      return fallback;
    }

    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
