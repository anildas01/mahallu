import type { ZodError } from "zod";

export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export interface ActionError {
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  requestId: string;
}

export type ActionResult<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; error: ActionError };

function generateRequestId(): string {
  return globalThis.crypto.randomUUID();
}

export function ok<T>(data: T, requestId?: string): ActionResult<T> {
  return {
    ok: true,
    data,
    requestId: requestId ?? generateRequestId(),
  };
}

export function err(
  code: ErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>,
  requestId?: string,
): ActionResult<never> {
  const error: ActionError = {
    code,
    message,
    requestId: requestId ?? generateRequestId(),
  };

  if (fieldErrors && Object.keys(fieldErrors).length > 0) {
    error.fieldErrors = fieldErrors;
  }

  return {
    ok: false,
    error,
  };
}

export function formatZodFieldErrors(
  zodError: ZodError,
): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of zodError.issues) {
    const key =
      issue.path.length > 0 ? issue.path.map(String).join(".") : "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }

  return fieldErrors;
}
