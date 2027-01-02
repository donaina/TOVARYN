// What the CRM routes share: checking input, guards, and turning a refusal into an answer.

import type { Request, RequestHandler, Response } from "express";

import { protect, requirePermission } from "../auth/middleware.js";
import type { Permission } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import { encodeAnnotationCursor, type AnnotationCursor } from "../domain/case-annotations.js";
import type { CaseServiceError } from "../domain/case.js";
import { CUSTOMER_NUMBER, type CrmError, type CrmOutcome, type CrmService } from "../domain/crm.js";
import { readIdempotency, toApiError } from "./case-routes.js";
import { ApiError, permissionDeniedError, validationError } from "./errors.js";
import { unknownKeys, validateObject, type FieldRule } from "./validation.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PostgreSQL text cannot hold a null character. */
export const STORABLE = { pattern: /^[^\0]*$/, patternMessage: "The text contains a character that cannot be stored." };

export interface CrmRoutesOptions {
  verifier: TokenVerifier;
  service: CrmService;
  onAuthDenied?: (_reason: string) => void;
}

export function bodyOf(req: Request, rules: readonly FieldRule[]): Record<string, unknown> {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, rules.map((rule) => rule.field)), ...validateObject(body, rules)];
  if (errors.length > 0) throw validationError(errors);
  return body as Record<string, unknown>;
}

export function customerOf(req: Request): string {
  const raw = req.params.customerId;
  if (typeof raw === "string" && CUSTOMER_NUMBER.test(raw)) return raw;
  throw validationError([{ field: "customerId", code: "invalid_format", message: "customerId is not a customer number." }]);
}

export function idOf(req: Request, name: string): string {
  const raw = req.params[name];
  if (typeof raw === "string" && UUID.test(raw)) return raw.toLowerCase();
  throw validationError([{ field: name, code: "invalid_format", message: `${name} must be a UUID.` }]);
}

/** `expected_version`, a whole number the database can hold. */
export function versionOf(body: Record<string, unknown>): number {
  const version = body.expected_version as number;
  if (Number.isInteger(version) && version >= 0 && version <= 2_147_483_647) return version;
  throw validationError([{ field: "expected_version", code: "invalid", message: "expected_version must be a whole number, 0 or more." }]);
}

export function pageToWire(limit: number, next: AnnotationCursor | null): Record<string, unknown> {
  return { limit, next_cursor: next === null ? null : encodeAnnotationCursor(next), has_more: next !== null };
}

function crmApiError(error: CrmError | CaseServiceError): ApiError {
  const pointed = "field" in error ? error.field : undefined;
  const at = (field: string, code: string) => validationError([{ field: pointed ?? field, code, message: error.message }]);
  switch (error.code) {
    case "crm_permission":
      return permissionDeniedError();
    case "crm_text_invalid":
      return at("text", "invalid");
    case "crm_reason_invalid":
      return at("reason", "invalid");
    case "crm_category_required":
      return at("category", "required");
    case "crm_code_unknown":
      return new ApiError("BANKOS_CRM_CODE_UNKNOWN", "validation", 400, error.message, [{ field: pointed ?? "category", code: "unknown", message: error.message }]);
    case "crm_branch_required":
      return new ApiError("BANKOS_CRM_BRANCH_REQUIRED", "validation", 400, error.message, [{ field: "branch_code", code: "required", message: error.message }]);
    case "crm_branch_not_allowed":
      return new ApiError("BANKOS_CRM_BRANCH_NOT_ALLOWED", "authorization", 403, error.message);
    case "crm_branch_unknown":
      return new ApiError("BANKOS_CRM_CODE_UNKNOWN", "validation", 400, error.message, [{ field: "branch_code", code: "unknown", message: error.message }]);
    case "crm_manager_unknown":
      return at("manager_subject", "unknown_staff");
    case "crm_unchanged":
      return at("manager_subject", "unchanged");
    case "crm_customer_unknown":
      return new ApiError("BANKOS_CRM_CUSTOMER_UNKNOWN", "not_found", 404, error.message);
    case "crm_customer_unchecked":
      return new ApiError("BANKOS_CRM_CUSTOMER_UNCHECKED", "dependency_failure", 503, error.message);
    case "crm_note_not_found":
      return new ApiError("BANKOS_CRM_NOTE_NOT_FOUND", "not_found", 404, error.message);
    case "crm_already_final":
      return new ApiError("BANKOS_CRM_ALREADY_FINAL", "conflict", 409, error.message);
    case "crm_contact_not_found":
      return new ApiError("BANKOS_CRM_CONTACT_NOT_FOUND", "not_found", 404, error.message);
    case "crm_time_invalid":
      return at("due_at", "invalid");
    case "crm_plan_limit":
      return new ApiError("BANKOS_CRM_PLAN_LIMIT", "conflict", 409, error.message);
    default:
      return toApiError(error);
  }
}

export function valueOf<T>(outcome: CrmOutcome<T>): T {
  if (!outcome.ok) throw crmApiError(outcome.error);
  return outcome.value;
}

/** Paths, guards and the key of a change, the same for every CRM route. */
export function crmKit({ verifier, onAuthDenied }: CrmRoutesOptions) {
  const tenant = "/api/v1/tenants/:tenantId";
  const customer = `${tenant}/customers/:customerId`;
  const tenantOf = (req: Request) => req.params.tenantId as string;
  const guard = (permission: Permission) => [
    ...protect(verifier, permission, { tenantParam: "tenantId", onDenied: onAuthDenied }),
    requirePermission("customer.read", { onDenied: onAuthDenied })
  ];
  const handle = (work: (_req: Request, _res: Response) => Promise<void>): RequestHandler => (req, res, next) => {
    work(req, res).catch(next);
  };
  const keyOf = (req: Request, res: Response, operation: string, target: Record<string, unknown>) => {
    const key = readIdempotency(req, res, operation, { tenant_id: tenantOf(req), ...target, body: (req.body ?? {}) as unknown });
    if (!key.ok) throw key.error;
    return key.value;
  };
  return { tenant, customer, tenantOf, guard, handle, keyOf };
}
