// Case API (ticket B25a).
//
// Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md §5-§11 and
// docs/06-API/10-Internal_API_Catalog.md §6, and follows the boundary conventions
// of the audit route (B12): authorization before anything else, allowlisted query
// parameters and body fields, a bounded page, an error envelope, and a service
// seam so the boundary can be tested without a database.
//
// The route is mounted by `createApp` only when a case service is supplied — the
// same honest default as the audit route, because there is no identity provider
// or database wiring in the API yet (B08b).
//
// Authorization is applied twice, deliberately: `protect` guards the route with
// one static capability, and the store re-checks the state-dependent capability
// (a reopen needs `case.close`, not `case.update`) against the loaded case.

import type { Express, Request, RequestHandler, Response } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { Principal } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  ANNOTATION_PAGE_LIMIT_DEFAULT,
  ANNOTATION_PAGE_LIMIT_MAX,
  COMMENT_BODY_MAX_LENGTH,
  EVIDENCE_NOTE_MAX_LENGTH,
  EVIDENCE_REFERENCE_MAX_LENGTH,
  EVIDENCE_TITLE_MAX_LENGTH,
  decodeAnnotationCursor,
  encodeAnnotationCursor,
  type AddCaseCommentRequest,
  type AddCaseEvidenceRequest,
  type AnnotationCursor,
  type CaseComment,
  type CaseEvidence
} from "../domain/case-annotations.js";
import {
  CASE_PAGE_LIMIT_DEFAULT,
  CASE_PAGE_LIMIT_MAX,
  CASE_PRIORITIES,
  CASE_REASON_MAX_LENGTH,
  CASE_STATUSES,
  caseAgeMs,
  caseSlaState,
  decodeCaseCursor,
  encodeCaseCursor,
  isCaseStatus,
  isCaseType,
  type CaseCommand,
  type CaseCursor,
  type CaseIdempotency,
  type CaseQuery,
  type CaseReceipt,
  type CaseService,
  type CaseServiceError,
  type CaseStatus,
  type CaseView,
  type CreateCaseRequest
} from "../domain/case.js";
import {
  branchScopeDeniedError,
  caseEvidenceDuplicateError,
  caseNotFoundError,
  caseResolutionRequiredError,
  idempotencyKeyInvalidError,
  idempotencyKeyRequiredError,
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  permissionDeniedError,
  requestNotFoundError,
  tenantMismatchError,
  unprovisionedActorError,
  validationError,
  versionConflictError
} from "./errors.js";
import { correlationIdOf } from "./correlation.js";
import { ApiError } from "./errors.js";
import type { ErrorDetail } from "./errors.js";
import { requestFingerprint, validateIdempotencyKey } from "../domain/idempotency.js";
import { validateObject } from "./validation.js";
import type { FieldRule } from "./validation.js";

export interface CaseRoutesOptions {
  verifier: TokenVerifier;
  service: CaseService;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const QUERY_FIELDS = new Set(["limit", "cursor", "status", "case_type", "assignee_subject", "customer_reference", "branch_code"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANCH_CODE_MAX_LENGTH = 100;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function singleValue(
  source: Record<string, unknown>,
  name: string,
  details: ErrorDetail[]
): string | undefined {
  const raw = source[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") {
    details.push({ field: name, code: "invalid", message: `${name} must be supplied once, as a string.` });
    return undefined;
  }
  return raw;
}

/** Reject request bodies that carry fields the contract does not define. */
function unknownKeys(body: unknown, allowed: readonly string[]): ErrorDetail[] {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return [];
  const allowedSet = new Set(allowed);
  return Object.keys(body as Record<string, unknown>)
    .filter((key) => !allowedSet.has(key))
    .map((key) => ({ field: key, code: "unknown_field", message: `${key} is not a supported field.` }));
}

// ── Request parsing ──────────────────────────────────────────────────────────

interface ParsedList {
  query: CaseQuery;
  filters: Record<string, string>;
}

function parseListQuery(req: Request): ParsedList | ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!QUERY_FIELDS.has(key)) {
      details.push({ field: key, code: "unknown_parameter", message: `${key} is not a supported query parameter.` });
    }
  }

  const tenantId = req.params.tenantId as string;

  const limitRaw = singleValue(source, "limit", details);
  let limit = CASE_PAGE_LIMIT_DEFAULT;
  if (limitRaw !== undefined) {
    if (!/^\d{1,4}$/.test(limitRaw)) {
      details.push({ field: "limit", code: "invalid", message: "limit must be an integer." });
    } else {
      limit = Number(limitRaw);
      if (limit < 1 || limit > CASE_PAGE_LIMIT_MAX) {
        details.push({
          field: "limit",
          code: "out_of_range",
          message: `limit must be between 1 and ${CASE_PAGE_LIMIT_MAX}.`
        });
      }
    }
  }

  const statusRaw = singleValue(source, "status", details);
  let status: CaseStatus | undefined;
  if (statusRaw !== undefined) {
    if (!isCaseStatus(statusRaw)) {
      details.push({ field: "status", code: "not_allowed", message: "status is not a supported value." });
    } else {
      status = statusRaw;
    }
  }

  const caseType = singleValue(source, "case_type", details);
  if (caseType !== undefined && !isCaseType(caseType)) {
    details.push({ field: "case_type", code: "invalid_format", message: "case_type has an invalid format." });
  }

  const assigneeSubject = singleValue(source, "assignee_subject", details);
  if (assigneeSubject !== undefined && (assigneeSubject === "" || assigneeSubject.length > 200)) {
    details.push({
      field: "assignee_subject",
      code: "invalid",
      message: "assignee_subject must be 1-200 characters."
    });
  }

  const customerReference = singleValue(source, "customer_reference", details);
  if (customerReference !== undefined && (customerReference === "" || customerReference.length > 200)) {
    details.push({
      field: "customer_reference",
      code: "invalid",
      message: "customer_reference must be 1-200 characters."
    });
  }

  const branchCode = singleValue(source, "branch_code", details);
  if (branchCode !== undefined && (branchCode === "" || branchCode.length > BRANCH_CODE_MAX_LENGTH)) {
    details.push({ field: "branch_code", code: "invalid", message: `branch_code must be 1-${BRANCH_CODE_MAX_LENGTH} characters.` });
  }

  const cursorRaw = singleValue(source, "cursor", details);
  let cursor: CaseCursor | null = null;
  if (cursorRaw !== undefined) {
    cursor = decodeCaseCursor(cursorRaw);
    if (cursor === null) {
      details.push({ field: "cursor", code: "invalid", message: "cursor is not a valid page cursor." });
    }
  }

  if (details.length > 0) return details;

  return {
    query: {
      tenantId,
      limit,
      cursor,
      ...(status === undefined ? {} : { status }),
      ...(caseType === undefined ? {} : { caseType }),
      ...(assigneeSubject === undefined ? {} : { assigneeSubject }),
      ...(customerReference === undefined ? {} : { customerReference }),
      ...(branchCode === undefined ? {} : { branchCode })
    },
    filters: {
      ...(status === undefined ? {} : { status }),
      ...(caseType === undefined ? {} : { case_type: caseType }),
      ...(assigneeSubject === undefined ? {} : { assignee_subject: assigneeSubject }),
      ...(customerReference === undefined ? {} : { customer_reference: customerReference }),
      ...(branchCode === undefined ? {} : { branch_code: branchCode })
    }
  };
}

const CREATE_FIELDS = ["case_type", "summary", "priority", "customer_reference", "sla_due_at", "request_id", "branch_code"];

const CREATE_RULES: readonly FieldRule[] = [
  {
    field: "case_type",
    required: true,
    type: "string",
    pattern: /^[A-Z][A-Z0-9_]{1,63}$/,
    patternMessage: "case_type must be an uppercase code such as CUSTOMER_COMPLAINT."
  },
  { field: "summary", required: true, type: "string", maxLength: 2000 },
  { field: "priority", type: "string", oneOf: CASE_PRIORITIES },
  { field: "customer_reference", type: "string", maxLength: 200 },
  {
    field: "sla_due_at",
    type: "string",
    pattern: ISO_UTC,
    patternMessage: "sla_due_at must be an ISO-8601 UTC timestamp."
  },
  { field: "request_id", type: "string", pattern: UUID, patternMessage: "request_id must be a UUID." },
  { field: "branch_code", type: "string", maxLength: BRANCH_CODE_MAX_LENGTH }
];

function parseCreateBody(req: Request): CreateCaseRequest | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, CREATE_FIELDS), ...validateObject(body, CREATE_RULES)];
  if (errors.length > 0) return errors;

  const source = body as Record<string, unknown>;
  return {
    caseType: source.case_type as string,
    summary: source.summary as string,
    ...(source.priority === undefined ? {} : { priority: source.priority as CreateCaseRequest["priority"] }),
    ...(source.customer_reference === undefined ? {} : { customerReference: source.customer_reference as string }),
    ...(source.sla_due_at === undefined ? {} : { slaDueAt: source.sla_due_at as string }),
    ...(source.request_id === undefined ? {} : { requestId: source.request_id as string }),
    ...(source.branch_code === undefined ? {} : { branchCode: source.branch_code as string })
  };
}

type CommandKind = "assign" | "status" | "close" | "reopen" | "branch";

type ParsedCommand =
  | { type: "assign"; assigneeSubject: string; expectedVersion: number }
  | { type: "move_branch"; branchCode: string; reason: string; expectedVersion: number }
  | { type: "transition"; targetStatus: CaseStatus; expectedVersion: number; note?: string };

const COMMAND_FIELDS: Record<CommandKind, readonly string[]> = {
  assign: ["assignee_subject", "expected_version"],
  status: ["status", "expected_version", "note"],
  close: ["expected_version"],
  reopen: ["expected_version"],
  branch: ["branch_code", "reason", "expected_version"]
};

function parseCommandBody(req: Request, kind: CommandKind): ParsedCommand | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const rules: FieldRule[] = [];
  if (kind === "assign") {
    rules.push({ field: "assignee_subject", required: true, type: "string", maxLength: 200 });
  }
  if (kind === "branch") {
    rules.push({ field: "branch_code", required: true, type: "string", maxLength: BRANCH_CODE_MAX_LENGTH });
    rules.push({ field: "reason", required: true, type: "string", maxLength: CASE_REASON_MAX_LENGTH });
  }
  if (kind === "status") {
    rules.push({ field: "status", required: true, type: "string", oneOf: CASE_STATUSES });
    rules.push({ field: "note", type: "string", maxLength: 2000 });
  }
  rules.push({ field: "expected_version", required: true, type: "number" });

  const errors = [...unknownKeys(body, COMMAND_FIELDS[kind]), ...validateObject(body, rules)];
  if (errors.length > 0) return errors;

  const source = body as Record<string, unknown>;
  const expectedVersion = source.expected_version as number;
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
    return [
      { field: "expected_version", code: "invalid", message: "expected_version must be a non-negative integer." }
    ];
  }

  if (kind === "assign") {
    return { type: "assign", assigneeSubject: source.assignee_subject as string, expectedVersion };
  }

  if (kind === "branch") {
    if ((source.reason as string).trim() === "") {
      return [{ field: "reason", code: "required", message: "Say why the case is moving." }];
    }
    return {
      type: "move_branch",
      branchCode: source.branch_code as string,
      reason: (source.reason as string).trim(),
      expectedVersion
    };
  }

  const targetStatus: CaseStatus =
    kind === "close" ? "CLOSED" : kind === "reopen" ? "IN_PROGRESS" : (source.status as CaseStatus);

  return {
    type: "transition",
    targetStatus,
    expectedVersion,
    ...(source.note === undefined ? {} : { note: source.note as string })
  };
}

// ── Annotation parsing (B25b) ────────────────────────────────────────────────

const COMMENT_FIELDS = ["body"];
const COMMENT_RULES: readonly FieldRule[] = [
  { field: "body", required: true, type: "string", maxLength: COMMENT_BODY_MAX_LENGTH }
];

function parseCommentBody(req: Request): AddCaseCommentRequest | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, COMMENT_FIELDS), ...validateObject(body, COMMENT_RULES)];
  if (errors.length > 0) return errors;

  const source = body as Record<string, unknown>;
  return { body: source.body as string };
}

const EVIDENCE_FIELDS = ["document_reference", "document_version_id", "title", "note"];
const EVIDENCE_RULES: readonly FieldRule[] = [
  {
    field: "document_reference",
    type: "string",
    maxLength: EVIDENCE_REFERENCE_MAX_LENGTH
  },
  {
    field: "document_version_id",
    type: "string",
    pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  },
  { field: "title", required: true, type: "string", maxLength: EVIDENCE_TITLE_MAX_LENGTH },
  { field: "note", type: "string", maxLength: EVIDENCE_NOTE_MAX_LENGTH }
];

function parseEvidenceBody(req: Request): AddCaseEvidenceRequest | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, EVIDENCE_FIELDS), ...validateObject(body, EVIDENCE_RULES)];
  const source = body as Record<string, unknown>;
  const versionId = source.document_version_id ?? undefined;
  const reference = source.document_reference ?? undefined;
  if (versionId === undefined && reference === undefined) {
    errors.push({ field: "document_reference", code: "required", message: "Give a document_version_id or a document_reference." });
  } else if (versionId !== undefined && reference !== undefined) {
    errors.push({ field: "document_version_id", code: "not_both", message: "Give a document_version_id or a document_reference, not both." });
  }
  if (errors.length > 0) return errors;

  const document = versionId === undefined ? undefined : (versionId as string).toLowerCase();
  return {
    documentReference: document ?? (reference as string),
    ...(document === undefined ? {} : { documentVersionId: document }),
    title: source.title as string,
    ...(source.note === undefined ? {} : { note: source.note as string })
  };
}

const ANNOTATION_QUERY_FIELDS = new Set(["limit", "cursor"]);

interface ParsedAnnotationQuery {
  limit: number;
  cursor: AnnotationCursor | null;
}

function parseAnnotationQuery(req: Request): ParsedAnnotationQuery | ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!ANNOTATION_QUERY_FIELDS.has(key)) {
      details.push({
        field: key,
        code: "unknown_parameter",
        message: `${key} is not a supported query parameter.`
      });
    }
  }

  const limitRaw = singleValue(source, "limit", details);
  let limit = ANNOTATION_PAGE_LIMIT_DEFAULT;
  if (limitRaw !== undefined) {
    if (!/^\d{1,4}$/.test(limitRaw)) {
      details.push({ field: "limit", code: "invalid", message: "limit must be an integer." });
    } else {
      limit = Number(limitRaw);
      if (limit < 1 || limit > ANNOTATION_PAGE_LIMIT_MAX) {
        details.push({
          field: "limit",
          code: "out_of_range",
          message: `limit must be between 1 and ${ANNOTATION_PAGE_LIMIT_MAX}.`
        });
      }
    }
  }

  const cursorRaw = singleValue(source, "cursor", details);
  let cursor: AnnotationCursor | null = null;
  if (cursorRaw !== undefined) {
    cursor = decodeAnnotationCursor(cursorRaw);
    if (cursor === null) {
      details.push({ field: "cursor", code: "invalid", message: "cursor is not a valid page cursor." });
    }
  }

  if (details.length > 0) return details;
  return { limit, cursor };
}

// ── Idempotency ──────────────────────────────────────────────────────────────

type IdempotencyRead = { ok: true; value: CaseIdempotency; at: string } | { ok: false; error: ApiError };

/**
 * §6/§23: a keyed operation must carry a key, and the key is bounded.
 * §10: the fingerprint covers the tenant, the target and the payload, so a key
 * reused for a different case or a different body is a conflict (§9) rather than
 * a silent replay of the wrong effect.
 */
function readIdempotency(req: Request, res: Response, operation: string, payload: unknown): IdempotencyRead {
  const validated = validateIdempotencyKey(req.header("idempotency-key"));
  if (!validated.ok) {
    return {
      ok: false,
      error:
        validated.error.code === "idempotency_key_required"
          ? idempotencyKeyRequiredError()
          : idempotencyKeyInvalidError(validated.error.message)
    };
  }

  const at = new Date().toISOString();
  return {
    ok: true,
    at,
    value: {
      key: validated.key,
      operation,
      fingerprint: requestFingerprint(payload),
      at,
      correlationId: correlationIdOf(res) ?? null
    }
  };
}

// ── Wire mapping ─────────────────────────────────────────────────────────────

/**
 * Derived fields (`sla_state`, `age_ms`) are computed from a request-time clock
 * and are informational only (BANKOS-CASE-151); nothing is auto-escalated from
 * them.
 */
function toWire(view: CaseView, now: string): Record<string, unknown> {
  const s = view.state;
  return {
    id: s.caseId,
    tenant_id: s.tenantId,
    case_type: s.caseType,
    status: s.status,
    priority: s.priority,
    summary: s.summary,
    assignee_subject: s.assigneeSubject,
    customer_reference: s.customerReference,
    resolution_note: s.resolutionNote,
    linked_request_ids: view.linkedRequestIds,
    version: s.version,
    opened_at: s.openedAt,
    updated_at: s.updatedAt,
    sla_due_at: s.slaDueAt,
    sla_state: caseSlaState(s, now),
    age_ms: caseAgeMs(s, now),
    resolved_at: s.resolvedAt,
    closed_at: s.closedAt,
    kind: s.kind,
    restricted: s.restricted,
    branch_code: s.branchCode
  };
}

/** For a change to a case the caller cannot see. Never more than they already knew. */
function receiptToWire(receipt: CaseReceipt): Record<string, unknown> {
  return {
    id: receipt.caseId,
    ...(receipt.caseType === undefined ? {} : { case_type: receipt.caseType }),
    ...(receipt.openedAt === undefined ? {} : { opened_at: receipt.openedAt })
  };
}

function commentToWire(comment: CaseComment): Record<string, unknown> {
  return {
    id: comment.commentId,
    tenant_id: comment.tenantId,
    case_id: comment.caseId,
    visibility: comment.visibility,
    purpose: comment.purpose,
    body: comment.body,
    author_subject: comment.authorSubject,
    created_at: comment.createdAt
  };
}

function evidenceToWire(evidence: CaseEvidence): Record<string, unknown> {
  return {
    id: evidence.evidenceId,
    tenant_id: evidence.tenantId,
    case_id: evidence.caseId,
    document_reference: evidence.documentReference,
    document_id: evidence.documentId,
    document_version_id: evidence.documentVersionId,
    title: evidence.title,
    note: evidence.note,
    added_by_subject: evidence.addedBySubject,
    added_at: evidence.addedAt
  };
}

// ── Error mapping ────────────────────────────────────────────────────────────

function toApiError(error: CaseServiceError): ApiError {
  switch (error.code) {
    case "missing_permission":
      return permissionDeniedError();
    case "tenant_mismatch":
      return tenantMismatchError();
    case "out_of_scope_branch":
      return branchScopeDeniedError();
    case "not_found":
      return caseNotFoundError();
    case "version_conflict":
      return versionConflictError(error.message);
    case "invalid_transition":
      return invalidStateError(error.message);
    case "resolution_note_required":
      return caseResolutionRequiredError();
    case "assignee_required":
      return validationError([{ field: "assignee_subject", code: "required", message: error.message }]);
    case "unknown_actor":
      return unprovisionedActorError();
    case "unknown_assignee":
      return validationError([{ field: "assignee_subject", code: "unknown_staff", message: error.message }]);
    case "link_target_not_found":
      return requestNotFoundError();
    case "case_type_unknown":
      return new ApiError("BANKOS_CASE_TYPE_UNKNOWN", "validation", 400, error.message, [
        { field: "case_type", code: "unknown", message: error.message }
      ]);
    case "branch_required":
      return new ApiError("BANKOS_CASE_BRANCH_REQUIRED", "validation", 400, error.message, [
        { field: "branch_code", code: "required", message: error.message }
      ]);
    case "branch_not_allowed":
      return new ApiError("BANKOS_CASE_BRANCH_NOT_ALLOWED", "authorization", 403, error.message);
    case "branch_unknown":
      return validationError([{ field: "branch_code", code: "unknown", message: error.message }]);
    case "branch_unchanged":
      return validationError([{ field: "branch_code", code: "unchanged", message: error.message }]);
    case "reason_required":
      return validationError([{ field: "reason", code: "required", message: error.message }]);
    case "case_closed":
      return invalidStateError(error.message);
    case "comment_body_invalid":
      return validationError([{ field: "body", code: "invalid", message: error.message }]);
    case "evidence_reference_invalid":
      return validationError([
        { field: "document_reference", code: "invalid", message: error.message }
      ]);
    case "evidence_title_invalid":
      return validationError([{ field: "title", code: "invalid", message: error.message }]);
    case "evidence_note_invalid":
      return validationError([{ field: "note", code: "invalid", message: error.message }]);
    case "evidence_document_not_found":
      return new ApiError("BANKOS_DOCUMENT_NOT_FOUND", "not_found", 404, error.message);
    case "evidence_document_not_ready":
      return invalidStateError(error.message);
    case "evidence_link_denied":
      return permissionDeniedError("document.link");
    case "evidence_duplicate":
      return caseEvidenceDuplicateError();
    case "idempotency_conflict":
      return idempotencyKeyReusedError();
    case "idempotency_expired":
      return idempotencyRecordExpiredError();
    case "idempotency_in_progress":
    case "unknown_outcome":
      return invalidStateError(error.message);
    default:
      return invalidStateError(error.message);
  }
}

function requireCaseId(req: Request): string | null {
  const caseId = req.params.caseId;
  return typeof caseId === "string" && UUID.test(caseId) ? caseId : null;
}

const CASE_ID_INVALID: readonly ErrorDetail[] = [
  { field: "caseId", code: "invalid_format", message: "caseId must be a UUID." }
];

/** `protect` always sets one. Reads need it, because what is visible depends on who asks. */
function reader(res: Response): Principal {
  const principal = principalOf(res);
  if (principal === null) throw new Error("case route reached without a principal");
  return principal;
}

// ── Routes ───────────────────────────────────────────────────────────────────

export function mountCaseRoutes(app: Express, options: CaseRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;
  const base = "/api/v1/tenants/:tenantId/cases";

  const create: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseCreateBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const principal = principalOf(res);
      if (principal === null) throw new Error("case route reached without a principal");

      const tenantId = req.params.tenantId as string;
      const idem = readIdempotency(req, res, "case.create", { tenant_id: tenantId, body: req.body ?? {} });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const result = await service.create(principal, tenantId, parsed, idem.value);
      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }
      // A replay is the same effect, not a new one, so it is 200 rather than 201.
      res.status(result.replayed === true ? 200 : 201).json(
        result.view === null ? receiptToWire(result.receipt) : toWire(result.view, new Date().toISOString())
      );
    })().catch(next);
  };

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }
      const view = await service.get(reader(res), req.params.tenantId as string, caseId, correlationIdOf(res) ?? null);
      if (view === null) {
        next(caseNotFoundError());
        return;
      }
      res.json(toWire(view, new Date().toISOString()));
    })().catch(next);
  };

  const readList: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseListQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const page = await service.list(reader(res), parsed.query);
      const now = new Date().toISOString();
      res.json({
        data: page.cases.map((view) => toWire(view, now)),
        page: {
          limit: parsed.query.limit,
          next_cursor: page.nextCursor === null ? null : encodeCaseCursor(page.nextCursor),
          has_more: page.nextCursor !== null,
          filters: parsed.filters
        }
      });
    })().catch(next);
  };

  const command = (kind: CommandKind): RequestHandler => (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }
      const parsed = parseCommandBody(req, kind);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const principal = principalOf(res);
      if (principal === null) throw new Error("case route reached without a principal");

      const tenantId = req.params.tenantId as string;
      const idem = readIdempotency(req, res, `case.${kind}`, {
        tenant_id: tenantId,
        case_id: caseId,
        body: req.body ?? {}
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const now = idem.at;
      const filled: CaseCommand =
        parsed.type === "assign"
          ? {
              type: "assign",
              actor: principal.subject,
              assigneeSubject: parsed.assigneeSubject,
              expectedVersion: parsed.expectedVersion,
              at: now
            }
          : parsed.type === "move_branch"
            ? { ...parsed, actor: principal.subject, at: now }
            : {
              type: "transition",
              actor: principal.subject,
              targetStatus: parsed.targetStatus,
              expectedVersion: parsed.expectedVersion,
              at: now,
              ...(parsed.note === undefined ? {} : { note: parsed.note })
            };

      const result = await service.command(principal, tenantId, caseId, filled, idem.value);
      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }
      res.json(result.view === null ? receiptToWire(result.receipt) : toWire(result.view, new Date().toISOString()));
    })().catch(next);
  };

  const annotationKind = (kind: "comments" | "evidence"): RequestHandler => (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }

      const parsed = parseAnnotationQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const tenantId = req.params.tenantId as string;
      const query = { tenantId, caseId, limit: parsed.limit, cursor: parsed.cursor, correlationId: correlationIdOf(res) ?? null };

      if (kind === "comments") {
        const page = await service.listComments(reader(res), query);
        if (page === null) {
          next(caseNotFoundError());
          return;
        }
        res.json({
          data: page.comments.map(commentToWire),
          page: {
            limit: query.limit,
            next_cursor: page.nextCursor === null ? null : encodeAnnotationCursor(page.nextCursor),
            has_more: page.nextCursor !== null
          }
        });
        return;
      }

      const page = await service.listEvidence(reader(res), query);
      if (page === null) {
        next(caseNotFoundError());
        return;
      }
      res.json({
        data: page.evidence.map(evidenceToWire),
        page: {
          limit: query.limit,
          next_cursor: page.nextCursor === null ? null : encodeAnnotationCursor(page.nextCursor),
          has_more: page.nextCursor !== null
        }
      });
    })().catch(next);
  };

  const addComment: RequestHandler = (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }
      const parsed = parseCommentBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const principal = principalOf(res);
      if (principal === null) throw new Error("case route reached without a principal");

      const tenantId = req.params.tenantId as string;
      const idem = readIdempotency(req, res, "case.comment", {
        tenant_id: tenantId,
        case_id: caseId,
        body: req.body ?? {}
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const result = await service.addComment(principal, tenantId, caseId, parsed, idem.value);
      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }
      res.status(result.replayed === true ? 200 : 201).json(commentToWire(result.comment));
    })().catch(next);
  };

  const addEvidence: RequestHandler = (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }
      const parsed = parseEvidenceBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const principal = principalOf(res);
      if (principal === null) throw new Error("case route reached without a principal");

      const tenantId = req.params.tenantId as string;
      const idem = readIdempotency(req, res, "case.evidence", {
        tenant_id: tenantId,
        case_id: caseId,
        body: req.body ?? {}
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const result = await service.addEvidence(principal, tenantId, caseId, parsed, idem.value);
      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }
      res.status(result.replayed === true ? 200 : 201).json(evidenceToWire(result.evidence));
    })().catch(next);
  };

  app.post(base, ...protect(verifier, "case.create", { tenantParam: "tenantId", onDenied: onAuthDenied }), create);
  app.get(base, ...protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), readList);
  app.get(`${base}/:caseId`, ...protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), readOne);
  app.post(`${base}/:caseId/assign`, ...protect(verifier, "case.assign", { tenantParam: "tenantId", onDenied: onAuthDenied }), command("assign"));
  app.post(`${base}/:caseId/status`, ...protect(verifier, "case.update", { tenantParam: "tenantId", onDenied: onAuthDenied }), command("status"));
  app.post(`${base}/:caseId/close`, ...protect(verifier, "case.close", { tenantParam: "tenantId", onDenied: onAuthDenied }), command("close"));
  app.post(`${base}/:caseId/reopen`, ...protect(verifier, "case.close", { tenantParam: "tenantId", onDenied: onAuthDenied }), command("reopen"));
  app.post(`${base}/:caseId/branch`, ...protect(verifier, "case.assign", { tenantParam: "tenantId", onDenied: onAuthDenied }), command("branch"));
  app.get(`${base}/:caseId/comments`, ...protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), annotationKind("comments"));
  app.post(`${base}/:caseId/comments`, ...protect(verifier, "case.comment", { tenantParam: "tenantId", onDenied: onAuthDenied }), addComment);
  app.get(`${base}/:caseId/evidence`, ...protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), annotationKind("evidence"));
  app.post(`${base}/:caseId/evidence`, ...protect(verifier, "case.evidence", { tenantParam: "tenantId", onDenied: onAuthDenied }), addEvidence);
}
