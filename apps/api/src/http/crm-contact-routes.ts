// Contacts, planned contacts and the timeline (W5, CRM step 3).
// Contract: schemas/openapi/mvp-read-and-status.openapi.json

import type { Express, Request } from "express";

import { CODE } from "../domain/case-closing.js";
import { decodeAnnotationCursor, type AnnotationCursor } from "../domain/case-annotations.js";
import { isIsoTimestamp } from "../domain/case.js";
import {
  CONTACT_DIRECTIONS,
  CRM_PAGE_LIMITS,
  CRM_REASON_MAX_LENGTH,
  CUSTOMER_NUMBER,
  NOTE_TEXT_MAX_LENGTH,
  PLAN_TEXT_MAX_LENGTH,
  PLANNED_OUTCOMES,
  PLANNED_STATUSES,
  TIMELINE_TYPES,
  type ContactDirection,
  type CrmContact,
  type FinishPlannedRequest,
  type PlannedContact,
  type PlannedOutcome,
  type PlannedStatus,
  type TimelineEntry,
  type TimelineType
} from "../domain/crm.js";
import { parseAnnotationQuery, reader } from "./case-routes.js";
import { bodyOf, crmKit, customerOf, idOf, pageToWire, STORABLE, valueOf, versionOf, type CrmRoutesOptions } from "./crm-http.js";
import { validationError, type ErrorDetail } from "./errors.js";
import { unknownKeys, type FieldRule } from "./validation.js";

const METHOD: FieldRule = { field: "method", required: true, type: "string", pattern: CODE };
const BRANCH: FieldRule = { field: "branch_code", type: "string", maxLength: 100, ...STORABLE };
const VERSION: FieldRule = { field: "expected_version", required: true, type: "number" };
const person = (required: boolean): FieldRule => ({ field: "assignee_subject", required, type: "string", maxLength: 255, ...STORABLE });

const CONTACT_RULES: readonly FieldRule[] = [
  METHOD,
  { field: "direction", required: true, type: "string", oneOf: CONTACT_DIRECTIONS },
  { field: "contacted_at", required: true, type: "string" },
  { field: "text", required: true, type: "string", maxLength: NOTE_TEXT_MAX_LENGTH, ...STORABLE },
  BRANCH
];
const WITHDRAW_RULES: readonly FieldRule[] = [{ field: "reason", required: true, type: "string", maxLength: CRM_REASON_MAX_LENGTH, ...STORABLE }];
const PLAN_RULES: readonly FieldRule[] = [
  person(true),
  { field: "due_at", required: true, type: "string" },
  METHOD,
  { field: "purpose", required: true, type: "string", maxLength: PLAN_TEXT_MAX_LENGTH, ...STORABLE },
  { field: "place", type: "string", maxLength: PLAN_TEXT_MAX_LENGTH, ...STORABLE },
  BRANCH
];
const CHANGE_RULES: readonly FieldRule[] = [{ field: "due_at", type: "string" }, person(false), VERSION];
const OUTCOME: FieldRule = { field: "outcome", required: true, type: "string", oneOf: PLANNED_OUTCOMES };
/** What each way of ending takes. Anything else sent with it is refused, not dropped. */
const FINISH_RULES: Record<PlannedOutcome, readonly FieldRule[]> = {
  DONE: [OUTCOME, VERSION, { field: "text", required: true, type: "string", maxLength: NOTE_TEXT_MAX_LENGTH, ...STORABLE }, { field: "contacted_at", type: "string" }],
  MISSED: [OUTCOME, VERSION],
  CANCELLED: [OUTCOME, VERSION, ...WITHDRAW_RULES]
};

function timeOf(body: Record<string, unknown>, field: string): string | null {
  const value = body[field] ?? null;
  if (value === null || isIsoTimestamp(value as string)) return value as string | null;
  throw validationError([{ field, code: "invalid_format", message: `${field} must be an ISO-8601 UTC timestamp.` }]);
}

function finishOf(req: Request): FinishPlannedRequest {
  const asked = (req.body as { outcome?: unknown } | null | undefined)?.outcome;
  const outcome = PLANNED_OUTCOMES.find((one) => one === asked) ?? "MISSED";
  const body = bodyOf(req, FINISH_RULES[outcome]);
  const expectedVersion = versionOf(body);
  switch (outcome) {
    case "DONE":
      return { outcome, expectedVersion, text: body.text as string, contactedAt: timeOf(body, "contacted_at") };
    case "MISSED":
      return { outcome, expectedVersion };
    case "CANCELLED":
      return { outcome, expectedVersion, reason: body.reason as string };
  }
}

/** Reads the filters of a list: each once, each checked, and none unknown. */
function filtersOf(req: Request, known: readonly string[]) {
  const fields = [...known, "from", "to", "limit", "cursor"];
  const errors: ErrorDetail[] = unknownKeys(req.query, fields);
  const read = (field: string, ok: (_value: string) => boolean): string | null => {
    const value = req.query[field];
    if (value === undefined) return null;
    if (typeof value === "string" && ok(value)) return value;
    errors.push({ field, code: "invalid", message: `${field} is not valid.` });
    return null;
  };
  const shared = () => {
    const from = read("from", isIsoTimestamp);
    const to = read("to", isIsoTimestamp);
    if (from !== null && to !== null && Date.parse(from) >= Date.parse(to)) errors.push({ field: "to", code: "invalid", message: "to must be later than from." });
    const limit = read("limit", (value) => /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= CRM_PAGE_LIMITS.max);
    const cursor = read("cursor", (value) => decodeAnnotationCursor(value) !== null);
    if (errors.length > 0) throw validationError(errors);
    return {
      from, to, limit: limit === null ? CRM_PAGE_LIMITS.standard : Number(limit),
      cursor: cursor === null ? null : (decodeAnnotationCursor(cursor) as AnnotationCursor)
    };
  };
  return { read, shared };
}

const among = (list: readonly string[]) => (value: string) => list.includes(value);

function contactToWire(contact: CrmContact): Record<string, unknown> {
  return {
    id: contact.contactId,
    customer_id: contact.customerNumber,
    method: contact.method,
    direction: contact.direction,
    contacted_at: contact.contactedAt,
    text: contact.text,
    branch_code: contact.branchCode,
    author_subject: contact.authorSubject,
    created_at: contact.createdAt,
    withdrawn_by_subject: contact.withdrawnBySubject,
    withdrawn_at: contact.withdrawnAt,
    withdraw_reason: contact.withdrawReason
  };
}

function plannedToWire(plan: PlannedContact): Record<string, unknown> {
  return {
    id: plan.plannedContactId,
    customer_id: plan.customerNumber,
    customer_name: plan.customerName,
    assignee_subject: plan.assigneeSubject,
    due_at: plan.dueAt,
    method: plan.method,
    purpose: plan.purpose,
    place: plan.place,
    branch_code: plan.branchCode,
    planned_by_subject: plan.plannedBySubject,
    created_at: plan.createdAt,
    status: plan.status,
    late: plan.late,
    finished_by_subject: plan.finishedBySubject,
    finished_at: plan.finishedAt,
    cancel_reason: plan.cancelReason,
    contact_id: plan.contactId,
    version: plan.version
  };
}

function entryToWire(entry: TimelineEntry): Record<string, unknown> {
  return {
    id: entry.entryId,
    type: entry.type,
    event: entry.event,
    at: entry.at,
    actor_subject: entry.actorSubject,
    record_id: entry.recordId,
    code: entry.code,
    restricted: entry.restricted,
    withdrawn: entry.withdrawn,
    direction: entry.direction,
    text: entry.text,
    reason: entry.reason,
    manager_subject: entry.managerSubject,
    branch_code: entry.branchCode
  };
}

export function mountCrmContactRoutes(app: Express, options: CrmRoutesOptions): void {
  const { service } = options;
  const { tenant, customer, tenantOf, guard, handle, keyOf } = crmKit(options);
  const planned = `${tenant}/planned-contacts`;

  app.get(`${customer}/contacts`, ...guard("crm.view"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const page = parseAnnotationQuery(req, CRM_PAGE_LIMITS);
    if (Array.isArray(page)) throw validationError(page);
    const found = valueOf(await service.listContacts(reader(res), tenantOf(req), customerNumber, page));
    res.json({ data: found.contacts.map(contactToWire), page: pageToWire(page.limit, found.nextCursor) });
  }));

  app.post(`${customer}/contacts`, ...guard("crm.record"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const body = bodyOf(req, CONTACT_RULES);
    const outcome = await service.recordContact(reader(res), tenantOf(req), customerNumber, {
      method: body.method as string,
      direction: body.direction as ContactDirection,
      contactedAt: timeOf(body, "contacted_at") as string,
      text: body.text as string,
      branchCode: (body.branch_code as string | null | undefined) ?? null
    }, keyOf(req, res, "crm.contact_record", { customer_id: customerNumber }));
    const contact = valueOf(outcome);
    res.status(outcome.ok && outcome.replayed === true ? 200 : 201).json(contactToWire(contact));
  }));

  // `crm.view` only: an author and a manager may both withdraw. The store decides.
  app.post(`${tenant}/crm-contacts/:contactId/withdraw`, ...guard("crm.view"), handle(async (req, res) => {
    const contactId = idOf(req, "contactId");
    const body = bodyOf(req, WITHDRAW_RULES);
    const gone = valueOf(await service.withdrawContact(
      reader(res), tenantOf(req), contactId, body.reason as string, keyOf(req, res, "crm.contact_withdraw", { contact_id: contactId })
    ));
    res.json({ id: gone.contactId, withdrawn_at: gone.withdrawnAt });
  }));

  app.post(`${customer}/planned-contacts`, ...guard("crm.record"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const body = bodyOf(req, PLAN_RULES);
    const outcome = await service.planContact(reader(res), tenantOf(req), customerNumber, {
      assigneeSubject: body.assignee_subject as string,
      dueAt: timeOf(body, "due_at") as string,
      method: body.method as string,
      purpose: body.purpose as string,
      place: (body.place as string | null | undefined) ?? null,
      branchCode: (body.branch_code as string | null | undefined) ?? null
    }, keyOf(req, res, "crm.contact_plan", { customer_id: customerNumber }));
    const plan = valueOf(outcome);
    res.status(outcome.ok && outcome.replayed === true ? 200 : 201).json(plannedToWire(plan));
  }));

  app.get(planned, ...guard("crm.view"), handle(async (req, res) => {
    const { read, shared } = filtersOf(req, ["mine", "customer_id", "status"]);
    const own = {
      mine: read("mine", among(["true", "false"])) === "true",
      customerNumber: read("customer_id", (value) => CUSTOMER_NUMBER.test(value)),
      status: read("status", among(PLANNED_STATUSES)) as PlannedStatus | null
    };
    const query = { ...own, ...shared() };
    const found = valueOf(await service.listPlannedContacts(reader(res), tenantOf(req), query));
    res.json({ data: found.planned.map(plannedToWire), page: pageToWire(query.limit, found.nextCursor) });
  }));

  app.post(`${planned}/:plannedContactId/change`, ...guard("crm.record"), handle(async (req, res) => {
    const id = idOf(req, "plannedContactId");
    const body = bodyOf(req, CHANGE_RULES);
    const request = {
      dueAt: timeOf(body, "due_at"), assigneeSubject: (body.assignee_subject as string | null | undefined) ?? null, expectedVersion: versionOf(body)
    };
    res.json(plannedToWire(valueOf(await service.changePlannedContact(
      reader(res), tenantOf(req), id, request, keyOf(req, res, "crm.planned_contact_change", { planned_contact_id: id })
    ))));
  }));

  app.post(`${planned}/:plannedContactId/finish`, ...guard("crm.record"), handle(async (req, res) => {
    const id = idOf(req, "plannedContactId");
    const request = finishOf(req);
    res.json(plannedToWire(valueOf(await service.finishPlannedContact(
      reader(res), tenantOf(req), id, request, keyOf(req, res, "crm.planned_contact_finish", { planned_contact_id: id })
    ))));
  }));

  app.get(`${customer}/timeline`, ...guard("crm.view"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const { read, shared } = filtersOf(req, ["type", "actor_subject"]);
    const own = {
      type: read("type", among(TIMELINE_TYPES)) as TimelineType | null,
      actorSubject: read("actor_subject", (value) => value !== "" && value.length <= 255 && !value.includes("\0"))
    };
    const query = { ...own, ...shared() };
    const found = valueOf(await service.timeline(reader(res), tenantOf(req), customerNumber, query));
    res.json({ data: found.entries.map(entryToWire), page: pageToWire(query.limit, found.nextCursor), unavailable: found.unavailable });
  }));
}
