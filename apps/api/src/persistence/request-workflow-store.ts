// Durable request/approval workflow store (ticket B13b).
//
// B13a decided the rules and they are pure. Purity is the point — but it also
// means the rules cannot stop two checkers deciding the same request, because
// `apply()` over an immutable snapshot legitimately succeeds twice (there is a
// test that says so). Exclusivity has to come from storage, and this is where it
// comes from:
//
//   load()   → the request as it currently is, tenant-scoped
//   commit() → UPDATE ... WHERE id = $1 AND tenant_id = $2 AND version = $3
//
// Zero rows updated means another writer won the race. The caller re-reads and
// reports BANKOS_RESOURCE_VERSION_CONFLICT rather than silently overwriting a
// decision someone else already made. That is the whole reason this module
// exists; everything else here is mapping.
//
// The domain works in identity-provider subjects; the schema works in
// `staff_user` rows (`decided_by uuid REFERENCES staff_user`, matching
// `workflow_approval.actor_id`). This module is the only place that translates,
// so the rest of the code never has to think about it.

import type { Pool } from "pg";

import type { Principal } from "../auth/model.js";
import {
  handleWorkflowCommand,
  type RequestWorkflowCommand,
  type RequestWorkflowState,
  type OutcomeStatus,
  type RequestWorkflowStatus,
  type ServiceResult,
  type WorkflowServiceError
} from "../domain/request-workflow.js";

/** The minimal database surface this store needs. Keeps it easy to fake. */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
}

export type CommitResult = { ok: true; state: RequestWorkflowState } | { ok: false; reason: "version_conflict" };

export interface RequestWorkflowRepository {
  load(tenantId: string, requestId: string): Promise<RequestWorkflowState | null>;
  /**
   * Write `next` only if the stored version still equals `expectedVersion`.
   * The stored version becomes `expectedVersion + 1`.
   */
  commit(next: RequestWorkflowState, expectedVersion: number): Promise<CommitResult>;
}

interface RequestRow {
  id: string;
  tenant_id: string;
  branch_reference: string | null;
  status: string;
  outcome_status: string;
  version: number;
  assignee_subject: string | null;
  created_at: Date;
  updated_at: Date;
  sla_due_at: Date | null;
  decided_at: Date | null;
  decision_note: string | null;
  maker_subject: string;
  decided_by_subject: string | null;
}

const LOAD_SQL = `
SELECT r.id,
       r.tenant_id,
       r.branch_reference,
       r.status,
       r.outcome_status,
       r.version,
       r.assignee_subject,
       r.created_at,
       r.updated_at,
       r.sla_due_at,
       r.decided_at,
       r.decision_note,
       maker.external_subject   AS maker_subject,
       decider.external_subject AS decided_by_subject
  FROM operational_request r
  JOIN staff_user maker   ON maker.id = r.created_by
  LEFT JOIN staff_user decider ON decider.id = r.decided_by
 WHERE r.id = $1
   AND r.tenant_id = $2`;

// The compare-and-swap. `version = $3` is the guard; `version + 1` is the new
// lock value. `decided_by` is resolved from the subject in the same statement so
// the write is atomic with respect to the identity lookup.
const COMMIT_SQL = `
UPDATE operational_request r
   SET status            = $4,
       outcome_status    = $5,
       version           = r.version + 1,
       updated_at        = $6,
       assignee_subject  = $7,
       decided_at        = $8,
       decision_note     = $9,
       decided_by        = (SELECT id FROM staff_user
                             WHERE tenant_id = r.tenant_id
                               AND external_subject = $10)
 WHERE r.id = $1
   AND r.tenant_id = $2
   AND r.version = $3
RETURNING r.version`;

const STAFF_SQL = `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toState(row: RequestRow): RequestWorkflowState {
  return {
    requestId: row.id,
    tenantId: row.tenant_id,
    branchId: row.branch_reference,
    status: row.status as RequestWorkflowStatus,
    version: row.version,
    makerSubject: row.maker_subject,
    assigneeSubject: row.assignee_subject,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    slaDueAt: iso(row.sla_due_at),
    decidedAt: iso(row.decided_at),
    decidedBy: row.decided_by_subject,
    decisionNote: row.decision_note,
    outcomeStatus: row.outcome_status as OutcomeStatus
  };
}

export function createRequestWorkflowRepository(db: Queryable | Pool): RequestWorkflowRepository {
  return {
    async load(tenantId, requestId) {
      const { rows } = await db.query(LOAD_SQL, [requestId, tenantId]);
      const row = rows[0] as RequestRow | undefined;
      return row === undefined ? null : toState(row);
    },

    async commit(next, expectedVersion) {
      // Fail loudly rather than silently dropping the checker's identity: an
      // unprovisioned subject would otherwise write `decided_by = NULL` and lose
      // the audit trail of who decided.
      if (next.decidedBy !== null) {
        const { rows } = await db.query(STAFF_SQL, [next.tenantId, next.decidedBy]);
        if (rows.length === 0) {
          const error: WorkflowServiceError = {
            code: "unknown_actor",
            message: "The authenticated subject has no staff record in this tenant."
          };
          throw new UnknownActorError(error);
        }
      }

      const { rows } = await db.query(COMMIT_SQL, [
        next.requestId,
        next.tenantId,
        expectedVersion,
        next.status,
        next.outcomeStatus,
        new Date(next.updatedAt).toISOString(),
        next.assigneeSubject,
        isoDate(next.decidedAt),
        next.decisionNote,
        next.decidedBy
      ]);

      if (rows.length === 0) return { ok: false, reason: "version_conflict" };
      return { ok: true, state: { ...next, version: expectedVersion + 1 } };
    }
  };
}

function isoDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

/** Raised when a subject cannot be resolved to a staff row. Carries an error code. */
export class UnknownActorError extends Error {
  readonly workflowError: WorkflowServiceError;

  constructor(workflowError: WorkflowServiceError) {
    super(workflowError.message);
    this.name = "UnknownActorError";
    this.workflowError = workflowError;
  }
}

/**
 * Load → apply the rules → commit, with the compare-and-swap closing the window
 * between the read and the write.
 *
 * `command.expectedVersion` expresses the *caller's* view (rejecting a stale
 * client), while the `commit` guard catches a writer that slipped in between our
 * load and our write. Both are needed; neither replaces the other.
 */
export async function applyDurably(
  repository: RequestWorkflowRepository,
  principal: Principal,
  tenantId: string,
  requestId: string,
  command: RequestWorkflowCommand
): Promise<ServiceResult> {
  const state = await repository.load(tenantId, requestId);
  if (state === null) {
    return { ok: false, error: { code: "not_found", message: "The requested request was not found." } };
  }

  const decided = handleWorkflowCommand(principal, state, command);
  if (!decided.ok) return { ok: false, error: decided.error };

  let committed: CommitResult;
  try {
    committed = await repository.commit(decided.state, state.version);
  } catch (error) {
    if (error instanceof UnknownActorError) return { ok: false, error: error.workflowError };
    throw error;
  }

  if (!committed.ok) {
    return {
      ok: false,
      error: {
        code: "version_conflict",
        message: `Request ${requestId} was changed by someone else; reload and retry.`
      }
    };
  }

  return { ok: true, state: committed.state };
}
