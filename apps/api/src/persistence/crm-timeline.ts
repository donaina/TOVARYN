// Everything that happened with a customer, newest first (W5, CRM step 3).
// Rules: docs/11-Build-Packs/crm/r1/data.md
//
// Not a table. Each source is read by its own module's rule, for at most one page, and
// merged by time and ID. Cases and requests come from the audit trail, as in a case's
// history: it says who did what and when, also after a case was reopened.

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type { CrmService, TimelineEntry, TimelineQuery, TimelineType } from "../domain/crm.js";
import { binder, casesFor, type Bind } from "./case-access.js";
import { readAssignments, readContacts, readCustomerRecord, readNotes, readPlannedContacts } from "./crm-access.js";
import { requireAll, requireLimit, type CrmBase, type CrmStoreOptions } from "./crm-base.js";
import { readCustomerDocuments } from "./document-access.js";
import { requestInReach } from "./request-read-store.js";

const CASE_EVENTS: Record<string, string> = { "case.created": "OPENED", "case.resolved": "RESOLVED", "case.closed": "CLOSED", "case.reopened": "REOPENED" };
const REQUEST_EVENTS: Record<string, string> = {
  "request.created": "MADE", "request.approved": "APPROVED", "request.rejected": "REJECTED", "request.withdrawn": "WITHDRAWN"
};

const EMPTY = {
  recordId: null, code: null, restricted: false, withdrawn: false, direction: null, text: null, reason: null, managerSubject: null, branchCode: null
} satisfies Partial<TimelineEntry>;

/** One page of a source: the filters, the place in the list, and the order all sources share. */
type Page = (_bind: Bind, _at: string, _id: string, _actor: string) => string;

function pageOf(query: TimelineQuery): Page {
  return (bind, at, id, actor) => [
    ...(query.from === null ? [] : [`AND ${at} >= ${bind(new Date(query.from))}`]),
    ...(query.to === null ? [] : [`AND ${at} < ${bind(new Date(query.to))}`]),
    ...(query.actorSubject === null ? [] : [`AND ${actor} = ${bind(query.actorSubject)}`]),
    ...(query.cursor === null ? [] : [`AND (${at}, ${id}) < (${bind(new Date(query.cursor.at))}, ${bind(query.cursor.id)})`]),
    `ORDER BY ${at} DESC, ${id} DESC LIMIT ${bind(query.limit + 1)}`
  ].join(" ");
}

interface EventRow {
  id: string;
  action: string;
  occurred_at: Date;
  actor_id: string;
  record_id: string;
  code: string;
  restricted: boolean;
}

export function createTimeline({ pool, sourceSystem, documents }: CrmStoreOptions, { answer }: CrmBase): Pick<CrmService, "timeline"> {
  async function events(type: TimelineType, names: Record<string, string>, sql: string, values: unknown[]): Promise<TimelineEntry[]> {
    const { rows } = await pool.query<EventRow>(sql, values);
    return rows.map((row) => ({
      ...EMPTY, entryId: row.id, type, event: names[row.action] as string, at: row.occurred_at.toISOString(), actorSubject: row.actor_id,
      recordId: row.record_id, code: row.code, restricted: row.restricted
    }));
  }

  async function caseEvents(principal: Principal, tenantId: string, customerNumber: string, page: Page): Promise<TimelineEntry[]> {
    if (!hasPermission(principal, "case.view")) return [];
    const values: unknown[] = [];
    const bind = binder(values);
    return events("CASE", CASE_EVENTS,
      `SELECT a.id, a.action, a.occurred_at, a.actor_id, c.id AS record_id, c.case_type AS code, c.restricted
         FROM ${casesFor(principal, tenantId, bind)} c
         JOIN audit_event a ON a.tenant_id = c.tenant_id AND a.resource_type = 'CASE' AND a.resource_id = c.id::text
        WHERE c.visible AND c.customer_reference = ${bind(customerNumber)}
          AND a.outcome = 'SUCCEEDED' AND a.action = ANY(${bind(Object.keys(CASE_EVENTS))}::text[])
          ${page(bind, "a.occurred_at", "a.id", "a.actor_id")}`, values);
  }

  async function requestEvents(principal: Principal, tenantId: string, customerNumber: string, page: Page): Promise<TimelineEntry[]> {
    if (!hasPermission(principal, "request.view") || !tenantAllowed(principal, tenantId)) return [];
    const values: unknown[] = [];
    const bind = binder(values);
    return events("REQUEST", REQUEST_EVENTS,
      `SELECT a.id, a.action, a.occurred_at, a.actor_id, r.id AS record_id, r.request_type AS code, false AS restricted
         FROM operational_request r
         JOIN audit_event a ON a.tenant_id = r.tenant_id AND a.resource_type = 'OPERATIONAL_REQUEST' AND a.resource_id = r.id::text
        WHERE r.tenant_id = ${bind(tenantId)} AND r.customer_reference = ${bind(customerNumber)} AND ${requestInReach(principal, bind)}
          AND a.outcome = 'SUCCEEDED' AND a.action = ANY(${bind(Object.keys(REQUEST_EVENTS))}::text[])
          ${page(bind, "a.occurred_at", "a.id", "a.actor_id")}`, values);
  }

  const crmSources: Partial<Record<TimelineType, (_principal: Principal, _tenantId: string, _customerId: string, _page: Page) => Promise<TimelineEntry[]>>> = {
    NOTE: async (principal, tenantId, customerId, page) =>
      // Not opened: the words of a restricted note stay out, as in the list of notes.
      (await readNotes(pool, principal, tenantId, false, (bind) =>
        `AND n.customer_id = ${bind(customerId)} ${page(bind, "n.created_at", "n.id", "a.external_subject")}`
      )).map((note) => ({
        ...EMPTY, entryId: note.noteId, type: "NOTE", event: "WRITTEN", at: note.createdAt, actorSubject: note.authorSubject, recordId: note.noteId,
        code: note.category, restricted: note.level === "RESTRICTED", withdrawn: note.withdrawnAt !== null, text: note.text, reason: note.withdrawReason,
        branchCode: note.branchCode
      })),
    CONTACT: async (principal, tenantId, customerId, page) =>
      (await readContacts(pool, principal, tenantId, (bind) =>
        `AND r.customer_id = ${bind(customerId)} ${page(bind, "r.contacted_at", "r.id", "a.external_subject")}`
      )).map((contact) => ({
        ...EMPTY, entryId: contact.contactId, type: "CONTACT", event: "RECORDED", at: contact.contactedAt, actorSubject: contact.authorSubject,
        recordId: contact.contactId, code: contact.method, withdrawn: contact.withdrawnAt !== null, direction: contact.direction, text: contact.text,
        reason: contact.withdrawReason, branchCode: contact.branchCode
      })),
    PLANNED_CONTACT: async (principal, tenantId, customerId, page) =>
      // One that was done is there already, as the contact it became.
      (await readPlannedContacts(pool, principal, tenantId, (bind) =>
        `AND r.customer_id = ${bind(customerId)} AND r.status IN ('MISSED', 'CANCELLED') ${page(bind, "r.finished_at", "r.id", "f.external_subject")}`
      )).map((plan) => ({
        ...EMPTY, entryId: plan.plannedContactId, type: "PLANNED_CONTACT", event: plan.status, at: plan.finishedAt as string,
        actorSubject: plan.finishedBySubject as string, recordId: plan.plannedContactId, code: plan.method, text: plan.purpose, reason: plan.cancelReason,
        branchCode: plan.branchCode
      })),
    RELATIONSHIP: async (principal, tenantId, customerId, page) =>
      (await readAssignments(pool, principal, tenantId, (bind) =>
        `AND r.customer_id = ${bind(customerId)} ${page(bind, "r.started_at", "r.id", "a.external_subject")}`
      )).map((period) => ({
        ...EMPTY, entryId: period.assignmentId, type: "RELATIONSHIP", event: "ASSIGNED", at: period.startedAt, actorSubject: period.assignedBySubject,
        reason: period.reason, managerSubject: period.managerSubject, branchCode: period.branchCode
      }))
  };

  return {
    timeline: (principal, tenantId, customerNumber, query) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      requireLimit(query.limit);
      const page = pageOf(query);
      const wanted = (type: TimelineType) => query.type === null || query.type === type;
      const unavailable: TimelineType[] = [];
      const reads: Promise<TimelineEntry[]>[] = [];

      const customer = await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber);
      if (customer !== null) {
        for (const [type, read] of Object.entries(crmSources)) {
          if (wanted(type as TimelineType)) reads.push(read(principal, tenantId, customer.id, page));
        }
      }
      // Matched by the number staff typed, so these are there before any CRM record is.
      if (wanted("CASE")) reads.push(caseEvents(principal, tenantId, customerNumber, page));
      if (wanted("REQUEST")) reads.push(requestEvents(principal, tenantId, customerNumber, page));
      if (documents !== undefined && wanted("DOCUMENT")) {
        reads.push(readCustomerDocuments(pool, documents, principal, tenantId, customerNumber, (bind) =>
          page(bind, "l.added_at", "l.id", "a.external_subject")
        ).then((found) => {
          if (found === null) unavailable.push("DOCUMENT");
          return (found ?? []).map((link) => ({
            ...EMPTY, entryId: link.linkId, type: "DOCUMENT", event: "LINKED", at: link.addedAt, actorSubject: link.addedBySubject,
            recordId: link.documentId, code: link.documentType, restricted: link.classification === "RESTRICTED", text: link.title
          }));
        }));
      }

      // IDs compare as the database compares them: both are lower case and of one length.
      const all = (await Promise.all(reads)).flat().sort((a, b) =>
        a.at !== b.at ? (a.at < b.at ? 1 : -1) : a.entryId < b.entryId ? 1 : -1);
      const entries = all.slice(0, query.limit);
      const last = entries.at(-1);
      return {
        ok: true,
        value: { entries, nextCursor: all.length > query.limit && last !== undefined ? { at: last.at, id: last.entryId } : null, unavailable }
      };
    })
  };
}
