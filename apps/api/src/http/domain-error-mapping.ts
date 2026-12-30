// Map domain failures onto the standard API error envelope
// (docs/06-API/03-Error_Model.md). The dependency direction is http → domain.
//
// Every code used here already exists in the documented error model. The
// idempotency codes below are the four named in docs/06-API/05-Idempotency.md §42.

import type { IdempotencyKeyError, IdempotencyOutcome } from "../domain/idempotency.js";
import type { ResolutionError } from "../domain/operation-resolution.js";
import type { WorkflowServiceError } from "../domain/request-workflow.js";
import {
  ApiError,
  branchScopeDeniedError,
  idempotencyKeyInvalidError,
  idempotencyKeyRequiredError,
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  notTheMakerError,
  operationNotFoundError,
  permissionDeniedError,
  requestNotFoundError,
  selfApprovalForbiddenError,
  selfResolutionForbiddenError,
  tenantMismatchError,
  unprovisionedActorError,
  validationError,
  versionConflictError
} from "./errors.js";

export function workflowErrorToApiError(error: WorkflowServiceError): ApiError {
  switch (error.code) {
    // Authorization failures (raised before the state rules).
    case "missing_permission":
      return permissionDeniedError();
    case "tenant_mismatch":
      return tenantMismatchError();
    case "out_of_scope_branch":
      return branchScopeDeniedError();
    case "not_the_maker":
      return notTheMakerError();
    case "unknown_actor":
      return unprovisionedActorError();
    case "unknown_assignee":
      return validationError([{ field: "assignee_subject", code: "unknown_staff", message: error.message }]);
    case "unknown_reason":
      return validationError([{ field: "reason_code", code: "unknown_reason", message: error.message }]);
    // Storage failures raised while loading or committing.
    case "not_found":
      return requestNotFoundError();
    // State-rule failures.
    case "version_conflict":
      return versionConflictError(error.message);
    case "invalid_transition":
      return invalidStateError(error.message);
    case "self_approval_forbidden":
      return selfApprovalForbiddenError();
    case "decision_note_required":
      return validationError([
        { field: "decision_note", code: "required", message: error.message }
      ]);
  }
}

export function resolutionErrorToApiError(error: ResolutionError): ApiError {
  switch (error.code) {
    // Authorization failures (raised before the state rules).
    case "missing_permission":
      return permissionDeniedError();
    case "tenant_mismatch":
      return tenantMismatchError();
    case "out_of_scope_branch":
      return branchScopeDeniedError();
    case "self_resolution_forbidden":
      return selfResolutionForbiddenError();
    // Storage failures raised while loading or committing.
    case "not_found":
      return operationNotFoundError();
    // State-rule failures.
    case "invalid_transition":
      return invalidStateError(error.message);
    case "decision_note_required":
      return validationError([
        { field: "note", code: "required", message: error.message }
      ]);
    case "evidence_reference_required":
      return validationError([
        { field: "evidence_reference", code: "required", message: error.message }
      ]);
  }
}

/** §6/§22/§23: the key is missing, or present and out of the contract's bounds. */
export function idempotencyKeyErrorToApiError(error: IdempotencyKeyError): ApiError {
  return error.code === "idempotency_key_required"
    ? idempotencyKeyRequiredError()
    : idempotencyKeyInvalidError(error.message);
}

/**
 * The idempotency outcomes that are protocol errors (§42). `null` means "not an
 * error — the endpoint contract decides the response", which covers:
 *
 *   created         → the new resource (201 by convention)
 *   replayed        → §8/§13 the original result, plus an `Idempotency-Replayed`
 *                     header if the convention is adopted (§25)
 *   in_progress     → §12 `202 Accepted` with the original reference
 *   unknown_outcome → §16 the ambiguity is preserved for the client
 *
 * `unknown_outcome` returning null is deliberate, not an oversight. §22 and §23
 * require the API specification to fix the exact code and status *per endpoint*,
 * and no endpoint here defines an unknown-outcome response yet — the error model
 * offers `BANKOS_TRANSFER_OUTCOME_UNKNOWN` only as a naming example. Inventing a
 * status would be inventing a contract, so it is recorded as an open item
 * instead (docs/06-API/05-Idempotency.md, open items).
 */
export function idempotencyOutcomeToApiError(outcome: IdempotencyOutcome): ApiError | null {
  switch (outcome.outcome) {
    case "conflict":
      return idempotencyKeyReusedError();
    case "expired":
      return idempotencyRecordExpiredError();
    default:
      return null;
  }
}
