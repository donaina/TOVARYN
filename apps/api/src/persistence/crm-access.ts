// Who can see what is recorded about a customer (W5, CRM steps 1 and 2).
// Rules: docs/11-Build-Packs/crm/r1/permissions.md
//
// The ONLY place that reads crm_note, crm_customer and crm_assignment. tests/contract/crm-access.test.mjs
// fails when other code reads them directly.

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type { CrmNote, CustomerRelationship, NoteLevel, PortfolioQuery } from "../domain/crm.js";
import { binder, type Bind } from "./case-access.js";
import type { CaseQueryable } from "./case-support.js";

/**
 * The institution's notes, for use after FROM. Each row has every column of crm_note, and
 *   mine      this person wrote it
 *   visible   this person may know it exists
 *   readable  this person may read its words
 */
export function notesFor(principal: Principal, tenantId: string, bind: Bind): string {
  const tenant = bind(tenantId);
  const me = `(SELECT u.id FROM staff_user u WHERE u.tenant_id = ${tenant}::uuid AND u.external_subject = ${bind(principal.subject)})`;
  const mine = `r.author_id IN ${me}`;
  // Whoever looks after the customer now. Someone who no longer does loses this at once.
  const manages = `EXISTS (SELECT 1 FROM crm_customer m WHERE m.tenant_id = r.tenant_id AND m.id = r.customer_id AND m.manager_id IN ${me})`;
  const allowed = tenantAllowed(principal, tenantId) && hasPermission(principal, "crm.view") && hasPermission(principal, "customer.read");
  const reached = [allowed ? "true" : "false"];
  if (!hasPermission(principal, "crm.all_branches")) {
    // The branch where it was written, or the one that looks after the customer now.
    // The check starts with the institution's first branch, active or retired.
    const own = `${bind([...principal.branchIds])}::text[]`;
    reached.push(`(NOT EXISTS (SELECT 1 FROM branch b WHERE b.tenant_id = ${tenant}::uuid)
                   OR coalesce(r.branch_code = ANY(${own}), false)
                   OR EXISTS (SELECT 1 FROM crm_customer c
                               WHERE c.tenant_id = r.tenant_id AND c.id = r.customer_id AND c.branch_code = ANY(${own})))`);
  }
  const restricted = hasPermission(principal, "crm.view_restricted");
  const visible = [...reached, ...(restricted ? [] : [`(r.level = 'STANDARD' OR ((${mine} OR ${manages}) AND r.withdrawn_at IS NULL))`])];
  const readable = [...visible, ...(restricted ? [] : ["r.withdrawn_at IS NULL"])];
  return `(SELECT r.*, (${mine}) AS mine, (${visible.join(" AND ")}) AS visible, (${readable.join(" AND ")}) AS readable
             FROM crm_note r WHERE r.tenant_id = ${tenant}::uuid)`;
}

interface NoteRow {
  id: string;
  customer_number: string;
  level: NoteLevel;
  category: string | null;
  branch_code: string | null;
  body: string | null;
  author: string;
  created_at: Date;
  withdrawn_by: string | null;
  withdrawn_at: Date | null;
  withdraw_reason: string | null;
}

/**
 * The notes this person may see. `opened` also gives the words of a restricted one, which
 * the caller must have put on record first. What may not be read never leaves the database.
 */
export async function readNotes(
  db: CaseQueryable, principal: Principal, tenantId: string, opened: boolean, more: (_bind: Bind) => string
): Promise<CrmNote[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const shown = opened ? "n.readable" : "(n.readable AND n.level = 'STANDARD')";
  const { rows } = await db.query(
    `SELECT n.id, c.customer_number, n.level, a.external_subject AS author, n.created_at, n.withdrawn_at, w.external_subject AS withdrawn_by,
            CASE WHEN ${shown} THEN n.category END AS category, CASE WHEN ${shown} THEN n.branch_code END AS branch_code,
            CASE WHEN ${shown} THEN n.body END AS body, CASE WHEN ${shown} THEN n.withdraw_reason END AS withdraw_reason
       FROM ${notesFor(principal, tenantId, bind)} n
       JOIN crm_customer c ON c.tenant_id = n.tenant_id AND c.id = n.customer_id
       JOIN staff_user a ON a.id = n.author_id
       LEFT JOIN staff_user w ON w.id = n.withdrawn_by
      WHERE n.visible ${more(bind)}`,
    values
  );
  return (rows as NoteRow[]).map((row) => ({
    noteId: row.id,
    customerNumber: row.customer_number,
    level: row.level,
    category: row.category,
    branchCode: row.branch_code,
    text: row.body,
    authorSubject: row.author,
    createdAt: row.created_at.toISOString(),
    withdrawnBySubject: row.withdrawn_by,
    withdrawnAt: row.withdrawn_at?.toISOString() ?? null,
    withdrawReason: row.withdraw_reason
  }));
}

export interface NoteAccess {
  restricted: boolean;
  mine: boolean;
  visible: boolean;
  withdrawnAt: string | null;
}

/** What a rule needs to know about one note. `lock` keeps it as it is until the transaction ends. */
export async function readNoteAccess(
  db: CaseQueryable, principal: Principal, tenantId: string, noteId: string, lock = false
): Promise<NoteAccess | null> {
  const values: unknown[] = [];
  const bind = binder(values);
  const { rows } = await db.query(
    `SELECT n.level, n.mine, n.visible, n.withdrawn_at FROM ${notesFor(principal, tenantId, bind)} n
      WHERE n.id = ${bind(noteId)}${lock ? " FOR NO KEY UPDATE OF n" : ""}`,
    values
  );
  const row = rows[0] as { level: NoteLevel; mine: boolean; visible: boolean; withdrawn_at: Date | null } | undefined;
  return row === undefined
    ? null
    : { restricted: row.level === "RESTRICTED", mine: row.mine, visible: row.visible, withdrawnAt: row.withdrawn_at?.toISOString() ?? null };
}

interface CustomerRow {
  id: string;
  customer_number: string;
  branch_code: string | null;
  label: string;
  manager: string | null;
  since: Date | null;
  name: string | null;
  name_read_at: Date | null;
  version: number;
}

export interface CustomerRecord extends CustomerRelationship {
  id: string;
}

async function customerRecords(db: CaseQueryable, values: unknown[], rest: string): Promise<CustomerRecord[]> {
  const { rows } = await db.query(
    `SELECT c.id, c.customer_number, c.branch_code, b.label, m.external_subject AS manager, s.started_at AS since,
            c.name, c.name_read_at, c.version
       FROM crm_customer c
       LEFT JOIN branch b ON b.tenant_id = c.tenant_id AND b.code = c.branch_code
       LEFT JOIN staff_user m ON m.tenant_id = c.tenant_id AND m.id = c.manager_id
       LEFT JOIN crm_assignment s ON s.tenant_id = c.tenant_id AND s.customer_id = c.id AND s.ended_at IS NULL
      WHERE ${rest}`,
    values
  );
  return (rows as CustomerRow[]).map((row) => ({
    id: row.id,
    customerNumber: row.customer_number,
    recorded: true,
    branch: row.branch_code === null ? null : { code: row.branch_code, label: row.label },
    managerSubject: row.manager,
    since: row.since?.toISOString() ?? null,
    name: row.name,
    nameAsOf: row.name_read_at?.toISOString() ?? null,
    version: row.version
  }));
}

/**
 * TOVARYN's record of a customer. Everyone with `crm.view` may see who looks after them.
 * `lock` keeps it as it is until the transaction ends.
 */
export async function readCustomerRecord(
  db: CaseQueryable, tenantId: string, sourceSystem: string, customerNumber: string, lock = false
): Promise<CustomerRecord | null> {
  const values = [tenantId, sourceSystem, customerNumber];
  const which = "c.tenant_id = $1 AND c.source_system = $2 AND c.customer_number = $3";
  // Locked first and read after: a read that waits for a lock keeps what it joined before the wait.
  if (lock) await db.query(`SELECT 1 FROM crm_customer c WHERE ${which} FOR NO KEY UPDATE`, values);
  const [found] = await customerRecords(db, values, which);
  return found ?? null;
}

/**
 * The customers someone looks after, by name; those without one come by number. One's own
 * are always complete. A colleague's are limited to the caller's branches, and the caller
 * of this function has checked `crm.assign`.
 */
export async function readPortfolio(
  db: CaseQueryable, principal: Principal, tenantId: string, sourceSystem: string, query: PortfolioQuery
): Promise<CustomerRecord[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const tenant = bind(tenantId);
  const managerSubject = query.managerSubject ?? principal.subject;
  const conditions = [`c.tenant_id = ${tenant}::uuid`, `c.source_system = ${bind(sourceSystem)}`, `m.external_subject = ${bind(managerSubject)}`];
  if (managerSubject !== principal.subject && !hasPermission(principal, "crm.all_branches")) {
    conditions.push(`(NOT EXISTS (SELECT 1 FROM branch x WHERE x.tenant_id = ${tenant}::uuid) OR c.branch_code = ANY(${bind([...principal.branchIds])}::text[]))`);
  }
  if (query.branchCode !== null) conditions.push(`c.branch_code = ${bind(query.branchCode)}`);
  const place = (row: string) => `lower(coalesce(${row}.name, ${row}.customer_number)), ${row}.id`;
  if (query.after !== null) {
    conditions.push(`(${place("c")}) > (SELECT ${place("p")} FROM crm_customer p WHERE p.tenant_id = ${tenant}::uuid AND p.id = ${bind(query.after)}::uuid)`);
  }
  return customerRecords(db, values, `${conditions.join(" AND ")} ORDER BY ${place("c")} LIMIT ${bind(query.limit)}`);
}
