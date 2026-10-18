// Standard API error model.
// Source of truth: docs/06-API/03-Error_Model.md
//
// Envelope: { error: { code, category, message, correlation_id, details } }
// Codes keep the stable `BANKOS_<DOMAIN>_<CONDITION>` prefix for traceability.

export type ErrorCategory =
  | "validation"
  | "authentication"
  | "authorization"
  | "not_found"
  | "conflict"
  | "business_rejection"
  | "rate_limited"
  | "dependency_failure"
  | "timeout"
  | "unknown_outcome"
  | "internal_error";

export interface ErrorDetail {
  /** Dotted field path, e.g. `beneficiary.bank_code`. */
  field?: string;
  code: string;
  message: string;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    category: ErrorCategory;
    message: string;
    correlation_id: string | null;
    details: ErrorDetail[];
  };
}

export class ApiError extends Error {
  readonly code: string;
  readonly category: ErrorCategory;
  readonly status: number;
  readonly details: ErrorDetail[];

  constructor(
    code: string,
    category: ErrorCategory,
    status: number,
    message: string,
    details: ErrorDetail[] = []
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.category = category;
    this.status = status;
    this.details = details;
  }
}

export function validationError(details: ErrorDetail[]): ApiError {
  return new ApiError(
    "BANKOS_VALIDATION_ERROR",
    "validation",
    400,
    "The request contains invalid fields.",
    details
  );
}

export function invalidJsonError(): ApiError {
  return new ApiError("BANKOS_VALIDATION_ERROR", "validation", 400, "The request body is not valid JSON.", [
    { code: "invalid_json", message: "Send a single well-formed JSON object." }
  ]);
}

export function unauthorizedError(): ApiError {
  return new ApiError("BANKOS_AUTH_INVALID_TOKEN", "authentication", 401, "Authentication is required.");
}

export function notFoundError(): ApiError {
  return new ApiError("BANKOS_ROUTE_NOT_FOUND", "not_found", 404, "Route not found.");
}

export function internalError(): ApiError {
  return new ApiError("BANKOS_INTERNAL_ERROR", "internal_error", 500, "An internal error occurred.");
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** True for body-parser/express JSON syntax failures. */
export function isBodyParseError(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "entity.parse.failed"
  );
}

/**
 * Normalize any thrown value into an `ApiError`. Unknown errors become a generic
 * internal error so that their message and stack never reach the client.
 */
export function normalizeError(error: unknown): ApiError {
  if (isApiError(error)) return error;
  if (isBodyParseError(error)) return invalidJsonError();
  return internalError();
}

export function toEnvelope(error: unknown, correlationId: string | null): ErrorEnvelope {
  const apiError = normalizeError(error);
  return {
    error: {
      code: apiError.code,
      category: apiError.category,
      message: apiError.message,
      correlation_id: correlationId,
      details: apiError.details
    }
  };
}
