// Durable request/approval workflow store (ticket B13b; audit/outbox in B13c).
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
// B13c adds the evidence that was missing: the state change, its append-only
// audit event and its transactional outbox event are written in ONE transaction.
// If either evidence write fails, the decision rolls back. The event payload is
// deliberately minimal and never carries the decision note.
//
// The domain works in identity-provider subjects; the schema works in
// `staff_user` rows (`decided_by uuid REFERENCES staff_user`, matching
// `workflow_approval.actor_id`). This module is the only place that translates,
// so the rest of the code never has to think about it.

import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import {
  handleWorkflowCommand,
  type RequestWorkflowCommand,
  type RequestWorkflowState,
  type OutcomeStatus,
  type RequestWorkflowStatus,
  type ServiceResult,
  type WorkflowAction,
  type WorkflowServiceError
} from "../domain/request-workflow.js";
import { appendAuditEvent } from "./audit-store.js";
import { enqueueEvent } from "./outbox-store.js";

export type CommitResult = { ok: true; state: RequestWorkflowState } | { ok: false; reason: "version_conflict" };

/**
 * The caller's account of the command that produced `next`. The store cannot
 * infer the assigner from the resulting state: `assign` changes the assignee,
 * not the actor. It also cannot infer the correlation id. Both are evidence
 * inputs, so they are explicit rather than reconstructed.
 */
export interface WorkflowCommitContext {
  action: WorkflowAction;
  actorSubject: string;
  correlationId?: string | null;
}

export interface RequestWorkflowRepository {
  load(_tenantId: string, _requestId: string): Promise<RequestWorkflowState | null>;
  /**
   * Write `next` only if the stored version still equals `expectedVersion`.
   * The stored version becomes `expectedVersion + 1`. The audit and outbox rows
   * are written in the same transaction.
   */
  commit(
    _next: RequestWorkflowState,
    _expectedVersion: number,
    _context: WorkflowCommitContext
  ): Promise<CommitResult>;
}

/**
 * The minimal query surface shared by a pool and an open transaction. The
 * command service must apply the state change, its evidence and the idempotency
 * record through one client, so it cannot use the pool-backed repository above.
 */
export interface RequestWorkflowQueryable {
  query(_text: string, _values?: unknown[]): Promise<{ rows: unknown[]; rowCount?: number | null }>;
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

interface LockedRequestRow {
  status: string;
  version: number;
  assignee_subject: string | null;
  outcome_status: string;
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

// Lock the exact row before writing evidence, so the audit `before_state` is the
// version the update actually replaces rather than the caller's stale view.
const LOCK_SQL = `
SELECT status, version, assignee_subject, outcome_status
  FROM operational_request
 WHERE id = $1
   AND tenant_id = $2
 FOR UPDATE`;

const STAFF_SQL = `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`;

const AUDIT_ACTION: Record<WorkflowAction, string> = {
  assign: "request.assigned",
  approve: "request.approved",
  reject: "request.rejected",
  withdraw: "request.withdrawn"
};

const EVENT_TYPE: Record<WorkflowAction, string> = {
  assign: "workflow.instance.assigned",
  approve: "workflow.instance.approved",
  reject: "workflow.instance.rejected",
  withdraw: "workflow.instance.withdrawn"
};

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

async function loadState(
  db: RequestWorkflowQueryable,
  tenantId: string,
  requestId: string
): Promise<RequestWorkflowState | null> {
  const { rows } = await db.query(LOAD_SQL, [requestId, tenantId]);
  const row = rows[0] as RequestRow | undefined;
  return row === undefined ? null : toState(row);
}

function unknownActor(): UnknownActorError {
  const error: WorkflowServiceError = {
    code: "unknown_actor",
    message: "The authenticated subject has no staff record in this tenant."
  };
  return new UnknownActorError(error);
}

/**
 * The transaction body. It deliberately does not BEGIN, COMMIT or ROLLBACK:
 * the caller owns the boundary, because an idempotency-aware command must write
 * the state change, evidence and idempotency record together.
 */
async function commitInTransaction(
  client: PoolClient,
  next: RequestWorkflowState,
  expectedVersion: number,
  context: WorkflowCommitContext
): Promise<CommitResult> {
  // Fail loudly rather than silently dropping a decision-maker's identity:
  // an unprovisioned subject would otherwise write `decided_by = NULL` and
  // lose the audit trail of who decided. The audit actor is checked too,
  // so an assignment cannot be recorded under a subject with no staff row.
  const subjects = new Set<string>([context.actorSubject]);
  if (next.decidedBy !== null) subjects.add(next.decidedBy);
  for (const subject of subjects) {
    const { rows } = await client.query(STAFF_SQL, [next.tenantId, subject]);
    if (rows.length === 0) throw unknownActor();
  }

  const locked = await client.query<LockedRequestRow>(LOCK_SQL, [
    next.requestId,
    next.tenantId
  ]);
  const before = locked.rows[0];
  if (before === undefined || before.version !== expectedVersion) {
    return { ok: false, reason: "version_conflict" };
  }

  const { rows } = await client.query(COMMIT_SQL, [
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

  if (rows.length === 0) {
    return { ok: false, reason: "version_conflict" };
  }

  const committed: RequestWorkflowState = { ...next, version: expectedVersion + 1 };
  const correlationId =
    context.correlationId !== undefined &&
    context.correlationId !== null &&
    context.correlationId.trim() !== ""
      ? context.correlationId
      : next.requestId;

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId: next.tenantId,
    eventType: "BUSINESS_CONTROL",
    action: AUDIT_ACTION[context.action],
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: context.actorSubject },
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: next.requestId,
    sourceModule: "tovaryn-api",
    occurredAt: next.updatedAt,
    correlationId,
    requestId: next.requestId,
    reason: context.action === "assign" ? null : next.decisionNote,
    beforeState: {
      status: before.status,
      version: before.version,
      assignee_subject: before.assignee_subject,
      outcome_status: before.outcome_status
    },
    afterState: {
      status: committed.status,
      version: committed.version,
      assignee_subject: committed.assigneeSubject,
      outcome_status: committed.outcomeStatus
    },
    metadata: { action: context.action }
  });

  await enqueueEvent(client, {
    tenantId: next.tenantId,
    aggregateType: "OPERATIONAL_REQUEST",
    aggregateId: next.requestId,
    eventType: EVENT_TYPE[context.action],
    eventVersion: "1.0",
    producer: "tovaryn-api",
    occurredAt: next.updatedAt,
    correlationId,
    causationId: null,
    payload: {
      request_id: next.requestId,
      status: committed.status,
      version: committed.version,
      outcome_status: committed.outcomeStatus
    }
  });

  return { ok: true, state: committed };
}

export function createRequestWorkflowRepository(pool: Pool): RequestWorkflowRepository {
  return {
    async load(tenantId, requestId) {
      return loadState(pool, tenantId, requestId);
    },

    async commit(next, expectedVersion, context) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const committed = await commitInTransaction(client, next, expectedVersion, context);
        if (!committed.ok) {
          await client.query("ROLLBACK");
          return committed;
        }
        await client.query("COMMIT");
        return committed;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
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
 * A domain refusal carried as an exception so an idempotency-owned transaction
 * rolls back before the caller maps it to an HTTP error. Returning a result
 * instead would let `withIdempotency` commit a record for an effect that never
 * happened, which would turn a retry into a false replay.
 */
export class RequestWorkflowRuleError extends Error {
  constructor(readonly detail: WorkflowServiceError) {
    super(detail.message);
    this.name = "RequestWorkflowRuleError";
  }
}

/**
 * Load → apply the rules → commit inside a caller-owned transaction.
 *
 * This is the idempotency-aware variant of `applyDurably`: the client also owns
 * the idempotency record, so a state change and its key can never commit
 * separately. On any refusal the caller must roll back; `RequestWorkflowRuleError`
 * exists to make that the obvious path.
 */
export async function applyRequestWorkflowCommandInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  requestId: string,
  command: RequestWorkflowCommand
): Promise<ServiceResult> {
  const state = await loadState(client, tenantId, requestId);
  if (state === null) {
    return { ok: false, error: { code: "not_found", message: "The requested request was not found." } };
  }

  const decided = handleWorkflowCommand(principal, state, command);
  if (!decided.ok) return { ok: false, error: decided.error };

  let committed: CommitResult;
  try {
    committed = await commitInTransaction(client, decided.state, state.version, {
      action: command.type,
      actorSubject: command.actor,
      correlationId: command.correlationId ?? null
    });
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
    committed = await repository.commit(decided.state, state.version, {
      action: command.type,
      actorSubject: command.actor,
      correlationId: command.correlationId ?? null
    });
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
