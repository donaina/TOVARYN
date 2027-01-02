// Who can see what is recorded about a customer (W5, CRM steps 1 to 3).
// Rules: docs/11-Build-Packs/crm/r1/permissions.md
//
// The ONLY place that reads crm_note, crm_contact, crm_planned_contact, crm_customer and
// crm_assignment. tests/contract/crm-access.test.mjs fails when other code reads them directly.

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type {
  ContactDirection, CrmContact, CrmNote, CustomerRelationship, NoteLevel, PlannedContact, PlannedStatus, PortfolioQuery
} from "../domain/crm.js";
import { binder, type Bind } from "./case-access.js";
import type { CaseQueryable } from "./case-support.js";

/**
 * Whether this person reaches what row `r` records about a customer: the permissions, and
 * the branch. `tenant` is a placeholder already bound.
 */
function reach(principal: Principal, tenantId: string, tenant: string, bind: Bind): string[] {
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
  return reached;
}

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
  const reached = reach(principal, tenantId, tenant, bind);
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

interface ContactRow {
  id: string;
  customer_number: string;
  method: string;
  direction: ContactDirection;
  contacted_at: Date;
  body: string | null;
  branch_code: string | null;
  author: string;
  created_at: Date;
  withdrawn_by: string | null;
  withdrawn_at: Date | null;
  withdraw_reason: string | null;
}

/** The contacts this person may see. A withdrawn one keeps its words for `crm.view_restricted` only. */
export async function readContacts(
  db: CaseQueryable, principal: Principal, tenantId: string, more: (_bind: Bind) => string
): Promise<CrmContact[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const tenant = bind(tenantId);
  const shown = hasPermission(principal, "crm.view_restricted") ? "true" : "r.withdrawn_at IS NULL";
  const { rows } = await db.query(
    `SELECT r.id, c.customer_number, r.method, r.direction, r.contacted_at, r.branch_code, a.external_subject AS author, r.created_at,
            r.withdrawn_at, w.external_subject AS withdrawn_by,
            CASE WHEN ${shown} THEN r.body END AS body, CASE WHEN ${shown} THEN r.withdraw_reason END AS withdraw_reason
       FROM crm_contact r
       JOIN crm_customer c ON c.tenant_id = r.tenant_id AND c.id = r.customer_id
       JOIN staff_user a ON a.id = r.author_id
       LEFT JOIN staff_user w ON w.id = r.withdrawn_by
      WHERE r.tenant_id = ${tenant}::uuid AND ${reach(principal, tenantId, tenant, bind).join(" AND ")} ${more(bind)}`,
    values
  );
  return (rows as ContactRow[]).map((row) => ({
    contactId: row.id,
    customerNumber: row.customer_number,
    method: row.method,
    direction: row.direction,
    contactedAt: row.contacted_at.toISOString(),
    text: row.body,
    branchCode: row.branch_code,
    authorSubject: row.author,
    createdAt: row.created_at.toISOString(),
    withdrawnBySubject: row.withdrawn_by,
    withdrawnAt: row.withdrawn_at?.toISOString() ?? null,
    withdrawReason: row.withdraw_reason
  }));
}

/** `lock` keeps it as it is until the transaction ends. Locked first and read after, as above. */
export async function readContact(
  db: CaseQueryable, principal: Principal, tenantId: string, contactId: string, lock = false
): Promise<CrmContact | null> {
  if (lock) await db.query(`SELECT 1 FROM crm_contact WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, contactId]);
  return (await readContacts(db, principal, tenantId, (bind) => `AND r.id = ${bind(contactId)}`))[0] ?? null;
}

interface PlannedRow {
  id: string;
  customer_number: string;
  name: string | null;
  assignee: string;
  due_at: Date;
  method: string;
  purpose: string;
  place: string | null;
  branch_code: string | null;
  planner: string;
  created_at: Date;
  status: PlannedStatus;
  late: boolean;
  finisher: string | null;
  finished_at: Date | null;
  cancel_reason: string | null;
  contact_id: string | null;
  version: number;
}

/** The planned contacts this person may see. Being the one who should make it gives no more. */
export async function readPlannedContacts(
  db: CaseQueryable, principal: Principal, tenantId: string, more: (_bind: Bind) => string
): Promise<PlannedContact[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const tenant = bind(tenantId);
  const { rows } = await db.query(
    `SELECT r.id, c.customer_number, c.name, a.external_subject AS assignee, r.due_at, r.method, r.purpose, r.place, r.branch_code,
            p.external_subject AS planner, r.created_at, r.status, (r.status = 'PLANNED' AND r.due_at < now()) AS late,
            f.external_subject AS finisher, r.finished_at, r.cancel_reason, r.contact_id, r.version
       FROM crm_planned_contact r
       JOIN crm_customer c ON c.tenant_id = r.tenant_id AND c.id = r.customer_id
       JOIN staff_user a ON a.id = r.assignee_id
       JOIN staff_user p ON p.id = r.planned_by
       LEFT JOIN staff_user f ON f.id = r.finished_by
      WHERE r.tenant_id = ${tenant}::uuid AND ${reach(principal, tenantId, tenant, bind).join(" AND ")} ${more(bind)}`,
    values
  );
  return (rows as PlannedRow[]).map((row) => ({
    plannedContactId: row.id,
    customerNumber: row.customer_number,
    customerName: row.name,
    assigneeSubject: row.assignee,
    dueAt: row.due_at.toISOString(),
    method: row.method,
    purpose: row.purpose,
    place: row.place,
    branchCode: row.branch_code,
    plannedBySubject: row.planner,
    createdAt: row.created_at.toISOString(),
    status: row.status,
    late: row.late,
    finishedBySubject: row.finisher,
    finishedAt: row.finished_at?.toISOString() ?? null,
    cancelReason: row.cancel_reason,
    contactId: row.contact_id,
    version: row.version
  }));
}

export async function readPlannedContact(
  db: CaseQueryable, principal: Principal, tenantId: string, plannedContactId: string, lock = false
): Promise<PlannedContact | null> {
  if (lock) await db.query(`SELECT 1 FROM crm_planned_contact WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, plannedContactId]);
  return (await readPlannedContacts(db, principal, tenantId, (bind) => `AND r.id = ${bind(plannedContactId)}`))[0] ?? null;
}

/** Of every branch, so that the limit holds. Only the number leaves the database. */
export async function countPlanned(db: CaseQueryable, tenantId: string, customerId: string): Promise<number> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM crm_planned_contact WHERE tenant_id = $1 AND customer_id = $2 AND status = 'PLANNED'`, [tenantId, customerId]
  );
  return (rows as { n: number }[])[0]?.n ?? 0;
}

export interface AssignmentRecord {
  assignmentId: string;
  managerSubject: string | null;
  branchCode: string | null;
  startedAt: string;
  reason: string | null;
  assignedBySubject: string;
}

/**
 * Who looked after a customer, and since when. That is open to everyone with `crm.view`,
 * which the caller has checked. The reason is for those who reach the customer's records.
 */
export async function readAssignments(
  db: CaseQueryable, principal: Principal, tenantId: string, more: (_bind: Bind) => string
): Promise<AssignmentRecord[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const tenant = bind(tenantId);
  const { rows } = await db.query(
    `SELECT r.id, m.external_subject AS manager, r.branch_code, r.started_at, a.external_subject AS assigner,
            CASE WHEN ${reach(principal, tenantId, tenant, bind).join(" AND ")} THEN r.reason END AS reason
       FROM crm_assignment r
       JOIN staff_user a ON a.id = r.assigned_by
       LEFT JOIN staff_user m ON m.id = r.manager_id
      WHERE r.tenant_id = ${tenant}::uuid ${more(bind)}`,
    values
  );
  return (rows as { id: string; manager: string | null; branch_code: string | null; started_at: Date; assigner: string; reason: string | null }[]).map((row) => ({
    assignmentId: row.id,
    managerSubject: row.manager,
    branchCode: row.branch_code,
    startedAt: row.started_at.toISOString(),
    reason: row.reason,
    assignedBySubject: row.assigner
  }));
}
