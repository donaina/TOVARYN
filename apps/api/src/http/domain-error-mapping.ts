// Map domain failures onto the standard API error envelope
// (docs/06-API/03-Error_Model.md). The dependency direction is http → domain.
//
// Every code used here already exists in the documented error model; B13a
// introduces no new BANKOS_* code.

import type { WorkflowError } from "../domain/request-workflow.js";
import {
  ApiError,
  invalidStateError,
  selfApprovalForbiddenError,
  validationError,
  versionConflictError
} from "./errors.js";

export function workflowErrorToApiError(error: WorkflowError): ApiError {
  switch (error.code) {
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
