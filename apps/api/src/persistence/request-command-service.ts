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

import type { Pool } from "pg";

import type { Principal } from "../auth/model.js";
import type {
  RequestCommandIdempotency,
  RequestWorkflowState,
  WorkflowServiceError
} from "../domain/request-workflow.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";
import {
  applyRequestWorkflowCommandInClient,
  createRequestWorkflowRepository,
  RequestWorkflowRuleError
} from "./request-workflow-store.js";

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
  assign(
    principal: Principal,
    tenantId: string,
    requestId: string,
    input: AssignInput,
    idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
  reject(
    principal: Principal,
    tenantId: string,
    requestId: string,
    input: RejectInput,
    idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
  withdraw(
    principal: Principal,
    tenantId: string,
    requestId: string,
    input: WithdrawInput,
    idempotency: RequestCommandIdempotency
  ): Promise<RequestCommandResult>;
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

export function createRequestCommandService(pool: Pool): RequestCommandService {
  const repository = createRequestWorkflowRepository(pool);

  return {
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
