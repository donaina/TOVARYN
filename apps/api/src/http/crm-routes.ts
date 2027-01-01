// The customer record and notes (W5, CRM step 1).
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
  type NoteLevel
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
const WITHDRAW_RULES: readonly FieldRule[] = [
  { field: "reason", required: true, type: "string", maxLength: CRM_REASON_MAX_LENGTH, ...STORABLE }
];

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
    res.json({ customer_id: found.customerNumber, branch: found.branch, version: found.version });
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
