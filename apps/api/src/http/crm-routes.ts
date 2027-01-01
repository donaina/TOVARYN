// The customer record, who looks after them, and notes (W5, CRM steps 1 and 2).
// Contract: schemas/openapi/mvp-read-and-status.openapi.json
//
// `protect` checks crm.view; everything about a customer also needs customer.read.
// The store checks both again, with the branch and the note's level.

import type { Express, Request, RequestHandler, Response } from "express";

import { protect, requirePermission } from "../auth/middleware.js";
import type { Permission } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import { encodeAnnotationCursor } from "../domain/case-annotations.js";
import { CODE } from "../domain/case-closing.js";
import type { CaseServiceError } from "../domain/case.js";
import {
  CRM_PAGE_LIMITS,
  CRM_REASON_MAX_LENGTH,
  CUSTOMER_NUMBER,
  NOTE_LEVELS,
  NOTE_TEXT_MAX_LENGTH,
  type CrmError,
  type CrmNote,
  type CrmOutcome,
  type CrmService,
  type CustomerRelationship,
  type NoteLevel,
  type PortfolioQuery
} from "../domain/crm.js";
import { parseAnnotationQuery, readIdempotency, reader, toApiError } from "./case-routes.js";
import { correlationIdOf } from "./correlation.js";
import { ApiError, permissionDeniedError, validationError } from "./errors.js";
import { unknownKeys, validateObject, type FieldRule } from "./validation.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PostgreSQL text cannot hold a null character. */
const STORABLE = { pattern: /^[^\0]*$/, patternMessage: "The text contains a character that cannot be stored." };

const NOTE_RULES: readonly FieldRule[] = [
  { field: "text", required: true, type: "string", maxLength: NOTE_TEXT_MAX_LENGTH, ...STORABLE },
  { field: "level", required: true, type: "string", oneOf: NOTE_LEVELS },
  { field: "category", type: "string", pattern: CODE },
  { field: "branch_code", type: "string", maxLength: 100, ...STORABLE }
];
const REASON: FieldRule = { field: "reason", required: true, type: "string", maxLength: CRM_REASON_MAX_LENGTH, ...STORABLE };
const WITHDRAW_RULES: readonly FieldRule[] = [REASON];
const ASSIGN_RULES: readonly FieldRule[] = [
  { field: "manager_subject", type: "string", maxLength: 255, ...STORABLE },
  { field: "branch_code", type: "string", maxLength: 100, ...STORABLE },
  REASON,
  { field: "expected_version", required: true, type: "number" }
];
const PORTFOLIO_FILTERS = ["manager_subject", "branch_code", "limit", "cursor"] as const;

export interface CrmRoutesOptions {
  verifier: TokenVerifier;
  service: CrmService;
  onAuthDenied?: (_reason: string) => void;
}

function bodyOf(req: Request, rules: readonly FieldRule[]): Record<string, unknown> {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, rules.map((rule) => rule.field)), ...validateObject(body, rules)];
  if (errors.length > 0) throw validationError(errors);
  return body as Record<string, unknown>;
}

function customerOf(req: Request): string {
  const raw = req.params.customerId;
  if (typeof raw === "string" && CUSTOMER_NUMBER.test(raw)) return raw;
  throw validationError([{ field: "customerId", code: "invalid_format", message: "customerId is not a customer number." }]);
}

function portfolioQuery(req: Request): PortfolioQuery {
  const errors = unknownKeys(req.query, PORTFOLIO_FILTERS);
  const filter = (field: (typeof PORTFOLIO_FILTERS)[number], ok: (_value: string) => boolean): string | null => {
    const value = req.query[field];
    if (value === undefined) return null;
    if (typeof value === "string" && ok(value)) return value;
    errors.push({ field, code: "invalid", message: `${field} is not valid.` });
    return null;
  };
  const name = (max: number) => (value: string) => value !== "" && value.length <= max && !value.includes("\0");
  const query = {
    managerSubject: filter("manager_subject", name(255)),
    branchCode: filter("branch_code", name(100)),
    limit: Number(filter("limit", (value) => /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= CRM_PAGE_LIMITS.max) ?? CRM_PAGE_LIMITS.standard),
    after: filter("cursor", (value) => UUID.test(value))
  };
  if (errors.length > 0) throw validationError(errors);
  return query;
}

function noteOf(req: Request): string {
  const raw = req.params.noteId;
  if (typeof raw === "string" && UUID.test(raw)) return raw.toLowerCase();
  throw validationError([{ field: "noteId", code: "invalid_format", message: "noteId must be a UUID." }]);
}

function crmApiError(error: CrmError | CaseServiceError): ApiError {
  const at = (field: string, code: string) => validationError([{ field, code, message: error.message }]);
  switch (error.code) {
    case "crm_permission":
      return permissionDeniedError();
    case "crm_text_invalid":
      return at("text", "invalid");
    case "crm_reason_invalid":
      return at("reason", "invalid");
    case "crm_category_required":
      return at("category", "required");
    case "crm_code_unknown":
      return new ApiError("BANKOS_CRM_CODE_UNKNOWN", "validation", 400, error.message, [{ field: "category", code: "unknown", message: error.message }]);
    case "crm_branch_required":
      return new ApiError("BANKOS_CRM_BRANCH_REQUIRED", "validation", 400, error.message, [{ field: "branch_code", code: "required", message: error.message }]);
    case "crm_branch_not_allowed":
      return new ApiError("BANKOS_CRM_BRANCH_NOT_ALLOWED", "authorization", 403, error.message);
    case "crm_branch_unknown":
      return new ApiError("BANKOS_CRM_CODE_UNKNOWN", "validation", 400, error.message, [{ field: "branch_code", code: "unknown", message: error.message }]);
    case "crm_manager_unknown":
      return at("manager_subject", "unknown_staff");
    case "crm_unchanged":
      return at("manager_subject", "unchanged");
    case "crm_customer_unknown":
      return new ApiError("BANKOS_CRM_CUSTOMER_UNKNOWN", "not_found", 404, error.message);
    case "crm_customer_unchecked":
      return new ApiError("BANKOS_CRM_CUSTOMER_UNCHECKED", "dependency_failure", 503, error.message);
    case "crm_note_not_found":
      return new ApiError("BANKOS_CRM_NOTE_NOT_FOUND", "not_found", 404, error.message);
    case "crm_already_final":
      return new ApiError("BANKOS_CRM_ALREADY_FINAL", "conflict", 409, error.message);
    default:
      return toApiError(error);
  }
}

function valueOf<T>(outcome: CrmOutcome<T>): T {
  if (!outcome.ok) throw crmApiError(outcome.error);
  return outcome.value;
}

function relationshipToWire(found: CustomerRelationship): Record<string, unknown> {
  return {
    customer_id: found.customerNumber,
    recorded: found.recorded,
    branch: found.branch,
    manager_subject: found.managerSubject,
    since: found.since,
    name: found.name,
    name_as_of: found.nameAsOf,
    version: found.version
  };
}

function noteToWire(note: CrmNote): Record<string, unknown> {
  return {
    id: note.noteId,
    customer_id: note.customerNumber,
    level: note.level,
    category: note.category,
    branch_code: note.branchCode,
    text: note.text,
    author_subject: note.authorSubject,
    created_at: note.createdAt,
    withdrawn_by_subject: note.withdrawnBySubject,
    withdrawn_at: note.withdrawnAt,
    withdraw_reason: note.withdrawReason
  };
}

export function mountCrmRoutes(app: Express, options: CrmRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;
  const tenant = "/api/v1/tenants/:tenantId";
  const customer = `${tenant}/customers/:customerId`;
  const tenantOf = (req: Request) => req.params.tenantId as string;
  const guard = (permission: Permission) => [
    ...protect(verifier, permission, { tenantParam: "tenantId", onDenied: onAuthDenied }),
    requirePermission("customer.read", { onDenied: onAuthDenied })
  ];
  const handle = (work: (_req: Request, _res: Response) => Promise<void>): RequestHandler => (req, res, next) => {
    work(req, res).catch(next);
  };
  const keyOf = (req: Request, res: Response, operation: string, target: Record<string, unknown>) => {
    const key = readIdempotency(req, res, operation, { tenant_id: tenantOf(req), ...target, body: (req.body ?? {}) as unknown });
    if (!key.ok) throw key.error;
    return key.value;
  };

  app.get(`${tenant}/crm-codes`, ...protect(verifier, "crm.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), handle(async (req, res) => {
    res.json({ codes: await service.codes(tenantOf(req)) });
  }));

  app.get(`${customer}/relationship`, ...guard("crm.view"), handle(async (req, res) => {
    const found = valueOf(await service.relationship(reader(res), tenantOf(req), customerOf(req), correlationIdOf(res) ?? null));
    res.json(relationshipToWire(found));
  }));

  app.post(`${customer}/relationship/assign`, ...guard("crm.assign"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const body = bodyOf(req, ASSIGN_RULES);
    const version = body.expected_version as number;
    // Null removes the relationship manager, so leaving it out must not do the same.
    if (body.manager_subject === undefined) {
      throw validationError([{ field: "manager_subject", code: "required", message: "manager_subject is required; send null for no relationship manager." }]);
    }
    if (!Number.isInteger(version) || version < 0 || version > 2_147_483_647) {
      throw validationError([{ field: "expected_version", code: "invalid", message: "expected_version must be a whole number, 0 or more." }]);
    }
    res.json(relationshipToWire(valueOf(await service.assignManager(reader(res), tenantOf(req), customerNumber, {
      managerSubject: body.manager_subject as string | null,
      branchCode: (body.branch_code as string | null | undefined) ?? null,
      reason: body.reason as string,
      expectedVersion: version
    }, keyOf(req, res, "crm.manager_assign", { customer_id: customerNumber })))));
  }));

  // A colleague's list also needs crm.assign, which the store checks.
  app.get(`${tenant}/portfolio`, ...guard("crm.view"), handle(async (req, res) => {
    const query = portfolioQuery(req);
    const found = valueOf(await service.portfolio(reader(res), tenantOf(req), query));
    res.json({
      data: found.customers.map(relationshipToWire),
      page: { limit: query.limit, next_cursor: found.next, has_more: found.next !== null }
    });
  }));

  app.get(`${customer}/notes`, ...guard("crm.view"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const page = parseAnnotationQuery(req, CRM_PAGE_LIMITS);
    if (Array.isArray(page)) throw validationError(page);
    const found = valueOf(await service.listNotes(reader(res), tenantOf(req), customerNumber, page));
    res.json({
      data: found.notes.map(noteToWire),
      page: {
        limit: page.limit,
        next_cursor: found.nextCursor === null ? null : encodeAnnotationCursor(found.nextCursor),
        has_more: found.nextCursor !== null
      }
    });
  }));

  app.post(`${customer}/notes`, ...guard("crm.record"), handle(async (req, res) => {
    const customerNumber = customerOf(req);
    const body = bodyOf(req, NOTE_RULES);
    const outcome = await service.addNote(reader(res), tenantOf(req), customerNumber, {
      text: body.text as string,
      level: body.level as NoteLevel,
      category: (body.category as string | null | undefined) ?? null,
      branchCode: (body.branch_code as string | null | undefined) ?? null
    }, keyOf(req, res, "crm.note_add", { customer_id: customerNumber }));
    const note = valueOf(outcome);
    res.status(outcome.ok && outcome.replayed === true ? 200 : 201).json(noteToWire(note));
  }));

  // A POST because each opening of a restricted note is recorded. It changes nothing else.
  app.post(`${tenant}/crm-notes/:noteId/open`, ...guard("crm.view"), handle(async (req, res) => {
    const noteId = noteOf(req);
    bodyOf(req, []);
    res.json(noteToWire(valueOf(await service.openNote(reader(res), tenantOf(req), noteId, correlationIdOf(res) ?? null))));
  }));

  // `crm.view` only: an author and a manager may both withdraw. The store decides.
  app.post(`${tenant}/crm-notes/:noteId/withdraw`, ...guard("crm.view"), handle(async (req, res) => {
    const noteId = noteOf(req);
    const body = bodyOf(req, WITHDRAW_RULES);
    const gone = valueOf(await service.withdrawNote(
      reader(res), tenantOf(req), noteId, body.reason as string, keyOf(req, res, "crm.note_withdraw", { note_id: noteId })
    ));
    res.json({ id: gone.noteId, withdrawn_at: gone.withdrawnAt });
  }));
}
