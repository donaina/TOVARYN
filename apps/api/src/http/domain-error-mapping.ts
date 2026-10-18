// Map domain failures onto the standard API error envelope
// (docs/06-API/03-Error_Model.md). The dependency direction is http → domain.
//
// Every code used here already exists in the documented error model; B13a
// introduces no new BANKOS_* code.

import type { WorkflowServiceError } from "../domain/request-workflow.js";
import {
  ApiError,
  branchScopeDeniedError,
  invalidStateError,
  notTheMakerError,
  permissionDeniedError,
  requestNotFoundError,
  selfApprovalForbiddenError,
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
