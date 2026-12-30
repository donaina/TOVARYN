import type { Pool, PoolClient } from "pg";

import type { RequestReasonStore } from "../domain/request-reason.js";

export function createRequestReasonStore(pool: Pool): RequestReasonStore {
  return {
    async list(tenantId, requestType) {
      const { rows } = await pool.query<{ code: string; label: string; active: boolean }>(
        `SELECT code, label, status = 'ACTIVE' AS active
           FROM request_reason
          WHERE tenant_id = $1 AND request_type = $2
          ORDER BY position, label, code`,
        [tenantId, requestType]
      );
      return rows;
    }
  };
}

/** True when the institution keeps no list for this type, or the code is on it. */
export async function isAllowedReason(
  db: PoolClient,
  tenantId: string,
  requestType: string,
  code: string
): Promise<boolean> {
  const { rows } = await db.query<{ allowed: boolean }>(
    `SELECT count(*) = 0 OR bool_or(code = $3) AS allowed
       FROM request_reason
      WHERE tenant_id = $1 AND request_type = $2 AND status = 'ACTIVE'`,
    [tenantId, requestType, code]
  );
  return rows[0]?.allowed === true;
}
