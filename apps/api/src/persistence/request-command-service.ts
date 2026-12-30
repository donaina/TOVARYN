// Idempotent request commands (ticket B04a.2).
//
// The withdrawal rule itself is pure and lives in request-workflow.ts. This
// service is the persistence boundary: it loads the request, applies the rule,
// compare-and-swaps the state, writes the audit/outbox evidence and settles the
// idempotency record through one transaction.
//
// The order matters. `withIdempotency` gives `work` a client inside its own
// transaction. Passing that same client into `applyRequestWorkflowCommandInClient`
// is what makes "state change + evidence + key" atomic. The pool-backed
// repository cannot be used here: its commit would take a different connection
// and leave a window where the effect exists without its idempotency record.
//
// A failed command throws RequestWorkflowRuleError inside `work`, so the claim is
// rolled back. A retry under the same key is then a fresh attempt, not a false
// replay of an effect that never happened (§15).

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import type {
  RequestCommandIdempotency,
  RequestWorkflowState,
  WorkflowServiceError
} from "../domain/request-workflow.js";
import {
  isExecutableRequestType,
  OPERATION_TYPE,
  phoneChangePayload,
  type ExecutableRequestType
} from "../domain/operation-execution.js";
import { appendAuditEvent } from "./audit-store.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";
import { enqueueEvent } from "./outbox-store.js";
import {
  applyRequestWorkflowCommandInClient,
  createRequestWorkflowRepository,
  RequestWorkflowRuleError,
  UnknownActorError
} from "./request-workflow-store.js";
import { UNKNOWN_ASSIGNEE_MESSAGE } from "../domain/staff.js";
import { isAllowedReason } from "./request-reason-store.js";
import { UNKNOWN_REASON_MESSAGE } from "../domain/request-reason.js";
import { findActiveStaff } from "./staff-store.js";

export interface CreateRequestInput {
  /** CBA client reference. Null when the request creates the client (onboarding). */
  customerId: string | null;
  /** Phone-change shorthand; ignored when `commandPayload` is given. */
  newPhone: string | null;
  /**
   * Validated CBA-bound command parameters (issue #126). Stored in
   * `operational_request.command_payload` and executed after approval. May hold
   * personal data, so it is never copied into audit, outbox or logs.
   */
  commandPayload?: Record<string, unknown> | null;
  reasonCode: string;
  evidenceReference: string;
  requestType: string;
  correlationId?: string | null;
}

export interface CreatedRequestReceipt {
  requestId: string;
  status: "PENDING_APPROVAL";
  createdAt: string;
  correlationId?: string | null;
}

export type CreateRequestResult =
  | { ok: true; state: CreatedRequestReceipt; replayed: boolean }
  | { ok: false; error: RequestCommandError };

export interface WithdrawInput {
  /** The type the calling route serves. Any other type is reported as not found. */
  requestType: ExecutableRequestType;
  expectedVersion: number;
  reason?: string;
  correlationId?: string | null;
}

export interface AssignInput {
  /** The type the calling route serves. Any other type is reported as not found. */
  requestType: ExecutableRequestType;
  expectedVersion: number;
  assigneeSubject: string;
  correlationId?: string | null;
}

export interface RejectInput {
  /** The type the calling route serves. Any other type is reported as not found. */
  requestType: ExecutableRequestType;
  expectedVersion: number;
  decisionNote: string;
  correlationId?: string | null;
}

export interface ApproveInput {
  /** The type the calling route serves. Any other type is reported as not found. */
  requestType: ExecutableRequestType;
  expectedVersion: number;
  decisionNote: string;
  correlationId?: string | null;
}

/**
 * Idempotency outcomes are kept separate from workflow errors so the HTTP layer
 * can map them to the documented idempotency codes without teaching the pure
 * workflow module about storage.
 */
export type RequestCommandError =
  | { kind: "workflow"; error: WorkflowServiceError }
  | {
      kind: "idempotency";
      outcome: "conflict" | "expired" | "in_progress" | "unknown_outcome";
    };

export type RequestCommandResult =
  | {
      ok: true;
      state: RequestWorkflowState;
      replayed: boolean;
      /** Set by approve: the operation created to execute the approved request. */
      operationId?: string;
    }
  | { ok: false; error: RequestCommandError };

export interface RequestCommandService {
  create(
    _principal: Principal,
    _tenantId: string,
    _input: CreateRequestInput,
    _idempotency: RequestCommandIdempotency
  ): Promise<CreateRequestResult>;
  assign(
    _principal: Principal,
    _tenantId: string,
    _requestId: string,
    _input: AssignInput,
    _idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
  reject(
    _principal: Principal,
    _tenantId: string,
    _requestId: string,
    _input: RejectInput,
    _idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
  approve(
    _principal: Principal,
    _tenantId: string,
    _requestId: string,
    _input: ApproveInput,
    _idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
  withdraw(
    _principal: Principal,
    _tenantId: string,
    _requestId: string,
    _input: WithdrawInput,
    _idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
}

const STAFF_SQL = `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`;

/**
 * Each command route serves one request type. Without this check, the
 * phone-change route could approve a savings application. The type never changes
 * after creation, so it is read before the idempotency claim; a replayed key
 * therefore cannot skip it either.
 */
async function wrongRequestType(
  pool: Pool,
  tenantId: string,
  requestId: string,
  expected: ExecutableRequestType
): Promise<RequestCommandResult | null> {
  const { rows } = await pool.query<{ request_type: string }>(
    `SELECT request_type FROM operational_request WHERE id = $1 AND tenant_id = $2`,
    [requestId, tenantId]
  );
  if (rows[0]?.request_type === expected) return null;
  return {
    ok: false,
    error: {
      kind: "workflow",
      error: { code: "not_found", message: "The requested request was not found." }
    }
  };
}

function claimFor(
  principal: Principal,
  tenantId: string,
  idempotency: RequestCommandIdempotency
): IdempotencyClaim {
  return {
    tenantId,
    // §7 scope: the client, not the user. A token without `azp` falls back to
    // the subject, which is a safe narrower partition.
    scope: principal.clientId ?? principal.subject,
    operation: idempotency.operation,
    key: idempotency.key,
    fingerprint: idempotency.fingerprint,
    // §20: no institutional window is agreed yet (D11/D15), so retain rather
    // than invent an expiry.
    expiresAt: null,
    at: idempotency.at
  };
}

/**
 * Create the operation that will execute an approved request (issue #126).
 *
 * Runs inside the approval transaction. A request type with no CBA execution
 * (none today, but the vocabulary is open) creates nothing. The partial
 * unique index on live (PENDING/RUNNING) operations turns a racing second
 * insert into a rollback rather than a second write. The audit and outbox evidence carry identifiers only,
 * never the stored command payload.
 */
async function createOperationForApproval(
  client: PoolClient,
  actorSubject: string,
  tenantId: string,
  requestId: string,
  occurredAt: string,
  correlationId: string | null
): Promise<string | undefined> {
  const { rows } = await client.query<{ request_type: string }>(
    `SELECT request_type FROM operational_request WHERE id = $1 AND tenant_id = $2`,
    [requestId, tenantId]
  );
  const requestType = rows[0]?.request_type;
  if (requestType === undefined || !isExecutableRequestType(requestType)) return undefined;

  const operationId = randomUUID();
  const operationType = OPERATION_TYPE[requestType];

  await client.query(
    `INSERT INTO operation (id, tenant_id, request_id, operation_type, status, attempt_count,
                            created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'PENDING', 0, $5, $5)`,
    [operationId, tenantId, requestId, operationType, occurredAt]
  );
  await client.query(
    `UPDATE operational_request SET outcome_status = 'PENDING'
      WHERE id = $1 AND tenant_id = $2 AND outcome_status = 'NOT_ATTEMPTED'`,
    [requestId, tenantId]
  );

  const correlation = correlationId !== null && correlationId.trim() !== "" ? correlationId : requestId;

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action: "operation.execution.created",
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: actorSubject },
    resourceType: "OPERATION",
    resourceId: operationId,
    sourceModule: "tovaryn-api",
    occurredAt,
    correlationId: correlation,
    requestId,
    reason: null,
    beforeState: null,
    afterState: { status: "PENDING", operation_type: operationType, attempt_count: 0 },
    metadata: { request_id: requestId, request_type: requestType }
  });

  await enqueueEvent(client, {
    tenantId,
    aggregateType: "OPERATION",
    aggregateId: operationId,
    eventType: "operation.execution.created",
    eventVersion: "1.0",
    producer: "tovaryn-api",
    occurredAt,
    correlationId: correlation,
    causationId: null,
    payload: {
      operation_id: operationId,
      request_id: requestId,
      operation_type: operationType,
      status: "PENDING"
    }
  });

  return operationId;
}

export function createRequestCommandService(pool: Pool): RequestCommandService {
  const repository = createRequestWorkflowRepository(pool);

  return {
    async create(principal, tenantId, input, idempotency) {
      try {
        let created: CreatedRequestReceipt | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const staffRes = await client.query<{ id: string }>(STAFF_SQL, [tenantId, principal.subject]);
            if (staffRes.rows.length === 0) {
              throw new UnknownActorError({
                code: "unknown_actor",
                message: "The authenticated subject has no staff record in this tenant."
              });
            }
            if (!(await isAllowedReason(client, tenantId, input.requestType, input.reasonCode))) {
              throw new RequestWorkflowRuleError({ code: "unknown_reason", message: UNKNOWN_REASON_MESSAGE });
            }
            const staffId = staffRes.rows[0].id;
            const requestId = randomUUID();
            const branchReference = principal.branchIds?.[0] ?? null;
            const occurredAt = new Date(idempotency.at).toISOString();
            const commandPayload =
              input.commandPayload ??
              (input.requestType === "PHONE_CHANGE" && input.newPhone !== null
                ? phoneChangePayload(input.newPhone)
                : null);

            await client.query(
              `INSERT INTO operational_request (
                 id, tenant_id, request_type, customer_reference, status, outcome_status,
                 priority, created_by, created_at, updated_at, evidence_reference, version,
                 branch_reference, command_payload, reason_code
               ) VALUES (
                 $1, $2, $3, $4, 'PENDING_APPROVAL', 'NOT_ATTEMPTED',
                 'NORMAL', $5, $6, $6, $7, 0, $8, $9, $10
               )`,
              [
                requestId,
                tenantId,
                input.requestType,
                input.customerId,
                staffId,
                occurredAt,
                input.evidenceReference,
                branchReference,
                commandPayload === null ? null : JSON.stringify(commandPayload),
                input.reasonCode
              ]
            );

            const correlationId =
              input.correlationId !== undefined &&
              input.correlationId !== null &&
              input.correlationId.trim() !== ""
                ? input.correlationId
                : requestId;

            await appendAuditEvent(client, {
              scope: "TENANT",
              tenantId,
              eventType: "BUSINESS_CONTROL",
              action: "request.created",
              outcome: "SUCCEEDED",
              actor: { type: "USER", id: principal.subject },
              resourceType: "OPERATIONAL_REQUEST",
              resourceId: requestId,
              sourceModule: "tovaryn-api",
              occurredAt,
              correlationId,
              requestId,
              reason: input.reasonCode,
              beforeState: null,
              afterState: {
                status: "PENDING_APPROVAL",
                version: 0,
                customer_reference: input.customerId,
                request_type: input.requestType
              },
              metadata: {
                action: "create",
                evidence_reference: input.evidenceReference,
                reason_code: input.reasonCode
              }
            });

            await enqueueEvent(client, {
              tenantId,
              aggregateType: "OPERATIONAL_REQUEST",
              aggregateId: requestId,
              eventType: "workflow.instance.created",
              eventVersion: "1.0",
              producer: "tovaryn-api",
              occurredAt,
              correlationId,
              causationId: null,
              payload: {
                request_id: requestId,
                request_type: input.requestType,
                customer_reference: input.customerId,
                status: "PENDING_APPROVAL",
                version: 0,
                outcome_status: "NOT_ATTEMPTED",
                evidence_reference: input.evidenceReference,
                reason_code: input.reasonCode
              }
            });

            created = {
              requestId,
              status: "PENDING_APPROVAL",
              createdAt: occurredAt,
              ...(input.correlationId ? { correlationId: input.correlationId } : {})
            };

            return { requestId, responseReference: requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (created === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: created, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const reference = outcome.responseReference;
          if (!reference) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          const { rows } = await pool.query<{ id: string; status: string; created_at: Date }>(
            `SELECT id, status, created_at FROM operational_request WHERE id = $1 AND tenant_id = $2`,
            [reference, tenantId]
          );
          if (rows.length === 0) {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: { code: "not_found", message: "The replayed request was not found." }
              }
            };
          }
          const row = rows[0];
          return {
            ok: true,
            state: {
              requestId: row.id,
              status: "PENDING_APPROVAL",
              createdAt: row.created_at.toISOString(),
              ...(input.correlationId ? { correlationId: input.correlationId } : {})
            },
            replayed: true
          };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof UnknownActorError) {
          return { ok: false, error: { kind: "workflow", error: error.workflowError } };
        }
        if (error instanceof RequestWorkflowRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    },
    async assign(principal, tenantId, requestId, input, idempotency) {
      try {
        const refused = await wrongRequestType(pool, tenantId, requestId, input.requestType);
        if (refused !== null) return refused;

        let applied: RequestWorkflowState | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const result = await applyRequestWorkflowCommandInClient(
              client,
              principal,
              tenantId,
              requestId,
              {
                type: "assign",
                actor: principal.subject,
                expectedVersion: input.expectedVersion,
                assigneeSubject: input.assigneeSubject,
                at: idempotency.at,
                correlationId: input.correlationId ?? null
              }
            );

            if (!result.ok) throw new RequestWorkflowRuleError(result.error);
            // After the rules, so a refused caller learns nothing about staff.
            // Throwing rolls the assignment back.
            if ((await findActiveStaff(client, tenantId, input.assigneeSubject)) === null) {
              throw new RequestWorkflowRuleError({ code: "unknown_assignee", message: UNKNOWN_ASSIGNEE_MESSAGE });
            }

            applied = result.state;
            return { requestId, responseReference: requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: applied, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const reference = outcome.responseReference ?? requestId;
          const state = await repository.load(tenantId, reference);
          if (state === null) {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: { code: "not_found", message: "The replayed request was not found." }
              }
            };
          }
          return { ok: true, state, replayed: true };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof RequestWorkflowRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    },

    async reject(principal, tenantId, requestId, input, idempotency) {
      try {
        const refused = await wrongRequestType(pool, tenantId, requestId, input.requestType);
        if (refused !== null) return refused;

        let applied: RequestWorkflowState | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const result = await applyRequestWorkflowCommandInClient(
              client,
              principal,
              tenantId,
              requestId,
              {
                type: "reject",
                actor: principal.subject,
                expectedVersion: input.expectedVersion,
                decisionNote: input.decisionNote,
                at: idempotency.at,
                correlationId: input.correlationId ?? null
              }
            );

            if (!result.ok) throw new RequestWorkflowRuleError(result.error);

            applied = result.state;
            return { requestId, responseReference: requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: applied, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const reference = outcome.responseReference ?? requestId;
          const state = await repository.load(tenantId, reference);
          if (state === null) {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: { code: "not_found", message: "The replayed request was not found." }
              }
            };
          }
          return { ok: true, state, replayed: true };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof RequestWorkflowRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    },

    async approve(principal, tenantId, requestId, input, idempotency) {
      try {
        const refused = await wrongRequestType(pool, tenantId, requestId, input.requestType);
        if (refused !== null) return refused;

        let applied: RequestWorkflowState | undefined;
        let operationId: string | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const result = await applyRequestWorkflowCommandInClient(
              client,
              principal,
              tenantId,
              requestId,
              {
                type: "approve",
                actor: principal.subject,
                expectedVersion: input.expectedVersion,
                decisionNote: input.decisionNote,
                at: idempotency.at,
                correlationId: input.correlationId ?? null
              }
            );

            if (!result.ok) throw new RequestWorkflowRuleError(result.error);

            applied = result.state;
            // Same transaction as the approval: an approved executable request
            // always has exactly one PENDING operation, or neither exists.
            operationId = await createOperationForApproval(
              client,
              principal.subject,
              tenantId,
              requestId,
              new Date(idempotency.at).toISOString(),
              input.correlationId ?? null
            );
            return { requestId, responseReference: requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return {
            ok: true,
            state: applied,
            replayed: false,
            ...(operationId === undefined ? {} : { operationId })
          };
        }

        if (outcome.outcome === "replayed") {
          const reference = outcome.responseReference ?? requestId;
          const state = await repository.load(tenantId, reference);
          if (state === null) {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: { code: "not_found", message: "The replayed request was not found." }
              }
            };
          }
          const existing = await pool.query<{ id: string }>(
            `SELECT id FROM operation WHERE tenant_id = $1 AND request_id = $2`,
            [tenantId, reference]
          );
          const replayedOperationId = existing.rows[0]?.id;
          return {
            ok: true,
            state,
            replayed: true,
            ...(replayedOperationId === undefined ? {} : { operationId: replayedOperationId })
          };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof RequestWorkflowRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    },

    async withdraw(principal, tenantId, requestId, input, idempotency) {
      try {
        const refused = await wrongRequestType(pool, tenantId, requestId, input.requestType);
        if (refused !== null) return refused;

        let applied: RequestWorkflowState | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const result = await applyRequestWorkflowCommandInClient(
              client,
              principal,
              tenantId,
              requestId,
              {
                type: "withdraw",
                actor: principal.subject,
                expectedVersion: input.expectedVersion,
                at: idempotency.at,
                ...(input.reason === undefined ? {} : { reason: input.reason }),
                correlationId: input.correlationId ?? null
              }
            );

            if (!result.ok) throw new RequestWorkflowRuleError(result.error);

            applied = result.state;
            // The produced record is the operational request itself.
            return { requestId, responseReference: requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: applied, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const reference = outcome.responseReference ?? requestId;
          const state = await repository.load(tenantId, reference);
          if (state === null) {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: { code: "not_found", message: "The replayed request was not found." }
              }
            };
          }
          if (state.status !== "CANCELLED") {
            return {
              ok: false,
              error: {
                kind: "workflow",
                error: {
                  code: "invalid_transition",
                  message: "The replayed withdrawal no longer matches the request state."
                }
              }
            };
          }
          return { ok: true, state, replayed: true };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof RequestWorkflowRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    }
  };
}
