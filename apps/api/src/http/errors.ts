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

/**
 * Authorization failure. The specific permission is safe to echo (it is a
 * static capability name, not user data) and makes support far easier.
 */
export function permissionDeniedError(permission?: string): ApiError {
  const details =
    permission === undefined ? [] : [{ code: "missing_permission", message: `Permission required: ${permission}.` }];
  return new ApiError(
    "BANKOS_AUTH_PERMISSION_DENIED",
    "authorization",
    403,
    "You do not have permission to perform this action.",
    details
  );
}

/** Tenant isolation (docs/06-API/02 §22). New code: none existed for this. */
export function tenantMismatchError(): ApiError {
  return new ApiError(
    "BANKOS_AUTH_TENANT_MISMATCH",
    "authorization",
    403,
    "The requested resource belongs to another tenant."
  );
}

/**
 * The detail route has no tenant path parameter, so a tenant-less platform
 * principal cannot name which tenant owns the request. This is a scoped-resource
 * refusal, not a statement that the request exists in another tenant.
 */
export function tenantContextRequiredError(): ApiError {
  return new ApiError(
    "BANKOS_AUTH_TENANT_MISMATCH",
    "authorization",
    403,
    "A tenant context is required to read this resource."
  );
}

/** Maker and checker must be different people. */
export function selfApprovalForbiddenError(): ApiError {
  return new ApiError(
    "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN",
    "business_rejection",
    409,
    "The same person cannot approve their own request."
  );
}

/** The person who initiated an operation cannot resolve its UNKNOWN outcome. */
export function selfResolutionForbiddenError(): ApiError {
  return new ApiError(
    "BANKOS_WORKFLOW_SELF_RESOLUTION_FORBIDDEN",
    "business_rejection",
    409,
    "The person who initiated this operation cannot resolve its UNKNOWN outcome."
  );
}

/** A state-machine rule was violated (an illegal or no-longer-legal transition). */
export function invalidStateError(message: string): ApiError {
  return new ApiError("BANKOS_INVALID_STATE", "business_rejection", 409, message);
}

/** Optimistic-lock failure: the caller acted on a stale version. */
export function versionConflictError(message: string): ApiError {
  return new ApiError("BANKOS_RESOURCE_VERSION_CONFLICT", "conflict", 409, message);
}

/**
 * Branch scope denial (docs/06-API/02 §20). Reuses the documented
 * BANKOS_AUTH_PERMISSION_DENIED code; the detail distinguishes it from a
 * missing permission.
 */
export function branchScopeDeniedError(): ApiError {
  return new ApiError(
    "BANKOS_AUTH_PERMISSION_DENIED",
    "authorization",
    403,
    "The requested resource is outside your branch scope.",
    [{ code: "out_of_scope_branch", message: "The resource belongs to a branch outside your scope." }]
  );
}

/** Withdrawing a request is limited to its maker. */
export function notTheMakerError(): ApiError {
  return new ApiError(
    "BANKOS_AUTH_PERMISSION_DENIED",
    "authorization",
    403,
    "Only the maker of a request may withdraw it.",
    [{ code: "not_the_maker", message: "You are not the maker of this request." }]
  );
}

/** A required dependency (e.g. the JWKS endpoint) is unreachable. */
export function dependencyFailureError(): ApiError {
  return new ApiError(
    "BANKOS_PROVIDER_UNAVAILABLE",
    "dependency_failure",
    503,
    "A required service is temporarily unavailable."
  );
}

export function notFoundError(): ApiError {
  return new ApiError("BANKOS_ROUTE_NOT_FOUND", "not_found", 404, "Route not found.");
}

// ── Idempotency (docs/06-API/05-Idempotency.md §42) ──────────────────────────
// All four codes are the documented ones. Nothing new is introduced.
//
// `BANKOS_IDEMPOTENCY_OPERATION_IN_PROGRESS` is deliberately absent: §12 says the
// response to a duplicate while the original is still running is `202 Accepted`
// with the original reference, which is not an error. The code exists for a
// contract that chooses to reject instead, and no endpoint here makes that choice
// yet. Not pre-emptively adding an unused factory for it.

/** §6: an eligible operation was called without a key. */
export function idempotencyKeyRequiredError(): ApiError {
  return new ApiError(
    "BANKOS_IDEMPOTENCY_KEY_REQUIRED",
    "validation",
    400,
    "This operation requires an Idempotency-Key header."
  );
}

/** §23: the key is present but outside the contract's bounds. */
export function idempotencyKeyInvalidError(message: string): ApiError {
  return new ApiError("BANKOS_IDEMPOTENCY_KEY_INVALID", "validation", 400, message, [
    { field: "Idempotency-Key", code: "invalid", message }
  ]);
}

/** §9: the same key was reused with materially different request data. */
export function idempotencyKeyReusedError(): ApiError {
  return new ApiError(
    "BANKOS_IDEMPOTENCY_KEY_REUSED",
    "conflict",
    409,
    "This Idempotency-Key was already used for a different request. Use a new key for a new request."
  );
}

/** §21: the record exists but is past its retention window. */
export function idempotencyRecordExpiredError(): ApiError {
  return new ApiError(
    "BANKOS_IDEMPOTENCY_RECORD_EXPIRED",
    "conflict",
    409,
    "This Idempotency-Key is past its retention window and cannot be reused. Generate a new key."
  );
}

/**
 * A referenced TOVARYN record does not exist. Follows the documented naming
 * convention §5 `<DOMAIN>_<CONDITION>` and mirrors the documented
 * `BANKOS_CASE_NOT_FOUND` example.
 */
export function requestNotFoundError(): ApiError {
  return new ApiError("BANKOS_REQUEST_NOT_FOUND", "not_found", 404, "The requested request was not found.");
}

/** A referenced operation does not exist. */
export function operationNotFoundError(): ApiError {
  return new ApiError("BANKOS_OPERATION_NOT_FOUND", "not_found", 404, "The requested operation was not found.");
}

/** A referenced case does not exist (B25a). Same convention and example code. */
export function caseNotFoundError(): ApiError {
  return new ApiError("BANKOS_CASE_NOT_FOUND", "not_found", 404, "The requested case was not found.");
}

/** Resolving a case requires a note (BANKOS-CASE-210). Absent is a business rejection. */
export function caseResolutionRequiredError(): ApiError {
  return new ApiError(
    "BANKOS_CASE_RESOLUTION_REQUIRED",
    "business_rejection",
    409,
    "A resolution note is required to resolve a case.",
    [{ field: "note", code: "required", message: "Supply a resolution note." }]
  );
}

/**
 * The same document is already attached to this case (B25b, BANKOS-CASE-181).
 * Evidence is not versioned in place; the document platform mints a new
 * reference for a new version.
 */
export function caseEvidenceDuplicateError(): ApiError {
  return new ApiError(
    "BANKOS_CASE_EVIDENCE_DUPLICATE",
    "business_rejection",
    409,
    "This document is already attached to the case.",
    [{ field: "document_reference", code: "duplicate", message: "Use the document platform's new version reference." }]
  );
}

/** A referenced notification does not exist (B27a). */
export function notificationNotFoundError(): ApiError {
  return new ApiError(
    "BANKOS_NOTIFICATION_NOT_FOUND",
    "not_found",
    404,
    "The requested notification was not found."
  );
}

/** No published template matches the requested intent (B27a). */
export function notificationTemplateNotFoundError(): ApiError {
  return new ApiError(
    "BANKOS_NOTIFICATION_TEMPLATE_NOT_FOUND",
    "validation",
    400,
    "No published template matches the requested notification.",
    [{ field: "template_key", code: "not_found", message: "Use a published template key." }]
  );
}

/** A stored template is structurally invalid. This is a configuration defect. */
export function notificationTemplateInvalidError(message: string): ApiError {
  return new ApiError(
    "BANKOS_NOTIFICATION_TEMPLATE_INVALID",
    "business_rejection",
    409,
    message
  );
}

/**
 * D16 is open, so the reference sandbox can only contact synthetic addresses.
 * This is a policy refusal, not a malformed field.
 */
export function notificationRecipientBlockedError(message: string): ApiError {
  return new ApiError(
    "BANKOS_NOTIFICATION_RECIPIENT_BLOCKED",
    "business_rejection",
    409,
    message,
    [{ field: "recipient_reference", code: "blocked", message }]
  );
}

/** A provisional outcome must not contact a customer (reviewed B27a decision). */
export function notificationProvisionalContactRefusedError(): ApiError {
  return new ApiError(
    "BANKOS_NOTIFICATION_PROVISIONAL_CONTACT_REFUSED",
    "business_rejection",
    409,
    "A provisional or unknown outcome must not contact a customer.",
    [
      {
        field: "outcome_basis",
        code: "provisional_contact_refused",
        message: "Use a staff notification until D16 defines the customer wording and consent basis."
      }
    ]
  );
}

/**
 * The caller authenticated, but their subject has no provisioned staff record in
 * this tenant. Distinguished from a missing permission by an error detail; no new
 * BANKOS_* code is introduced.
 */
export function unprovisionedActorError(): ApiError {
  return new ApiError(
    "BANKOS_AUTH_PERMISSION_DENIED",
    "authorization",
    403,
    "Your identity is not provisioned for this tenant.",
    [{ code: "unprovisioned_actor", message: "No staff record matches the authenticated subject." }]
  );
}

export function internalError(): ApiError {
  return new ApiError("BANKOS_INTERNAL_ERROR", "internal_error", 500, "An internal error occurred.");
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** The body is larger than this route accepts. */
export function payloadTooLargeError(): ApiError {
  return new ApiError("BANKOS_PAYLOAD_TOO_LARGE", "validation", 413, "The request is larger than this service accepts.");
}

function bodyErrorType(value: unknown): unknown {
  return typeof value === "object" && value !== null ? (value as { type?: unknown }).type : undefined;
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
  if (bodyErrorType(error) === "entity.too.large") return payloadTooLargeError();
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
