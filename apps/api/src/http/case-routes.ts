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

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  CASE_PAGE_LIMIT_DEFAULT,
  CASE_PAGE_LIMIT_MAX,
  CASE_PRIORITIES,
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
  type CaseService,
  type CaseServiceError,
  type CaseStatus,
  type CaseView,
  type CreateCaseRequest
} from "../domain/case.js";
import {
  branchScopeDeniedError,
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
import type { ApiError, ErrorDetail } from "./errors.js";
import { requestFingerprint, validateIdempotencyKey } from "../domain/idempotency.js";
import { validateObject } from "./validation.js";
import type { FieldRule } from "./validation.js";

export interface CaseRoutesOptions {
  verifier: TokenVerifier;
  service: CaseService;
}

const QUERY_FIELDS = new Set(["limit", "cursor", "status", "case_type", "assignee_subject"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
      ...(assigneeSubject === undefined ? {} : { assigneeSubject })
    },
    filters: {
      ...(status === undefined ? {} : { status }),
      ...(caseType === undefined ? {} : { case_type: caseType }),
      ...(assigneeSubject === undefined ? {} : { assignee_subject: assigneeSubject })
    }
  };
}

const CREATE_FIELDS = ["case_type", "summary", "priority", "customer_reference", "sla_due_at", "request_id"];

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
  { field: "request_id", type: "string", pattern: UUID, patternMessage: "request_id must be a UUID." }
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
    ...(source.request_id === undefined ? {} : { requestId: source.request_id as string })
  };
}

type CommandKind = "assign" | "status" | "close" | "reopen";

type ParsedCommand =
  | { type: "assign"; assigneeSubject: string; expectedVersion: number }
  | { type: "transition"; targetStatus: CaseStatus; expectedVersion: number; note?: string };

const COMMAND_FIELDS: Record<CommandKind, readonly string[]> = {
  assign: ["assignee_subject", "expected_version"],
  status: ["status", "expected_version", "note"],
  close: ["expected_version"],
  reopen: ["expected_version"]
};

function parseCommandBody(req: Request, kind: CommandKind): ParsedCommand | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const rules: FieldRule[] = [];
  if (kind === "assign") {
    rules.push({ field: "assignee_subject", required: true, type: "string", maxLength: 200 });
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

  const targetStatus: CaseStatus =
    kind === "close" ? "CLOSED" : kind === "reopen" ? "IN_PROGRESS" : (source.status as CaseStatus);

  return {
    type: "transition",
    targetStatus,
    expectedVersion,
    ...(source.note === undefined ? {} : { note: source.note as string })
  };
}

// ── Idempotency ──────────────────────────────────────────────────────────────

type IdempotencyRead = { ok: true; value: CaseIdempotency; at: string } | { ok: false; error: ApiError };

/**
 * §6/§23: a keyed operation must carry a key, and the key is bounded.
 * §10: the fingerprint covers the tenant, the target and the payload, so a key
 * reused for a different case or a different body is a conflict (§9) rather than
 * a silent replay of the wrong effect.
 */
function readIdempotency(req: Request, operation: string, payload: unknown): IdempotencyRead {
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
      at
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
    closed_at: s.closedAt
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
    case "link_target_not_found":
      return requestNotFoundError();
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

// ── Routes ───────────────────────────────────────────────────────────────────

export function mountCaseRoutes(app: Express, options: CaseRoutesOptions): void {
  const { verifier, service } = options;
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
      const idem = readIdempotency(req, "case.create", { tenant_id: tenantId, body: req.body ?? {} });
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
      res.status(result.replayed === true ? 200 : 201).json(toWire(result.view, new Date().toISOString()));
    })().catch(next);
  };

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const caseId = requireCaseId(req);
      if (caseId === null) {
        next(validationError([...CASE_ID_INVALID]));
        return;
      }
      const view = await service.get(req.params.tenantId as string, caseId);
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
      const page = await service.list(parsed.query);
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
      const idem = readIdempotency(req, `case.${kind}`, {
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
      res.json(toWire(result.view, new Date().toISOString()));
    })().catch(next);
  };

  app.post(base, ...protect(verifier, "case.create", { tenantParam: "tenantId" }), create);
  app.get(base, ...protect(verifier, "case.view", { tenantParam: "tenantId" }), readList);
  app.get(`${base}/:caseId`, ...protect(verifier, "case.view", { tenantParam: "tenantId" }), readOne);
  app.post(`${base}/:caseId/assign`, ...protect(verifier, "case.assign", { tenantParam: "tenantId" }), command("assign"));
  app.post(`${base}/:caseId/status`, ...protect(verifier, "case.update", { tenantParam: "tenantId" }), command("status"));
  app.post(`${base}/:caseId/close`, ...protect(verifier, "case.close", { tenantParam: "tenantId" }), command("close"));
  app.post(`${base}/:caseId/reopen`, ...protect(verifier, "case.close", { tenantParam: "tenantId" }), command("reopen"));
}
