// Operator alert batch for unresolved operations (ticket B17).
//
// Polls operation_unresolved_idx for UNKNOWN operations that have not been
// resolved, and records an alert outbox event for each one. The alert is
// durable evidence that an operator was notified; it does not change the
// operation's outcome and never replays the core-banking write. An operator
// must still enquire into and resolve the operation (SUCCEEDED or FAILED,
// with evidence and a decision note) — the worker only raises attention.
//
// Within one process run the caller-supplied `alreadyAlerted` set prevents
// re-alerting the same operation on every poll. Across a restart the set is
// empty, so unresolved operations that accumulated while the worker was down
// are re-alerted — that is the recovery-after-restart behaviour.

import type { Pool } from "pg";

import type { OperationResolutionState } from "../domain/operation-resolution.js";
import { needsOperatorAttention } from "../domain/operation-resolution.js";
import { enqueueEvent } from "./outbox-store.js";

export interface AlertBatchSummary {
  scanned: number;
  alerted: number;
  skippedAlreadyAlerted: number;
}

const UNRESOLVED_OPERATIONS_SQL = `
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
       maker.external_subject   AS maker_subject,
       decider.external_subject AS initiated_by_subject
  FROM operation o
  JOIN operational_request r ON r.id = o.request_id
  JOIN staff_user maker      ON maker.id = r.created_by
  LEFT JOIN staff_user decider ON decider.id = r.decided_by
 WHERE o.status = 'UNKNOWN'
   AND o.resolved_at IS NULL
   AND o.tenant_id = $1
 ORDER BY o.created_at ASC
 LIMIT $2`;

/** The durable alert event. An operator or notification consumer can subscribe. */
const ALERT_EVENT_TYPE = "operation.resolution.alerted";

export async function alertUnresolvedOperations(
  pool: Pool,
  tenantId: string,
  limit: number,
  alreadyAlerted: Set<string>
): Promise<AlertBatchSummary> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const { rows } = await client.query(UNRESOLVED_OPERATIONS_SQL, [tenantId, limit]);

      let scanned = 0;
      let alerted = 0;
      let skippedAlreadyAlerted = 0;
      const now = new Date().toISOString();

      for (const row of rows) {
        scanned += 1;

        const state = toOperationResolutionState(row);
        if (!needsOperatorAttention(state)) continue;
        if (alreadyAlerted.has(state.operationId)) {
          skippedAlreadyAlerted += 1;
          continue;
        }

        await enqueueEvent(client, {
          tenantId,
          aggregateType: "OPERATION",
          aggregateId: state.operationId,
          eventType: ALERT_EVENT_TYPE,
          eventVersion: "1.0",
          producer: "tovaryn-operation-resolution-worker",
          occurredAt: now,
          correlationId: state.operationId,
          causationId: null,
          payload: {
            operation_id: state.operationId,
            request_id: state.requestId,
            operation_type: state.operationType,
            status: state.status,
            created_at: state.createdAt,
            evidence_required: true,
            resolved: false
          }
        });

        alreadyAlerted.add(state.operationId);
        alerted += 1;
      }

      await client.query("COMMIT");
      return { scanned, alerted, skippedAlreadyAlerted };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

function toOperationResolutionState(row: Record<string, unknown>): OperationResolutionState {
  return {
    operationId: String(row.id),
    tenantId: String(row.tenant_id),
    requestId: String(row.request_id),
    operationType: String(row.operation_type),
    status: String(row.status),
    externalReference: row.external_reference === null ? null : String(row.external_reference),
    attemptCount: Number(row.attempt_count),
    resolvedAt: row.resolved_at === null ? null : new Date(row.resolved_at as string).toISOString(),
    resolvedBy: row.resolved_by === null ? null : String(row.resolved_by),
    resolutionNote: row.resolution_note === null ? null : String(row.resolution_note),
    resolutionEvidenceReference:
      row.resolution_evidence_reference === null ? null : String(row.resolution_evidence_reference),
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
    initiatedBySubject: row.initiated_by_subject === null ? null : String(row.initiated_by_subject),
    makerSubject: row.maker_subject === null ? null : String(row.maker_subject)
  };
}
