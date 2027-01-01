// Tasks on a case, the records linked to it (W5.3), and contact with the customer (W5.4).
// Rules: docs/11-Build-Packs/case-management/r1/state-machine.md
//
// Every change locks the case first, so it cannot close, or leave this person's
// sight, at the same moment. Every read checks the case first.

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import { authorize, hasPermission } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind } from "../domain/audit.js";
import { ANNOTATION_PAGE_LIMIT_MAX, type AnnotationQuery } from "../domain/case-annotations.js";
import type { CaseContact, RecordContactRequest } from "../domain/case-closing.js";
import type { CaseIdempotency, CaseService, CaseServiceError, CaseStatus } from "../domain/case.js";
import {
  LINKS_MAX,
  OPEN_TASKS_MAX,
  TASK_TITLE_MAX_LENGTH,
  referenceError,
  type AddCaseLinkRequest,
  type AddCaseTaskRequest,
  type CaseLink,
  type CasePart,
  type CasePartOutcome,
  type CaseTask,
  type FinishCaseTaskRequest,
  type LinkType
} from "../domain/case-work.js";
import { appendAuditEvent } from "./audit-store.js";
import {
  binder,
  canSeeCase,
  casesFor,
  HiddenCaseError,
  openForReading,
  readCaseAccess,
  recordRestrictedAccess,
  requireVisible,
  type CaseAccess
} from "./case-access.js";
import { addContact, readContacts } from "./case-complaint-store.js";
import { isTeamMember } from "./case-list-store.js";
import { CaseRuleError, claimFor, idempotencyFailure, runInTransaction, staffIdFor, type CaseQueryable } from "./case-support.js";
import { withIdempotency } from "./idempotency-store.js";
import { findActiveStaff } from "./staff-store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function refuse(code: CaseServiceError["code"], message: string): never {
  throw new CaseRuleError({ code, message });
}

function requireUpdate(principal: Principal, tenantId: string): void {
  const decision = authorize(principal, { permission: "case.update", tenantId });
  if (!decision.allowed) refuse(decision.reason, "Not authorized to change this case.");
}

async function record(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, action: string,
  metadata: Record<string, unknown>, correlationId: string | null
): Promise<void> {
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action,
    outcome: "SUCCEEDED",
    actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
    resourceType: "CASE",
    resourceId: caseId,
    sourceModule: "tovaryn-api",
    correlationId,
    // IDs only. Titles, reasons and references stay in the case.
    metadata
  });
}

// ── Tasks ────────────────────────────────────────────────────────────────────

interface TaskRow {
  id: string;
  case_id: string;
  title: string;
  assignee: string | null;
  due_at: Date | null;
  required: boolean;
  status: CaseTask["status"];
  creator: string;
  created_at: Date;
  finisher: string | null;
  finished_at: Date | null;
  cancel_reason: string | null;
}

const TASKS = `
  SELECT t.id, t.case_id, t.title, a.external_subject AS assignee, t.due_at, t.required, t.status,
         c.external_subject AS creator, t.created_at, f.external_subject AS finisher, t.finished_at, t.cancel_reason
    FROM case_task t
    JOIN staff_user c ON c.id = t.created_by
    LEFT JOIN staff_user a ON a.id = t.assignee_id
    LEFT JOIN staff_user f ON f.id = t.finished_by
   WHERE t.tenant_id = $1 AND t.case_id = $2`;

function toTask(row: TaskRow): CaseTask {
  return {
    taskId: row.id,
    caseId: row.case_id,
    title: row.title,
    assigneeSubject: row.assignee,
    dueAt: row.due_at?.toISOString() ?? null,
    required: row.required,
    status: row.status,
    createdBySubject: row.creator,
    createdAt: row.created_at.toISOString(),
    finishedBySubject: row.finisher,
    finishedAt: row.finished_at?.toISOString() ?? null,
    cancelReason: row.cancel_reason
  };
}

async function loadTask(db: CaseQueryable, tenantId: string, caseId: string, taskId: string): Promise<CaseTask | null> {
  const { rows } = await db.query(`${TASKS} AND t.id = $3`, [tenantId, caseId, taskId]);
  return rows[0] === undefined ? null : toTask(rows[0] as TaskRow);
}

/** A task on a restricted case must not tell someone who cannot see it. */
async function requireOnCase(client: PoolClient, target: CaseAccess, tenantId: string, subject: string): Promise<void> {
  if (!target.restricted || target.assigneeSubject === subject) return;
  if (target.teamId !== null && (await isTeamMember(client, tenantId, target.teamId, subject))) return;
  refuse("task_assignee_not_on_case", "This case is restricted. Give the task to the person it is assigned to, or someone in its team.");
}

async function addTaskIn(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, request: AddCaseTaskRequest, at: string, correlationId: string | null
): Promise<CaseTask> {
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, "alone"));
  requireUpdate(principal, tenantId);
  if (target.status === "RESOLVED" || target.status === "CLOSED") {
    refuse("case_resolved", `This case is ${target.status}, so no more tasks can be added.`);
  }
  const title = request.title.trim();
  if (title === "" || title.length > TASK_TITLE_MAX_LENGTH) {
    refuse("task_title_invalid", `Say what needs doing, in 1 to ${TASK_TITLE_MAX_LENGTH} characters.`);
  }
  if (request.dueAt != null && Date.parse(request.dueAt) <= Date.parse(at)) {
    refuse("task_due_in_past", "Choose a time in the future.");
  }
  const { rows } = await client.query<{ open: number }>(
    `SELECT count(*)::int AS open FROM case_task WHERE tenant_id = $1 AND case_id = $2 AND status = 'OPEN'`,
    [tenantId, caseId]
  );
  if ((rows[0]?.open ?? 0) >= OPEN_TASKS_MAX) refuse("task_limit", `A case can have ${OPEN_TASKS_MAX} open tasks. Finish one first.`);

  let assigneeId: string | null = null;
  if (request.assigneeSubject != null) {
    if ((await findActiveStaff(client, tenantId, request.assigneeSubject)) === null) {
      refuse("unknown_assignee", "Choose an active staff member from your institution's list.");
    }
    await requireOnCase(client, target, tenantId, request.assigneeSubject);
    assigneeId = await staffIdFor(client, tenantId, request.assigneeSubject);
  }

  const taskId = randomUUID();
  await client.query(
    `INSERT INTO case_task (id, tenant_id, case_id, title, assignee_id, due_at, required, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      taskId, tenantId, caseId, title, assigneeId, request.dueAt == null ? null : new Date(request.dueAt),
      request.required, await staffIdFor(client, tenantId, principal.subject), new Date(at)
    ]
  );
  await record(client, principal, tenantId, caseId, "case.task_added", { task_id: taskId, required: request.required }, correlationId);
  return (await loadTask(client, tenantId, caseId, taskId)) as CaseTask;
}

async function finishTaskIn(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, taskId: string,
  request: FinishCaseTaskRequest, at: string, correlationId: string | null
): Promise<CaseTask> {
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, "alone"));
  const task = await loadTask(client, tenantId, caseId, taskId);
  if (task === null) refuse("task_not_found", "The task was not found.");
  if (task.assigneeSubject !== principal.subject) requireUpdate(principal, tenantId);
  if (request.outcome === "CANCELLED" && task.required && !hasPermission(principal, "case.close")) {
    refuse("missing_permission", "Only someone who can close the case may cancel a required task.");
  }
  if (target.status === "CLOSED") refuse("case_closed", "This case is CLOSED; reopen it first.");
  if (task.status !== "OPEN") refuse("task_finished", "This task is already finished.");
  const reason = request.reason?.trim() ?? "";
  if (request.outcome === "CANCELLED" && reason === "") refuse("reason_required", "Say why the task is no longer needed.");
  if (request.outcome === "DONE" && request.reason !== undefined) refuse("task_reason_not_used", "A reason is only for cancelling a task.");

  await client.query(
    `UPDATE case_task SET status = $4, finished_by = $5, finished_at = $6, cancel_reason = $7
      WHERE tenant_id = $1 AND case_id = $2 AND id = $3`,
    [
      tenantId, caseId, taskId, request.outcome, await staffIdFor(client, tenantId, principal.subject), new Date(at),
      request.outcome === "CANCELLED" ? reason : null
    ]
  );
  await record(
    client, principal, tenantId, caseId, request.outcome === "DONE" ? "case.task_done" : "case.task_cancelled",
    { task_id: taskId, required: task.required }, correlationId
  );
  return (await loadTask(client, tenantId, caseId, taskId)) as CaseTask;
}

// ── Links ────────────────────────────────────────────────────────────────────

interface LinkRow {
  id: string;
  linked_type: LinkType;
  reference: string | null;
  other_id: string | null;
  other_type: string | null;
  other_status: CaseStatus | null;
  other_summary: string | null;
  adder: string;
  added_at: Date;
}

/** Links seen from one of the two cases. A case this person cannot see is left out. */
async function readLinks(
  db: CaseQueryable, principal: Principal, tenantId: string, caseId: string,
  more: (_bind: (_value: unknown) => string) => string
): Promise<CaseLink[]> {
  const values: unknown[] = [];
  const bind = binder(values);
  const here = bind(caseId);
  const { rows } = await db.query(
    `SELECT l.id, l.linked_type, l.reference, o.id AS other_id, o.case_type AS other_type, o.status AS other_status,
            o.summary AS other_summary, s.external_subject AS adder, l.added_at
       FROM case_link l
       JOIN staff_user s ON s.id = l.added_by
       LEFT JOIN ${casesFor(principal, tenantId, bind)} o
         ON o.id = CASE WHEN l.case_id = ${here}::uuid THEN l.linked_case_id ELSE l.case_id END AND o.visible
      WHERE l.tenant_id = ${bind(tenantId)} AND (l.case_id = ${here}::uuid OR l.linked_case_id = ${here}::uuid)
        AND (l.linked_type <> 'CASE' OR o.id IS NOT NULL)
        ${more(bind)}`,
    values
  );
  return (rows as LinkRow[]).map((row) => ({
    linkId: row.id,
    linkedType: row.linked_type,
    reference: row.other_id ?? (row.reference as string),
    linkedCase: row.other_id === null
      ? null
      : { caseType: row.other_type as string, status: row.other_status as CaseStatus, summary: row.other_summary as string },
    addedBySubject: row.adder,
    addedAt: row.added_at.toISOString()
  }));
}

async function loadLink(db: CaseQueryable, principal: Principal, tenantId: string, caseId: string, linkId: string): Promise<CaseLink | null> {
  return (await readLinks(db, principal, tenantId, caseId, (bind) => `AND l.id = ${bind(linkId)}`))[0] ?? null;
}

async function requireRoom(client: PoolClient, tenantId: string, caseId: string): Promise<void> {
  const { rows } = await client.query<{ links: number }>(
    `SELECT count(*)::int AS links FROM case_link
      WHERE tenant_id = $1 AND (case_id = $2 OR linked_case_id = $2) AND removed_at IS NULL`,
    [tenantId, caseId]
  );
  if ((rows[0]?.links ?? 0) >= LINKS_MAX) refuse("link_limit", `A case can have ${LINKS_MAX} linked records.`);
}

const NOT_CLOSED = "This case is CLOSED; reopen it before changing its linked records.";

async function addLinkIn(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, request: AddCaseLinkRequest, at: string, correlationId: string | null
): Promise<CaseLink> {
  const reference = request.linkedType === "CASE" ? request.reference.trim().toLowerCase() : request.reference.trim();
  const other = request.linkedType === "CASE" && UUID.test(reference) && reference !== caseId ? reference : null;

  // Always in the same order, so that linking two cases from both sides at once cannot block.
  const found = new Map<string, CaseAccess | null>();
  for (const id of [caseId, ...(other === null ? [] : [other])].sort()) {
    found.set(id, await readCaseAccess(client, principal, tenantId, id, "alone"));
  }
  const target = requireVisible(found.get(caseId) ?? null);
  requireUpdate(principal, tenantId);
  if (target.status === "CLOSED") refuse("case_closed", NOT_CLOSED);

  if (request.linkedType === "CASE") {
    if (reference === caseId) refuse("link_to_itself", "A case cannot be linked to itself.");
    if (other === null) refuse("link_reference_invalid", "Give the other case's number.");
    const linked = found.get(other) ?? null;
    if (linked?.visible !== true) {
      throw new HiddenCaseError(linked?.restricted === true, {
        caseId: other, detail: { code: "link_case_not_found", message: "No case with that number was found." }
      });
    }
    await requireRoom(client, tenantId, other);
  } else {
    const invalid = referenceError(reference);
    if (invalid !== null) throw new CaseRuleError(invalid);
  }
  await requireRoom(client, tenantId, caseId);

  const linkId = randomUUID();
  const { rowCount } = await client.query(
    `INSERT INTO case_link (id, tenant_id, case_id, linked_type, linked_case_id, reference, added_by, added_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
    [linkId, tenantId, caseId, request.linkedType, other, other === null ? reference : null, await staffIdFor(client, tenantId, principal.subject), new Date(at)]
  );
  if (rowCount === 0) refuse("link_exists", "That is already linked to this case.");
  // Both cases changed, so both histories say so.
  for (const id of [caseId, ...(other === null ? [] : [other])]) {
    await record(client, principal, tenantId, id, "case.link_added", { link_id: linkId, linked_type: request.linkedType }, correlationId);
  }
  return (await loadLink(client, principal, tenantId, caseId, linkId)) as CaseLink;
}

async function removeLinkIn(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, linkId: string, at: string, correlationId: string | null
): Promise<{ linkId: string }> {
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, true));
  requireUpdate(principal, tenantId);
  if (target.status === "CLOSED") refuse("case_closed", NOT_CLOSED);
  // Locks the link, then reads it as this person sees it: a hidden case's link is a missing one.
  await client.query(`SELECT 1 FROM case_link WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, linkId]);
  const [link] = await readLinks(client, principal, tenantId, caseId, (bind) => `AND l.id = ${bind(linkId)} AND l.removed_at IS NULL`);
  if (link === undefined) refuse("link_not_found", "The linked record was not found.");
  await client.query(
    `UPDATE case_link SET removed_by = $3, removed_at = $4 WHERE tenant_id = $1 AND id = $2`,
    [tenantId, linkId, await staffIdFor(client, tenantId, principal.subject), new Date(at)]
  );
  for (const id of [caseId, ...(link.linkedType === "CASE" ? [link.reference] : [])]) {
    await record(client, principal, tenantId, id, "case.link_removed", { link_id: linkId, linked_type: link.linkedType }, correlationId);
  }
  return { linkId };
}

// ── Contact with the customer ────────────────────────────────────────────────

async function recordContactIn(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, request: RecordContactRequest, at: string, correlationId: string | null
): Promise<CaseContact> {
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, "alone"));
  requireUpdate(principal, tenantId);
  if (target.status === "CLOSED") refuse("case_closed", "This case is CLOSED; reopen it before recording contact with the customer.");
  const contact = await addContact(client, tenantId, caseId, target.reopenCount, request, principal.subject, at);
  await record(
    client, principal, tenantId, caseId,
    request.kind === "ACKNOWLEDGEMENT" ? "case.acknowledgement_recorded" : "case.final_answer_recorded",
    { contact_id: contact.contactId }, correlationId
  );
  return contact;
}

// ── Service methods ──────────────────────────────────────────────────────────

type WorkMethods = Pick<CaseService, "addTask" | "finishTask" | "listTasks" | "addLink" | "removeLink" | "listLinks" | "recordContact" | "listContacts">;

export function createCaseWorkMethods(pool: Pool): WorkMethods {
  /** Runs a change once per key. `reload` answers a repeat, and only for someone who can still see the case. */
  async function change<T>(
    principal: Principal, tenantId: string, caseId: string, part: string, idempotency: CaseIdempotency | undefined,
    work: (_client: PoolClient, _at: string, _correlationId: string | null) => Promise<{ id: string; value: T }>,
    reload: (_id: string) => Promise<T | null>
  ): Promise<CasePartOutcome<T>> {
    const correlationId = idempotency?.correlationId ?? null;
    try {
      if (idempotency === undefined) {
        const done = await runInTransaction(pool, (client) => work(client, new Date().toISOString(), correlationId));
        return { ok: true, value: done.value };
      }
      let made: { value: T } | undefined;
      const outcome = await withIdempotency(pool, claimFor(principal, tenantId, idempotency), async (client) => {
        const done = await work(client, idempotency.at, correlationId);
        made = done;
        return { requestId: null, responseReference: done.id };
      });
      if (outcome.outcome === "created") {
        if (made !== undefined) return { ok: true, value: (made as { value: T }).value };
        return { ok: false, error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." } };
      }
      if (outcome.outcome === "replayed") {
        const value = outcome.responseReference !== null && (await canSeeCase(pool, principal, tenantId, caseId))
          ? await reload(outcome.responseReference)
          : null;
        return value === null
          ? { ok: false, error: { code: "not_found", message: "The requested case was not found." } }
          : { ok: true, value, replayed: true };
      }
      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      if (error instanceof HiddenCaseError && error.restricted) {
        await recordRestrictedAccess(pool, principal, tenantId, error.caseId ?? caseId, "DENIED", part, correlationId);
      }
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  /** One page, oldest first. Null when the case is missing or hidden. */
  async function page<T>(
    principal: Principal, query: AnnotationQuery, part: string,
    read: (_size: number) => Promise<T[]>, position: (_item: T) => { at: string; id: string }
  ): Promise<CasePart<T> | null> {
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > ANNOTATION_PAGE_LIMIT_MAX) {
      throw new RangeError(`limit must be between 1 and ${ANNOTATION_PAGE_LIMIT_MAX}`);
    }
    const found = await readCaseAccess(pool, principal, query.tenantId, query.caseId);
    if ((await openForReading(pool, principal, query.tenantId, query.caseId, found, part, query.correlationId ?? null)) === null) return null;
    const fetched = await read(query.limit + 1);
    const items = fetched.slice(0, query.limit);
    const last = items.at(-1);
    return { items, nextCursor: fetched.length > query.limit && last !== undefined ? position(last) : null };
  }

  return {
    addTask: (principal, tenantId, caseId, request, idempotency) =>
      change(principal, tenantId, caseId, "add_task", idempotency, async (client, at, correlationId) => {
        const value = await addTaskIn(client, principal, tenantId, caseId, request, at, correlationId);
        return { id: value.taskId, value };
      }, (id) => loadTask(pool, tenantId, caseId, id)),

    finishTask: (principal, tenantId, caseId, taskId, request, idempotency) =>
      change(principal, tenantId, caseId, "finish_task", idempotency, async (client, at, correlationId) => ({
        id: taskId, value: await finishTaskIn(client, principal, tenantId, caseId, taskId, request, at, correlationId)
      }), (id) => loadTask(pool, tenantId, caseId, id)),

    listTasks: (principal, query) =>
      page(principal, query, "tasks", async (size) => {
        const values: unknown[] = [query.tenantId, query.caseId];
        const bind = binder(values);
        const after = query.cursor === null ? "" : `AND (t.created_at, t.id) > (${bind(new Date(query.cursor.at))}, ${bind(query.cursor.id)})`;
        const { rows } = await pool.query<TaskRow>(`${TASKS} ${after} ORDER BY t.created_at, t.id LIMIT ${bind(size)}`, values);
        return rows.map(toTask);
      }, (task) => ({ at: task.createdAt, id: task.taskId })),

    addLink: (principal, tenantId, caseId, request, idempotency) =>
      change(principal, tenantId, caseId, "add_link", idempotency, async (client, at, correlationId) => {
        const value = await addLinkIn(client, principal, tenantId, caseId, request, at, correlationId);
        return { id: value.linkId, value };
      }, (id) => loadLink(pool, principal, tenantId, caseId, id)),

    removeLink: (principal, tenantId, caseId, linkId, idempotency) =>
      change(principal, tenantId, caseId, "remove_link", idempotency, async (client, at, correlationId) => ({
        id: linkId, value: await removeLinkIn(client, principal, tenantId, caseId, linkId, at, correlationId)
      }), async (id) => ({ linkId: id })),

    recordContact: (principal, tenantId, caseId, request, idempotency) =>
      change(principal, tenantId, caseId, "record_contact", idempotency, async (client, at, correlationId) => {
        const value = await recordContactIn(client, principal, tenantId, caseId, request, at, correlationId);
        return { id: value.contactId, value };
      }, async (id) => (await readContacts(pool, tenantId, caseId, "AND k.id = $3", [id]))[0] ?? null),

    listContacts: (principal, query) =>
      page(principal, query, "contacts", (size) => readContacts(
        pool, query.tenantId, query.caseId,
        `${query.cursor === null ? "" : "AND (k.created_at, k.id) > ($4, $5)"} ORDER BY k.created_at, k.id LIMIT $3`,
        query.cursor === null ? [size] : [size, new Date(query.cursor.at), query.cursor.id]
      ), (contact) => ({ at: contact.recordedAt, id: contact.contactId })),

    listLinks: (principal, query) =>
      page(principal, query, "links", (size) =>
        readLinks(pool, principal, query.tenantId, query.caseId, (bind) => `AND l.removed_at IS NULL
          ${query.cursor === null ? "" : `AND (l.added_at, l.id) > (${bind(new Date(query.cursor.at))}, ${bind(query.cursor.id)})`}
          ORDER BY l.added_at, l.id LIMIT ${bind(size)}`),
      (link) => ({ at: link.addedAt, id: link.linkId }))
  };
}
