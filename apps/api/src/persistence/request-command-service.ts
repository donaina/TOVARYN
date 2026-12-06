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
import type { Pool } from "pg";

import type { Principal } from "../auth/model.js";
import type {
  RequestCommandIdempotency,
  RequestWorkflowState,
  WorkflowServiceError
} from "../domain/request-workflow.js";
import { appendAuditEvent } from "./audit-store.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";
import { enqueueEvent } from "./outbox-store.js";
import {
  applyRequestWorkflowCommandInClient,
  createRequestWorkflowRepository,
  RequestWorkflowRuleError,
  UnknownActorError
} from "./request-workflow-store.js";

export interface CreateRequestInput {
  customerId: string;
  newPhone: string | null;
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
  expectedVersion: number;
  reason?: string;
  correlationId?: string | null;
}

export interface AssignInput {
  expectedVersion: number;
  assigneeSubject: string;
  correlationId?: string | null;
}

export interface RejectInput {
  expectedVersion: number;
  decisionNote: string;
  correlationId?: string | null;
}

export interface ApproveInput {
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
  | { ok: true; state: RequestWorkflowState; replayed: boolean }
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
            const staffId = staffRes.rows[0].id;
            const requestId = randomUUID();
            const branchReference = principal.branchIds?.[0] ?? null;
            const occurredAt = new Date(idempotency.at).toISOString();

            await client.query(
              `INSERT INTO operational_request (
                 id, tenant_id, request_type, customer_reference, status, outcome_status,
                 priority, created_by, created_at, updated_at, evidence_reference, version,
                 branch_reference
               ) VALUES (
                 $1, $2, $3, $4, 'PENDING_APPROVAL', 'NOT_ATTEMPTED',
                 'NORMAL', $5, $6, $6, $7, 0, $8
               )`,
              [
                requestId,
                tenantId,
                input.requestType,
                input.customerId,
                staffId,
                occurredAt,
                input.evidenceReference,
                branchReference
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
                request_type: "PHONE_CHANGE"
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

    async withdraw(principal, tenantId, requestId, input, idempotency) {
      try {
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
