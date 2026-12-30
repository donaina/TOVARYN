// PostgreSQL read store for the operation status route (GET /api/v1/operations/{operationId}).

import type { Pool } from "pg";
import type { OperationDetail, OperationReadStore, OperationStatus } from "../domain/operation-read.js";

interface OperationRow {
  id: string;
  tenant_id: string;
  request_id: string;
  operation_type: string;
  status: string;
  external_reference: string | null;
  attempt_count: number;
  created_at: Date;
  updated_at: Date;
  maker_subject: string;
  initiated_by_subject: string | null;
  resolved_at: Date | null;
  resolved_by_subject: string | null;
  resolution_note: string | null;
  resolution_evidence_reference: string | null;
}

interface EnquiryRow {
  occurred_at: Date;
  actor_id: string;
  reason: string | null;
  evidence_reference: string | null;
}

// An enquiry changes nothing on the operation, so its audit event is its record.
const ENQUIRIES_SQL = `
SELECT occurred_at, actor_id, reason, metadata ->> 'evidence_reference' AS evidence_reference
  FROM audit_event
 WHERE tenant_id = $2
   AND resource_type = 'OPERATION'
   AND resource_id = $1
   AND action = 'operation.enquired'
 ORDER BY occurred_at DESC, id DESC
 LIMIT 50`;

const GET_SQL = `
SELECT o.id,
       o.tenant_id,
       o.request_id,
       o.operation_type,
       o.status,
       o.external_reference,
       o.attempt_count,
       o.created_at,
       o.updated_at,
       maker.external_subject    AS maker_subject,
       decider.external_subject  AS initiated_by_subject,
       o.resolved_at,
       resolver.external_subject AS resolved_by_subject,
       o.resolution_note,
       o.resolution_evidence_reference
  FROM operation o
  JOIN operational_request r ON r.id = o.request_id
  JOIN staff_user maker      ON maker.id = r.created_by
  LEFT JOIN staff_user decider  ON decider.id = r.decided_by
  LEFT JOIN staff_user resolver ON resolver.id = o.resolved_by
 WHERE o.id = $1
   AND o.tenant_id = $2`;

export function createOperationReadStore(pool: Pool): OperationReadStore {
  return {
    async get(tenantId: string, operationId: string): Promise<OperationDetail | null> {
      const { rows } = await pool.query<OperationRow>(GET_SQL, [operationId, tenantId]);
      const row = rows[0];
      if (!row) return null;
      const enquiries = await pool.query<EnquiryRow>(ENQUIRIES_SQL, [operationId, tenantId]);

      return {
        id: row.id,
        tenantId: row.tenant_id,
        requestId: row.request_id,
        operationType: row.operation_type,
        status: row.status as OperationStatus,
        externalReference: row.external_reference,
        attemptCount: row.attempt_count,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        makerSubject: row.maker_subject,
        initiatedBySubject: row.initiated_by_subject,
        resolution: row.resolved_at === null ? null : {
          at: row.resolved_at.toISOString(),
          by: row.resolved_by_subject,
          note: row.resolution_note,
          evidenceReference: row.resolution_evidence_reference
        },
        enquiries: enquiries.rows.reverse().map((e) => ({
          at: e.occurred_at.toISOString(),
          by: e.actor_id,
          note: e.reason,
          evidenceReference: e.evidence_reference
        }))
      };
    }
  };
}
