// Contacts with a customer, and planned ones (W5, CRM step 3). TOVARYN sends nothing.
// Rules: docs/11-Build-Packs/crm/r1/state-machine.md

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import { hasPermission } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type { AnnotationCursor } from "../domain/case-annotations.js";
import type { CaseIdempotency } from "../domain/case.js";
import {
  NOTE_TEXT_MAX_LENGTH,
  PLAN_TEXT_MAX_LENGTH,
  PLANNED_CONTACTS_MAX,
  type ChangePlannedRequest,
  type CoreCustomer,
  type CrmError,
  type CrmService,
  type FinishPlannedRequest,
  type PlanContactRequest,
  type PlannedContact,
  type RecordContactRequest
} from "../domain/crm.js";
import { appendAuditEvent } from "./audit-store.js";
import { CaseRuleError, staffIdFor } from "./case-support.js";
import { countPlanned, readContact, readContacts, readCustomerRecord, readPlannedContact, readPlannedContacts } from "./crm-access.js";
import { activeCodes, branchFor, event, reasonOf, refuse, requireAll, requireLimit, type CrmBase } from "./crm-base.js";
import { findActiveStaff } from "./staff-store.js";

const MISSING: CrmError = { code: "crm_contact_not_found", message: "The contact was not found." };

function textOf(raw: string, max: number, field: string): string {
  const text = raw.trim();
  if (text === "" || text.length > max) refuse("crm_text_invalid", `Write this in 1 to ${max} characters.`, field);
  return text;
}

/** The time as written, when it has passed already. */
function happened(raw: string, at: string): Date {
  const when = Date.parse(raw);
  if (!(when <= Date.parse(at))) refuse("crm_time_invalid", "Record a contact after it has happened.", "contacted_at");
  return new Date(when);
}

function ahead(raw: string, at: string): Date {
  const when = Date.parse(raw);
  if (!(when > Date.parse(at))) refuse("crm_time_invalid", "Choose a time that has not passed.", "due_at");
  return new Date(when);
}

async function requireMethod(client: PoolClient, tenantId: string, method: string): Promise<void> {
  if (!(await activeCodes(client, tenantId, "CONTACT_METHOD")).includes(method)) {
    refuse("crm_code_unknown", "Choose a method from your institution's list.", "method");
  }
}

async function assigneeId(client: PoolClient, tenantId: string, subject: string): Promise<string> {
  if ((await findActiveStaff(client, tenantId, subject)) === null) {
    refuse("crm_manager_unknown", "Choose an active staff member from your institution's list.", "assignee_subject");
  }
  return staffIdFor(client, tenantId, subject);
}

interface ContactDetails {
  method: string;
  direction: RecordContactRequest["direction"];
  contactedAt: Date;
  text: string;
  branchCode: string | null;
  plannedContactId?: string;
}

async function insertContact(
  client: PoolClient, principal: Principal, tenantId: string, customer: { id: string; customerNumber: string }, contact: ContactDetails, key: CaseIdempotency
): Promise<string> {
  const contactId = randomUUID();
  await client.query(
    `INSERT INTO crm_contact (id, tenant_id, customer_id, method, direction, contacted_at, body, branch_code, author_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      contactId, tenantId, customer.id, contact.method, contact.direction, contact.contactedAt, contact.text, contact.branchCode,
      await staffIdFor(client, tenantId, principal.subject), new Date(key.at)
    ]
  );
  await appendAuditEvent(client, event(
    principal, tenantId, "BUSINESS_CONTROL", "crm.contact_recorded", "SUCCEEDED", { type: "CRM_CONTACT", id: contactId },
    { customer_id: customer.customerNumber, ...(contact.plannedContactId === undefined ? {} : { planned_contact_id: contact.plannedContactId }) },
    key.correlationId ?? null
  ));
  return contactId;
}

/** The planned contact, still open and as the caller last read it. Locked until the transaction ends. */
async function requireOpen(
  client: PoolClient, principal: Principal, tenantId: string, plannedContactId: string, expectedVersion: number
): Promise<PlannedContact> {
  const found = await readPlannedContact(client, principal, tenantId, plannedContactId, true);
  if (found === null) return refuse(MISSING.code, MISSING.message);
  if (found.status !== "PLANNED") refuse("crm_already_final", "This planned contact has already ended.");
  if (found.version !== expectedVersion) {
    throw new CaseRuleError({
      code: "version_conflict", message: `Someone changed this planned contact (expected version ${expectedVersion}, current ${found.version}).`
    });
  }
  return found;
}

const AFTER = (cursor: AnnotationCursor | null, bind: (_value: unknown) => string, at: string, order: "<" | ">") =>
  cursor === null ? "" : `AND (${at}, r.id) ${order} (${bind(new Date(cursor.at))}, ${bind(cursor.id)})`;

export function createContactMethods(pool: Pool, sourceSystem: string, { answer, change, requireKnown, customerRecord }: CrmBase): Pick<
  CrmService, "listContacts" | "recordContact" | "withdrawContact" | "planContact" | "listPlannedContacts" | "changePlannedContact" | "finishPlannedContact"
> {
  /** For a change that gives back the planned contact as it then is. */
  function changePlan(
    principal: Principal, tenantId: string, key: CaseIdempotency, work: (_client: PoolClient) => Promise<string>
  ) {
    return change(principal, tenantId, key, async (client) => {
      const id = await work(client);
      const value = await readPlannedContact(client, principal, tenantId, id);
      if (value === null) throw new Error("the planned contact cannot be read by whoever changed it");
      return { id, value };
    }, (id) => readPlannedContact(pool, principal, tenantId, id), MISSING);
  }

  async function planIn(
    client: PoolClient, principal: Principal, tenantId: string, customerNumber: string, request: PlanContactRequest,
    seen: CoreCustomer | null, key: CaseIdempotency
  ): Promise<string> {
    const purpose = textOf(request.purpose, PLAN_TEXT_MAX_LENGTH, "purpose");
    const place = request.place === null ? null : textOf(request.place, PLAN_TEXT_MAX_LENGTH, "place");
    const dueAt = ahead(request.dueAt, key.at);
    await requireMethod(client, tenantId, request.method);
    const branchCode = await branchFor(client, principal, tenantId, request.branchCode, "a planned contact");
    const assignee = await assigneeId(client, tenantId, request.assigneeSubject);
    const plannedBy = await staffIdFor(client, tenantId, principal.subject);
    // Locked, so that two people planning at once cannot both take the last place.
    const customer = await customerRecord(client, tenantId, customerNumber, seen, key.at, true);
    if ((await countPlanned(client, tenantId, customer.id)) >= PLANNED_CONTACTS_MAX) {
      refuse("crm_plan_limit", `This customer already has ${PLANNED_CONTACTS_MAX} planned contacts. Finish or cancel one first.`);
    }
    const id = randomUUID();
    await client.query(
      `INSERT INTO crm_planned_contact (id, tenant_id, customer_id, assignee_id, due_at, method, purpose, place, branch_code, planned_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, tenantId, customer.id, assignee, dueAt, request.method, purpose, place, branchCode, plannedBy, new Date(key.at)]
    );
    await appendAuditEvent(client, event(
      principal, tenantId, "BUSINESS_CONTROL", "crm.contact_planned", "SUCCEEDED", { type: "CRM_PLANNED_CONTACT", id },
      { customer_id: customerNumber, assignee_subject: request.assigneeSubject, due_at: dueAt.toISOString() }, key.correlationId ?? null
    ));
    return id;
  }

  async function changeIn(
    client: PoolClient, principal: Principal, tenantId: string, id: string, request: ChangePlannedRequest, key: CaseIdempotency
  ): Promise<void> {
    const before = await requireOpen(client, principal, tenantId, id, request.expectedVersion);
    const moved = request.dueAt !== null && Date.parse(request.dueAt) !== Date.parse(before.dueAt);
    const given = request.assigneeSubject !== null && request.assigneeSubject !== before.assigneeSubject;
    if (!moved && !given) refuse("crm_unchanged", "That is the time and the person already.", "due_at");
    const dueAt = moved ? ahead(request.dueAt as string, key.at) : new Date(before.dueAt);
    const subject = given ? (request.assigneeSubject as string) : before.assigneeSubject;
    // Someone who has left keeps it until it is given to another person.
    const assignee = given ? await assigneeId(client, tenantId, subject) : await staffIdFor(client, tenantId, subject);
    await client.query(
      `UPDATE crm_planned_contact SET due_at = $3, assignee_id = $4, version = version + 1 WHERE tenant_id = $1 AND id = $2`, [tenantId, id, dueAt, assignee]
    );
    await appendAuditEvent(client, event(
      principal, tenantId, "BUSINESS_CONTROL", "crm.planned_contact_changed", "SUCCEEDED", { type: "CRM_PLANNED_CONTACT", id },
      { assignee_subject: subject, due_at: dueAt.toISOString(), previous_assignee_subject: before.assigneeSubject, previous_due_at: before.dueAt },
      key.correlationId ?? null
    ));
  }

  async function finishIn(
    client: PoolClient, principal: Principal, tenantId: string, id: string, request: FinishPlannedRequest, key: CaseIdempotency
  ): Promise<void> {
    const plan = await requireOpen(client, principal, tenantId, id, request.expectedVersion);
    let contactId: string | null = null;
    if (request.outcome === "DONE") {
      const customer = await readCustomerRecord(client, tenantId, sourceSystem, plan.customerNumber);
      if (customer === null) throw new Error("the planned contact has no customer");
      // The plan's own method and branch: the method may have been retired since, and
      // whoever sees the plan then sees what came of it.
      contactId = await insertContact(client, principal, tenantId, customer, {
        method: plan.method, direction: "OUTGOING", contactedAt: happened(request.contactedAt ?? key.at, key.at),
        text: textOf(request.text, NOTE_TEXT_MAX_LENGTH, "text"), branchCode: plan.branchCode, plannedContactId: id
      }, key);
    }
    await client.query(
      `UPDATE crm_planned_contact SET status = $3, finished_by = $4, finished_at = $5, cancel_reason = $6, contact_id = $7, version = version + 1
        WHERE tenant_id = $1 AND id = $2`,
      [
        tenantId, id, request.outcome, await staffIdFor(client, tenantId, principal.subject), new Date(key.at),
        request.outcome === "CANCELLED" ? reasonOf(request.reason) : null, contactId
      ]
    );
    await appendAuditEvent(client, event(
      principal, tenantId, "BUSINESS_CONTROL", "crm.planned_contact_finished", "SUCCEEDED", { type: "CRM_PLANNED_CONTACT", id },
      { outcome: request.outcome, contact_id: contactId }, key.correlationId ?? null
    ));
  }

  return {
    listContacts: (principal, tenantId, customerNumber, { limit, cursor }) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      requireLimit(limit);
      const customer = await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber);
      if (customer === null) return { ok: true, value: { contacts: [], nextCursor: null } };
      const fetched = await readContacts(pool, principal, tenantId, (bind) => `AND r.customer_id = ${bind(customer.id)}
        ${AFTER(cursor, bind, "r.contacted_at", "<")} ORDER BY r.contacted_at DESC, r.id DESC LIMIT ${bind(limit + 1)}`);
      const contacts = fetched.slice(0, limit);
      const last = contacts.at(-1);
      return { ok: true, value: { contacts, nextCursor: fetched.length > limit && last !== undefined ? { at: last.contactedAt, id: last.contactId } : null } };
    }),

    recordContact: (principal, tenantId, customerNumber, request, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "crm.record", "customer.read");
      const seen = await requireKnown(tenantId, customerNumber);
      return change(principal, tenantId, key, async (client) => {
        const text = textOf(request.text, NOTE_TEXT_MAX_LENGTH, "text");
        const contactedAt = happened(request.contactedAt, key.at);
        await requireMethod(client, tenantId, request.method);
        const branchCode = await branchFor(client, principal, tenantId, request.branchCode, "a contact");
        const customer = await customerRecord(client, tenantId, customerNumber, seen, key.at);
        const id = await insertContact(client, principal, tenantId, customer, { ...request, text, contactedAt, branchCode }, key);
        const value = await readContact(client, principal, tenantId, id);
        if (value === null) throw new Error("the author cannot see the contact they recorded");
        return { id, value };
      }, (id) => readContact(pool, principal, tenantId, id), MISSING);
    }),

    withdrawContact: (principal, tenantId, contactId, rawReason, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      return change(principal, tenantId, key, async (client) => {
        const contact = await readContact(client, principal, tenantId, contactId, true);
        if (contact === null) return refuse(MISSING.code, MISSING.message);
        if (!hasPermission(principal, "crm.assign") && !(contact.authorSubject === principal.subject && hasPermission(principal, "crm.record"))) {
          refuse("crm_permission", "Only its author or a manager may withdraw a contact.");
        }
        if (contact.withdrawnAt !== null) refuse("crm_already_final", "This contact is already withdrawn.");
        await client.query(
          `UPDATE crm_contact SET withdrawn_by = $3, withdrawn_at = $4, withdraw_reason = $5 WHERE tenant_id = $1 AND id = $2`,
          [tenantId, contactId, await staffIdFor(client, tenantId, principal.subject), new Date(key.at), reasonOf(rawReason)]
        );
        await appendAuditEvent(client, event(
          principal, tenantId, "BUSINESS_CONTROL", "crm.contact_withdrawn", "SUCCEEDED", { type: "CRM_CONTACT", id: contactId }, {}, key.correlationId ?? null
        ));
        return { id: contactId, value: { contactId, withdrawnAt: key.at } };
      }, async (id) => {
        const contact = await readContact(pool, principal, tenantId, id);
        return contact === null || contact.withdrawnAt === null ? null : { contactId: id, withdrawnAt: contact.withdrawnAt };
      }, MISSING);
    }),

    planContact: (principal, tenantId, customerNumber, request, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "crm.record", "customer.read");
      const seen = await requireKnown(tenantId, customerNumber);
      return changePlan(principal, tenantId, key, (client) => planIn(client, principal, tenantId, customerNumber, request, seen, key));
    }),

    listPlannedContacts: (principal, tenantId, query) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      requireLimit(query.limit);
      const fetched = await readPlannedContacts(pool, principal, tenantId, (bind) => [
        `AND c.source_system = ${bind(sourceSystem)}`,
        ...(query.mine ? [`a.external_subject = ${bind(principal.subject)}`] : []),
        ...(query.customerNumber === null ? [] : [`c.customer_number = ${bind(query.customerNumber)}`]),
        // Written out for PLANNED, so that the indexes on open ones can be used.
        ...(query.status === null ? [] : [query.status === "PLANNED" ? "r.status = 'PLANNED'" : `r.status = ${bind(query.status)}`]),
        ...(query.from === null ? [] : [`r.due_at >= ${bind(new Date(query.from))}`]),
        ...(query.to === null ? [] : [`r.due_at < ${bind(new Date(query.to))}`])
      ].join(" AND ") + ` ${AFTER(query.cursor, bind, "r.due_at", ">")} ORDER BY r.due_at, r.id LIMIT ${bind(query.limit + 1)}`);
      const planned = fetched.slice(0, query.limit);
      const last = planned.at(-1);
      return {
        ok: true,
        value: { planned, nextCursor: fetched.length > query.limit && last !== undefined ? { at: last.dueAt, id: last.plannedContactId } : null }
      };
    }),

    changePlannedContact: (principal, tenantId, id, request, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "crm.record", "customer.read");
      return changePlan(principal, tenantId, key, async (client) => { await changeIn(client, principal, tenantId, id, request, key); return id; });
    }),

    finishPlannedContact: (principal, tenantId, id, request, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "crm.record", "customer.read");
      return changePlan(principal, tenantId, key, async (client) => { await finishIn(client, principal, tenantId, id, request, key); return id; });
    })
  };
}
