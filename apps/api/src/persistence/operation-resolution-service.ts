// Operator resolution service (ticket B17).
//
// The persistence boundary for operator enquiry and resolution of operations
// stuck in UNKNOWN status. Like the request command service, it owns the
// transaction that couples the state change, its evidence (audit + outbox) and
// the idempotency record — none of them commit without the others.
//
// A timeout after a CBA write is UNKNOWN until resolved by operator enquiry or
// operator evidence (AGENTS.md). This service is that resolution point: it never
// replays the write, never retries it blindly, and only records what an operator
// determined from independent evidence.

import type { Pool } from "pg";

import type { Principal } from "../auth/model.js";
import type { OperationResolution, OperationResolutionState, ResolutionCommand } from "../domain/operation-resolution.js";
import { applyResolutionCommand, type ResolutionError } from "../domain/operation-resolution.js";
import { appendAuditEvent } from "./audit-store.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";
import { enqueueEvent } from "./outbox-store.js";

export interface EnquireInput {
  evidenceReference: string;
  note?: string;
  correlationId?: string | null;
}

export interface ResolveInput {
  resolution: OperationResolution;
  evidenceReference: string;
  note: string;
  correlationId?: string | null;
}

export type ResolutionServiceError =
  | { kind: "workflow"; error: ResolutionError }
  | {
      kind: "idempotency";
      outcome: "conflict" | "expired" | "in_progress" | "unknown_outcome";
    };

export type ResolutionServiceResult =
  | { ok: true; state: OperationResolutionState; replayed: boolean }
  | { ok: false; error: ResolutionServiceError };

export interface OperationResolutionService {
  enquire(
    _principal: Principal,
    _tenantId: string,
    _operationId: string,
    _input: EnquireInput,
    _idempotency: { key: string; operation: string; fingerprint: string; at: string }
  ): Promise<ResolutionServiceResult>;
  resolve(
    _principal: Principal,
    _tenantId: string,
    _operationId: string,
    _input: ResolveInput,
    _idempotency: { key: string; operation: string; fingerprint: string; at: string }
  ): Promise<ResolutionServiceResult>;
}

const OPERATION_LOAD_SQL = `
SELECT o.id,
       o.tenant_id,
       o.request_id,
       o.operation_type,
       o.status,
       o.external_reference,
       o.attempt_count,
       o.resolved_at,
       o.resolved_by,
       o.resolution_note,
       o.resolution_evidence_reference,
       o.created_at,
       o.updated_at,
       maker.external_subject    AS maker_subject,
       decider.external_subject  AS initiated_by_subject,
       resolver.external_subject AS resolved_by_subject
  FROM operation o
  JOIN operational_request r ON r.id = o.request_id
  JOIN staff_user maker      ON maker.id = r.created_by
  LEFT JOIN staff_user decider  ON decider.id = r.decided_by
  LEFT JOIN staff_user resolver ON resolver.id = o.resolved_by
 WHERE o.id = $1
   AND o.tenant_id = $2`;

const OPERATION_COMMIT_SQL = `
UPDATE operation o
   SET status                      = $3,
       external_reference          = $4,
       attempt_count               = $5,
       resolved_at                 = $6,
       resolved_by                 = (SELECT id FROM staff_user
                                      WHERE tenant_id = o.tenant_id
                                        AND external_subject = $7),
       resolution_note             = $8,
       resolution_evidence_reference = $9,
       updated_at                  = $10
 WHERE o.id = $1
   AND o.tenant_id = $2
   AND o.status = 'UNKNOWN'
   AND o.resolved_at IS NULL
RETURNING o.status`;

const REQUEST_OUTCOME_COMMIT_SQL = `
UPDATE operational_request r
   SET outcome_status = $3,
       updated_at     = $4
 WHERE r.id = $1
   AND r.tenant_id = $2`;

const AUDIT_ACTION: Record<"enquire" | "resolve", string> = {
  enquire: "operation.enquired",
  resolve: "operation.resolved"
};

// Outbox §4 naming is <domain>.<entity>.<past-tense-action>; a two-part name
// is refused by enqueueEvent. Audit actions above keep their two-part names.
const EVENT_TYPE: Record<"enquire" | "resolve", string> = {
  enquire: "operation.resolution.enquired",
  resolve: "operation.resolution.resolved"
};

function claimFor(
  principal: Principal,
  tenantId: string,
  idempotency: { key: string; operation: string; fingerprint: string; at: string }
): IdempotencyClaim {
  return {
    tenantId,
    scope: principal.clientId ?? principal.subject,
    operation: idempotency.operation,
    key: idempotency.key,
    fingerprint: idempotency.fingerprint,
    expiresAt: null,
    at: idempotency.at
  };
}

export function createOperationResolutionService(pool: Pool): OperationResolutionService {
  return {
    async enquire(principal, tenantId, operationId, input, idempotency) {
      try {
        let applied: OperationResolutionState | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const state = await loadOperationState(client, tenantId, operationId);
            if (state === null) {
              throw new OperationNotFoundError();
            }

            const command: ResolutionCommand = {
              type: "enquire",
              actor: principal.subject,
              evidenceReference: input.evidenceReference,
              ...(input.note === undefined ? {} : { note: input.note }),
              at: idempotency.at
            };

            const decided = applyResolutionCommand(principal, state, command);
            if (!decided.ok) throw new ResolutionRuleError(decided.error);

            applied = decided.state;

            const now = new Date(idempotency.at).toISOString();
            const correlationId =
              input.correlationId !== undefined && input.correlationId !== null && input.correlationId.trim() !== ""
                ? input.correlationId
                : operationId;

            // Enquiry does not change the operation row (status stays UNKNOWN),
            // but the evidence (audit + outbox) is still recorded.
            await appendAuditEvent(client, {
              scope: "TENANT",
              tenantId,
              eventType: "BUSINESS_CONTROL",
              action: AUDIT_ACTION.enquire,
              outcome: "SUCCEEDED",
              actor: { type: "USER", id: principal.subject },
              resourceType: "OPERATION",
              resourceId: operationId,
              sourceModule: "tovaryn-api",
              occurredAt: now,
              correlationId,
              requestId: state.requestId,
              reason: input.note ?? null,
              beforeState: {
                status: state.status,
                resolved_at: null
              },
              afterState: {
                status: state.status,
                resolved_at: null
              },
              metadata: {
                action: "enquire",
                evidence_reference: input.evidenceReference
              }
            });

            await enqueueEvent(client, {
              tenantId,
              aggregateType: "OPERATION",
              aggregateId: operationId,
              eventType: EVENT_TYPE.enquire,
              eventVersion: "1.0",
              producer: "tovaryn-api",
              occurredAt: now,
              correlationId,
              causationId: null,
              payload: {
                operation_id: operationId,
                request_id: state.requestId,
                status: state.status,
                evidence_reference: input.evidenceReference,
                note: input.note ?? null
              }
            });

            return { responseReference: operationId, requestId: state.requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: applied, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const state = await loadOperationState(pool, tenantId, operationId);
          if (state === null) {
            return { ok: false, error: { kind: "workflow", error: { code: "not_found", message: "The replayed operation was not found." } } };
          }
          return { ok: true, state, replayed: true };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof OperationNotFoundError) {
          return { ok: false, error: { kind: "workflow", error: { code: "not_found", message: "The requested operation was not found." } } };
        }
        if (error instanceof ResolutionRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    },

    async resolve(principal, tenantId, operationId, input, idempotency) {
      try {
        let applied: OperationResolutionState | undefined;

        const outcome = await withIdempotency(
          pool,
          claimFor(principal, tenantId, idempotency),
          async (client) => {
            const state = await loadOperationState(client, tenantId, operationId);
            if (state === null) {
              throw new OperationNotFoundError();
            }

            const command: ResolutionCommand = {
              type: "resolve",
              actor: principal.subject,
              resolution: input.resolution,
              evidenceReference: input.evidenceReference,
              note: input.note,
              at: idempotency.at
            };

            const decided = applyResolutionCommand(principal, state, command);
            if (!decided.ok) throw new ResolutionRuleError(decided.error);

            applied = decided.state;

            const now = new Date(idempotency.at).toISOString();
            const correlationId =
              input.correlationId !== undefined && input.correlationId !== null && input.correlationId.trim() !== ""
                ? input.correlationId
                : operationId;

            // Compare-and-swap the operation row: only an unresolved UNKNOWN
            // operation can be resolved. Zero rows updated means another writer
            // already resolved it.
            const { rows } = await client.query(OPERATION_COMMIT_SQL, [
              operationId,
              tenantId,
              decided.state.status,
              decided.state.externalReference,
              decided.state.attemptCount,
              decided.state.resolvedAt === null ? null : new Date(decided.state.resolvedAt),
              decided.state.resolvedBy,
              decided.state.resolutionNote,
              decided.state.resolutionEvidenceReference,
              now
            ]);

            if (rows.length === 0) {
              throw new ResolutionRuleError({
                code: "invalid_transition",
                message: `Operation ${operationId} was changed by another writer; reload and retry.`
              });
            }

            // Sync the operational_request outcome_status to match the resolution.
            const outcomeStatus = decided.state.status === "SUCCEEDED" ? "SUCCEEDED" : "FAILED";
            await client.query(REQUEST_OUTCOME_COMMIT_SQL, [state.requestId, tenantId, outcomeStatus, now]);

            await appendAuditEvent(client, {
              scope: "TENANT",
              tenantId,
              eventType: "BUSINESS_CONTROL",
              action: AUDIT_ACTION.resolve,
              outcome: "SUCCEEDED",
              actor: { type: "USER", id: principal.subject },
              resourceType: "OPERATION",
              resourceId: operationId,
              sourceModule: "tovaryn-api",
              occurredAt: now,
              correlationId,
              requestId: state.requestId,
              reason: input.note,
              beforeState: {
                status: "UNKNOWN",
                resolved_at: null
              },
              afterState: {
                status: decided.state.status,
                resolved_at: decided.state.resolvedAt,
                resolved_by: decided.state.resolvedBy,
                resolution_note: decided.state.resolutionNote,
                resolution_evidence_reference: decided.state.resolutionEvidenceReference
              },
              metadata: {
                action: "resolve",
                resolution: decided.state.status,
                evidence_reference: decided.state.resolutionEvidenceReference
              }
            });

            await enqueueEvent(client, {
              tenantId,
              aggregateType: "OPERATION",
              aggregateId: operationId,
              eventType: EVENT_TYPE.resolve,
              eventVersion: "1.0",
              producer: "tovaryn-api",
              occurredAt: now,
              correlationId,
              causationId: null,
              payload: {
                operation_id: operationId,
                request_id: state.requestId,
                status: decided.state.status,
                resolved_at: decided.state.resolvedAt,
                resolved_by: decided.state.resolvedBy,
                resolution_note: decided.state.resolutionNote,
                resolution_evidence_reference: decided.state.resolutionEvidenceReference
              }
            });

            return { responseReference: operationId, requestId: state.requestId };
          }
        );

        if (outcome.outcome === "created") {
          if (applied === undefined) {
            return { ok: false, error: { kind: "idempotency", outcome: "unknown_outcome" } };
          }
          return { ok: true, state: applied, replayed: false };
        }

        if (outcome.outcome === "replayed") {
          const state = await loadOperationState(pool, tenantId, operationId);
          if (state === null) {
            return { ok: false, error: { kind: "workflow", error: { code: "not_found", message: "The replayed operation was not found." } } };
          }
          return { ok: true, state, replayed: true };
        }

        return { ok: false, error: { kind: "idempotency", outcome: outcome.outcome } };
      } catch (error) {
        if (error instanceof OperationNotFoundError) {
          return { ok: false, error: { kind: "workflow", error: { code: "not_found", message: "The requested operation was not found." } } };
        }
        if (error instanceof ResolutionRuleError) {
          return { ok: false, error: { kind: "workflow", error: error.detail } };
        }
        throw error;
      }
    }
  };
}

async function loadOperationState(
  db: { query: (_text: string, _values?: unknown[]) => Promise<{ rows: unknown[] }> },
  tenantId: string,
  operationId: string
): Promise<OperationResolutionState | null> {
  const { rows } = await db.query(OPERATION_LOAD_SQL, [operationId, tenantId]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (row === undefined) return null;

  return {
    operationId: String(row.id),
    tenantId: String(row.tenant_id),
    requestId: String(row.request_id),
    operationType: String(row.operation_type),
    status: String(row.status),
    externalReference: row.external_reference === null ? null : String(row.external_reference),
    attemptCount: Number(row.attempt_count),
    resolvedAt: row.resolved_at === null ? null : new Date(row.resolved_at as string).toISOString(),
    // The domain identifies people by identity subject; the row stores the
    // staff id. Map it back so a replay reports the same resolver as the
    // original response.
    resolvedBy: row.resolved_by_subject === null ? null : String(row.resolved_by_subject),
    resolutionNote: row.resolution_note === null ? null : String(row.resolution_note),
    resolutionEvidenceReference:
      row.resolution_evidence_reference === null ? null : String(row.resolution_evidence_reference),
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
    initiatedBySubject: row.initiated_by_subject === null ? null : String(row.initiated_by_subject),
    makerSubject: row.maker_subject === null ? null : String(row.maker_subject)
  };
}

/** The operation row does not exist (tenant-scoped). */
class OperationNotFoundError extends Error {
  constructor() {
    super("The requested operation was not found.");
    this.name = "OperationNotFoundError";
  }
}

/** A domain rule refused the command. Carries the structured ResolutionError. */
class ResolutionRuleError extends Error {
  constructor(readonly detail: ResolutionError) {
    super(detail.message);
    this.name = "ResolutionRuleError";
  }
}
