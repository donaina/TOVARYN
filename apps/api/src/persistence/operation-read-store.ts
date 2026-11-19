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
}

const GET_SQL = `
SELECT o.id,
       o.tenant_id,
       o.request_id,
       o.operation_type,
       o.status,
       o.external_reference,
       o.attempt_count,
       o.created_at,
       o.updated_at
  FROM operation o
 WHERE o.id = $1
   AND o.tenant_id = $2`;

export function createOperationReadStore(pool: Pool): OperationReadStore {
  return {
    async get(tenantId: string, operationId: string): Promise<OperationDetail | null> {
      const { rows } = await pool.query<OperationRow>(GET_SQL, [operationId, tenantId]);
      const row = rows[0];
      if (!row) return null;

      return {
        id: row.id,
        tenantId: row.tenant_id,
        requestId: row.request_id,
        operationType: row.operation_type,
        status: row.status as OperationStatus,
        externalReference: row.external_reference,
        attemptCount: row.attempt_count,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString()
      };
    }
  };
}
