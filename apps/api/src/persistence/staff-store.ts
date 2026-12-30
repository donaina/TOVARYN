import type { Pool, PoolClient } from "pg";

import type { StaffMember, StaffStore } from "../domain/staff.js";

interface StaffRow {
  external_subject: string;
  display_name: string;
}

const toMember = (row: StaffRow): StaffMember => ({ subject: row.external_subject, displayName: row.display_name });

/** Also used inside the assign transactions, so the check and the write agree. */
export async function findActiveStaff(
  db: Pool | PoolClient,
  tenantId: string,
  subject: string
): Promise<StaffMember | null> {
  const { rows } = await db.query<StaffRow>(
    `SELECT external_subject, display_name FROM staff_user
      WHERE tenant_id = $1 AND external_subject = $2 AND status = 'ACTIVE'`,
    [tenantId, subject]
  );
  return rows[0] === undefined ? null : toMember(rows[0]);
}

export function createStaffStore(pool: Pool): StaffStore {
  return {
    get: (tenantId, subject) => findActiveStaff(pool, tenantId, subject),
    async list(tenantId) {
      const { rows } = await pool.query<StaffRow>(
        `SELECT external_subject, display_name FROM staff_user
          WHERE tenant_id = $1 AND status = 'ACTIVE'
          ORDER BY display_name, external_subject`,
        [tenantId]
      );
      return rows.map(toMember);
    }
  };
}
