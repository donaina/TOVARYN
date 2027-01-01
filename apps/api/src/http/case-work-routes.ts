// Tasks, linked records, history and finding cases by reference (W5.3);
// contact with the customer and the summary (W5.4).
// Contract: schemas/openapi/mvp-read-and-status.openapi.json

import type { Express, Request, RequestHandler, Response } from "express";

import { protect } from "../auth/middleware.js";
import type { Permission, Principal } from "../auth/model.js";
import { encodeAnnotationCursor, type AnnotationQuery } from "../domain/case-annotations.js";
import { CODE, CONTACT_KINDS, CONTACT_NOTE_MAX_LENGTH, SUMMARY_MAX_DAYS, type CaseContact, type ContactKind } from "../domain/case-closing.js";
import {
  CASE_PAGE_LIMIT_DEFAULT,
  CASE_REASON_MAX_LENGTH,
  cursorOrder,
  decodeCaseCursor,
  encodeCaseCursor,
  isIsoTimestamp,
  type CaseIdempotency
} from "../domain/case.js";
import {
  LINK_REFERENCE_MAX_LENGTH,
  LINK_TYPES,
  REFERENCE_TYPES,
  TASK_OUTCOMES,
  TASK_TITLE_MAX_LENGTH,
  referenceError,
  type CaseHistoryEntry,
  type CaseLink,
  type CasePart,
  type CasePartOutcome,
  type CaseTask,
  type LinkType,
  type ReferenceType,
  type TaskOutcome
} from "../domain/case-work.js";
import { CASE_ID_INVALID, parseAnnotationQuery, readIdempotency, reader, requireCaseId, toApiError, toWire, type CaseRoutesOptions } from "./case-routes.js";
import { correlationIdOf } from "./correlation.js";
import { caseNotFoundError, validationError, type ErrorDetail } from "./errors.js";
import { unknownKeys, validateObject, type FieldRule } from "./validation.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = Record<string, unknown>;

/** Throws the 400, so each handler reads as the request it accepts. */
function bodyOf(req: Request, rules: readonly FieldRule[]): Body {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, rules.map((rule) => rule.field)), ...validateObject(body, rules)];
  if (errors.length > 0) throw validationError(errors);
  return body as Body;
}

function idOf(req: Request, name: string): string {
  const raw = req.params[name];
  if (typeof raw === "string" && UUID.test(raw)) return raw.toLowerCase();
  throw validationError([{ field: name, code: "invalid_format", message: `${name} must be a UUID.` }]);
}

function caseIdOf(req: Request): string {
  const caseId = requireCaseId(req);
  if (caseId === null) throw validationError([...CASE_ID_INVALID]);
  return caseId;
}

const TASK_RULES: readonly FieldRule[] = [
  { field: "title", required: true, type: "string", maxLength: TASK_TITLE_MAX_LENGTH },
  { field: "assignee_subject", type: "string", maxLength: 200 },
  { field: "due_at", type: "string" },
  { field: "required", required: true, type: "boolean" }
];
const FINISH_RULES: readonly FieldRule[] = [
  { field: "outcome", required: true, type: "string", oneOf: TASK_OUTCOMES },
  { field: "reason", type: "string", maxLength: CASE_REASON_MAX_LENGTH }
];
const LINK_RULES: readonly FieldRule[] = [
  { field: "linked_type", required: true, type: "string", oneOf: LINK_TYPES },
  { field: "reference", required: true, type: "string", maxLength: LINK_REFERENCE_MAX_LENGTH }
];
const CONTACT_RULES: readonly FieldRule[] = [
  { field: "kind", required: true, type: "string", oneOf: CONTACT_KINDS },
  { field: "method", required: true, type: "string", pattern: CODE },
  { field: "contacted_at", required: true, type: "string" },
  { field: "note", required: true, type: "string", maxLength: CONTACT_NOTE_MAX_LENGTH }
];
const SUMMARY_RULES: readonly FieldRule[] = [
  { field: "from", required: true, type: "string" },
  { field: "to", required: true, type: "string" }
];
const SEARCH_RULES: readonly FieldRule[] = [
  { field: "linked_type", required: true, type: "string", oneOf: REFERENCE_TYPES },
  { field: "reference", required: true, type: "string", maxLength: LINK_REFERENCE_MAX_LENGTH },
  { field: "cursor", type: "string", maxLength: 1024 }
];

function taskToWire(task: CaseTask): Body {
  return {
    id: task.taskId,
    case_id: task.caseId,
    title: task.title,
    assignee_subject: task.assigneeSubject,
    due_at: task.dueAt,
    required: task.required,
    status: task.status,
    created_by_subject: task.createdBySubject,
    created_at: task.createdAt,
    finished_by_subject: task.finishedBySubject,
    finished_at: task.finishedAt,
    cancel_reason: task.cancelReason
  };
}

function contactToWire(contact: CaseContact): Body {
  return {
    id: contact.contactId,
    case_id: contact.caseId,
    kind: contact.kind,
    method: contact.method,
    contacted_at: contact.contactedAt,
    note: contact.note,
    recorded_by_subject: contact.recordedBySubject,
    recorded_at: contact.recordedAt
  };
}

function linkToWire(link: CaseLink): Body {
  return {
    id: link.linkId,
    linked_type: link.linkedType,
    reference: link.reference,
    linked_case: link.linkedCase === null
      ? null
      : { case_type: link.linkedCase.caseType, status: link.linkedCase.status, summary: link.linkedCase.summary },
    added_by_subject: link.addedBySubject,
    added_at: link.addedAt
  };
}

function entryToWire(entry: CaseHistoryEntry): Body {
  return {
    id: entry.entryId,
    action: entry.action,
    at: entry.at,
    actor_subject: entry.actorSubject,
    before: entry.before,
    after: entry.after,
    text: entry.text,
    about: entry.about
  };
}

export function mountCaseWorkRoutes(app: Express, options: CaseRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;
  const tenant = "/api/v1/tenants/:tenantId";
  const base = `${tenant}/cases/:caseId`;
  const guard = (permission: Permission) => protect(verifier, permission, { tenantParam: "tenantId", onDenied: onAuthDenied });
  const handle = (work: (_req: Request, _res: Response) => Promise<void>): RequestHandler => (req, res, next) => {
    work(req, res).catch(next);
  };

  /** A change with a key. `made` is the status for something new; a repeat is 200. */
  const change = <T>(
    operation: string, made: 200 | 201, toBody: (_value: T) => Body,
    work: (_req: Request, _principal: Principal, _tenantId: string, _caseId: string) => (_key: CaseIdempotency) => Promise<CasePartOutcome<T>>
  ): RequestHandler => handle(async (req, res) => {
    const tenantId = req.params.tenantId as string;
    const caseId = caseIdOf(req);
    const run = work(req, reader(res), tenantId, caseId);
    const key = readIdempotency(req, res, operation, {
      tenant_id: tenantId, case_id: caseId, task_id: req.params.taskId ?? null, link_id: req.params.linkId ?? null, body: (req.body ?? {}) as Body
    });
    if (!key.ok) throw key.error;
    const result = await run(key.value);
    if (!result.ok) throw toApiError(result.error);
    res.status(result.replayed === true ? 200 : made).json(toBody(result.value));
  });

  const pageOf = <T>(
    toBody: (_item: T) => Body, read: (_principal: Principal, _query: AnnotationQuery) => Promise<CasePart<T> | null>
  ): RequestHandler => handle(async (req, res) => {
    const caseId = caseIdOf(req);
    const parsed = parseAnnotationQuery(req);
    if (Array.isArray(parsed)) throw validationError(parsed);
    const found = await read(reader(res), {
      tenantId: req.params.tenantId as string, caseId, ...parsed, correlationId: correlationIdOf(res) ?? null
    });
    if (found === null) throw caseNotFoundError();
    res.json({
      data: found.items.map(toBody),
      page: {
        limit: parsed.limit,
        next_cursor: found.nextCursor === null ? null : encodeAnnotationCursor(found.nextCursor),
        has_more: found.nextCursor !== null
      }
    });
  });

  app.get(`${base}/tasks`, ...guard("case.view"), pageOf(taskToWire, (who, query) => service.listTasks(who, query)));
  app.post(`${base}/tasks`, ...guard("case.update"), change("case.task_add", 201, taskToWire, (req, who, tenantId, caseId) => {
    const body = bodyOf(req, TASK_RULES);
    if (body.due_at != null && !isIsoTimestamp(body.due_at as string)) {
      throw validationError([{ field: "due_at", code: "invalid_format", message: "due_at must be an ISO-8601 UTC timestamp." }]);
    }
    return (key) => service.addTask(who, tenantId, caseId, {
      title: body.title as string,
      assigneeSubject: (body.assignee_subject as string | null | undefined) ?? null,
      dueAt: (body.due_at as string | null | undefined) ?? null,
      required: body.required as boolean
    }, key);
  }));
  // `case.view` only: the task's own person may finish it. The store decides.
  app.post(`${base}/tasks/:taskId/finish`, ...guard("case.view"), change("case.task_finish", 200, taskToWire, (req, who, tenantId, caseId) => {
    const taskId = idOf(req, "taskId");
    const body = bodyOf(req, FINISH_RULES);
    return (key) => service.finishTask(who, tenantId, caseId, taskId, {
      outcome: body.outcome as TaskOutcome, ...(body.reason == null ? {} : { reason: body.reason as string })
    }, key);
  }));

  app.get(`${base}/links`, ...guard("case.view"), pageOf(linkToWire, (who, query) => service.listLinks(who, query)));
  app.post(`${base}/links`, ...guard("case.update"), change("case.link_add", 201, linkToWire, (req, who, tenantId, caseId) => {
    const body = bodyOf(req, LINK_RULES);
    return (key) => service.addLink(who, tenantId, caseId, { linkedType: body.linked_type as LinkType, reference: body.reference as string }, key);
  }));
  app.post(`${base}/links/:linkId/remove`, ...guard("case.update"), change("case.link_remove", 200, (gone: { linkId: string }) => ({ id: gone.linkId }), (req, who, tenantId, caseId) => {
    const linkId = idOf(req, "linkId");
    bodyOf(req, []);
    return (key) => service.removeLink(who, tenantId, caseId, linkId, key);
  }));

  app.get(`${base}/contacts`, ...guard("case.view"), pageOf(contactToWire, (who, query) => service.listContacts(who, query)));
  app.post(`${base}/contacts`, ...guard("case.update"), change("case.contact_record", 201, contactToWire, (req, who, tenantId, caseId) => {
    const body = bodyOf(req, CONTACT_RULES);
    if (!isIsoTimestamp(body.contacted_at as string)) {
      throw validationError([{ field: "contacted_at", code: "invalid_format", message: "contacted_at must be an ISO-8601 UTC timestamp." }]);
    }
    return (key) => service.recordContact(who, tenantId, caseId, {
      kind: body.kind as ContactKind, method: body.method as string, contactedAt: body.contacted_at as string, note: body.note as string
    }, key);
  }));

  app.get(`${tenant}/case-summary`, ...guard("case.view"), handle(async (req, res) => {
    const query = req.query as Body;
    const errors = [...unknownKeys(query, ["from", "to"]), ...validateObject(query, SUMMARY_RULES)];
    for (const name of ["from", "to"]) {
      if (typeof query[name] === "string" && !isIsoTimestamp(query[name])) {
        errors.push({ field: name, code: "invalid_format", message: `${name} must be an ISO-8601 UTC timestamp.` });
      }
    }
    if (errors.length > 0) throw validationError(errors);
    const [from, to] = [query.from as string, query.to as string];
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days <= 0 || days > SUMMARY_MAX_DAYS) {
      throw validationError([{ field: "to", code: "out_of_range", message: `to must be after from, by at most ${SUMMARY_MAX_DAYS} days.` }]);
    }
    res.json({ from, to, ...(await service.summary(reader(res), { tenantId: req.params.tenantId as string, from, to })) });
  }));

  app.get(`${base}/timeline`, ...guard("case.view"), pageOf(entryToWire, (who, query) => service.listHistory(who, query)));

  // A POST so that references stay out of addresses and logs. It changes nothing.
  app.post(`${tenant}/case-search`, ...guard("case.view"), handle(async (req, res) => {
    const body = bodyOf(req, SEARCH_RULES);
    const reference = (body.reference as string).trim();
    const errors: ErrorDetail[] = [];
    const invalid = referenceError(reference);
    if (invalid !== null) errors.push({ field: "reference", code: "invalid", message: invalid.message });
    const cursor = body.cursor == null ? null : decodeCaseCursor(body.cursor as string);
    if (body.cursor != null && (cursor === null || cursorOrder(cursor) !== "newest")) {
      errors.push({ field: "cursor", code: "invalid", message: "cursor is not a valid page cursor." });
    }
    if (errors.length > 0) throw validationError(errors);

    const found = await service.list(reader(res), {
      tenantId: req.params.tenantId as string, limit: CASE_PAGE_LIMIT_DEFAULT, cursor,
      linkedTo: { type: body.linked_type as ReferenceType, reference }
    });
    const now = new Date().toISOString();
    res.json({
      data: found.cases.map((view) => toWire(view, now)),
      page: {
        limit: CASE_PAGE_LIMIT_DEFAULT,
        next_cursor: found.nextCursor === null ? null : encodeCaseCursor(found.nextCursor),
        has_more: found.nextCursor !== null
      }
    });
  }));
}
