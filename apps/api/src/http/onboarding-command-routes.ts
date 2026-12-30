// Onboarding command routes (ticket B19).
//
// POST /api/v1/onboarding/clients
// POST /api/v1/onboarding/clients/{requestId}/withdraw
// POST /api/v1/onboarding/clients/{requestId}/assign
// POST /api/v1/onboarding/clients/{requestId}/reject
// POST /api/v1/onboarding/clients/{requestId}/approve
//
// Creation requires `request.create` and is guarded by `protect`. The route
// accepts onboarding client details, enforcing idempotency.
//
// The withdrawal contract deliberately declares no required permission: retracting
// your own undecided request is object-controlled. The route therefore authenticates,
// but does not add a capability. The domain's `withdraw` rule is the authorization:
// tenant scope, branch scope and "only the maker".
//
// Assignment requires `request.assign` and is guarded by `protect`. The domain
// re-checks tenant and branch scope.
//
// Rejection requires `workflow.approve` and is guarded by `protect`. The domain
// re-checks tenant and branch scope, and enforces maker-checker separation
// (the maker cannot decide their own request).
//
// Approval requires `workflow.approve` and is guarded by `protect`. The domain
// enforces maker-checker separation (the maker cannot approve their own request)
// and returns 202 with an OnboardingApprovalReceipt. Approval authorizes
// downstream execution but does not assert the core-banking write succeeded.
//
// All commands require an Idempotency-Key.
//
// The routes are boundaries only. They validate the allowlisted body and the
// Idempotency-Key, then hand a normalized command to RequestCommandService,
// which owns the transaction that couples the state change, evidence and key.

import type { Express, Request, RequestHandler } from "express";

import { authenticate, principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import { validateIdempotencyKey, requestFingerprint } from "../domain/idempotency.js";
import type { RequestCommandIdempotency } from "../domain/request-workflow.js";
import type { RequestCommandError, RequestCommandService } from "../persistence/request-command-service.js";
import { onboardingClientPayload } from "../domain/operation-execution.js";
import { correlationIdOf } from "./correlation.js";
import { workflowErrorToApiError, idempotencyKeyErrorToApiError } from "./domain-error-mapping.js";
import {
  ApiError,
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  tenantContextRequiredError,
  validationError
} from "./errors.js";
import type { ErrorDetail } from "./errors.js";
import { unknownKeys, validateObject } from "./validation.js";

export interface OnboardingCommandRoutesOptions {
  verifier: TokenVerifier;
  service: RequestCommandService;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CREATE_FIELDS = [
  "firstname",
  "lastname",
  "active",
  "officeId",
  "legalFormId",
  "dateFormat",
  "activationDate",
  "locale",
  "evidence_reference",
  "reason_code"
] as const;

interface CreateOnboardingClientBody {
  firstname: string;
  lastname: string;
  active: boolean;
  officeId: number;
  legalFormId: number;
  dateFormat: string;
  activationDate: string;
  locale: string;
  evidenceReference: string;
  reasonCode: string;
}

function parseCreateBody(req: Request): CreateOnboardingClientBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, CREATE_FIELDS),
    ...validateObject(body, [
      { field: "firstname", required: true, type: "string" },
      { field: "lastname", required: true, type: "string" },
      { field: "active", required: true, type: "boolean" },
      { field: "officeId", required: true, type: "number" },
      { field: "legalFormId", required: true, type: "number" },
      { field: "dateFormat", required: true, type: "string" },
      { field: "activationDate", required: true, type: "string" },
      { field: "locale", required: true, type: "string" },
      { field: "evidence_reference", required: true, type: "string" },
      { field: "reason_code", required: true, type: "string" }
    ])
  ];

  const source = body as Record<string, unknown>;

  const rawFirstname = source.firstname;
  if (typeof rawFirstname === "string" && rawFirstname.trim() === "") {
    details.push({
      field: "firstname",
      code: "invalid",
      message: "firstname cannot be blank."
    });
  }

  const rawLastname = source.lastname;
  if (typeof rawLastname === "string" && rawLastname.trim() === "") {
    details.push({
      field: "lastname",
      code: "invalid",
      message: "lastname cannot be blank."
    });
  }

  const rawActive = source.active;
  if (typeof rawActive !== "boolean") {
    details.push({
      field: "active",
      code: "invalid",
      message: "active must be a boolean."
    });
  }

  const rawOfficeId = source.officeId;
  if (typeof rawOfficeId === "number") {
    if (!Number.isInteger(rawOfficeId) || rawOfficeId < 1) {
      details.push({
        field: "officeId",
        code: "invalid",
        message: "officeId must be a positive integer."
      });
    }
  }

  const rawLegalFormId = source.legalFormId;
  if (typeof rawLegalFormId === "number") {
    if (!Number.isInteger(rawLegalFormId) || rawLegalFormId < 1) {
      details.push({
        field: "legalFormId",
        code: "invalid",
        message: "legalFormId must be a positive integer."
      });
    }
  }

  const rawDateFormat = source.dateFormat;
  if (typeof rawDateFormat === "string") {
    if (!/^(dd MM yyyy|dd-MM-yyyy|dd\/MM\/yyyy|MM-dd-yyyy|MM\/dd\/yyyy|yyyy-MM-dd)$/.test(rawDateFormat)) {
      details.push({
        field: "dateFormat",
        code: "invalid",
        message: "dateFormat must be one of: dd MM yyyy, dd-MM-yyyy, dd/MM/yyyy, MM-dd-yyyy, MM/dd/yyyy, yyyy-MM-dd."
      });
    }
  }

  const rawLocale = source.locale;
  if (typeof rawLocale === "string") {
    if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(rawLocale)) {
      details.push({
        field: "locale",
        code: "invalid",
        message: "locale must be a valid locale, e.g. en or en-GB."
      });
    }
  }

  const rawActivationDate = source.activationDate;
  if (typeof rawActivationDate === "string") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawActivationDate)) {
      details.push({
        field: "activationDate",
        code: "invalid",
        message: "activationDate must be a date in YYYY-MM-DD format."
      });
    }
  }

  const rawEvidenceReference = source.evidence_reference;
  if (typeof rawEvidenceReference === "string" && rawEvidenceReference.trim() === "") {
    details.push({
      field: "evidence_reference",
      code: "invalid",
      message: "evidence_reference cannot be blank."
    });
  }

  const rawReasonCode = source.reason_code;
  if (typeof rawReasonCode === "string" && rawReasonCode.trim() === "") {
    details.push({
      field: "reason_code",
      code: "invalid",
      message: "reason_code cannot be blank."
    });
  }

  if (details.length > 0) return details;

  return {
    firstname: (rawFirstname as string).trim(),
    lastname: (rawLastname as string).trim(),
    active: rawActive as boolean,
    officeId: rawOfficeId as number,
    legalFormId: rawLegalFormId as number,
    dateFormat: (rawDateFormat as string).trim(),
    activationDate: (rawActivationDate as string).trim(),
    locale: (rawLocale as string).trim(),
    evidenceReference: (rawEvidenceReference as string).trim(),
    reasonCode: (rawReasonCode as string).trim()
  };
}

const WITHDRAW_FIELDS = ["expected_version", "reason"] as const;

interface WithdrawBody {
  expectedVersion: number;
  reason?: string;
}

const ASSIGN_FIELDS = ["expected_version", "assignee_subject"] as const;

interface AssignBody {
  expectedVersion: number;
  assigneeSubject: string;
}

const REJECT_FIELDS = ["expected_version", "decision_note"] as const;

interface RejectBody {
  expectedVersion: number;
  decisionNote: string;
}

const APPROVE_FIELDS = ["expected_version", "decision_note"] as const;

interface ApproveBody {
  expectedVersion: number;
  decisionNote: string;
}

type IdempotencyRead =
  | { ok: true; value: RequestCommandIdempotency }
  | { ok: false; error: ApiError };

function readIdempotency(req: Request, operation: string, payload: unknown): IdempotencyRead {
  const validated = validateIdempotencyKey(req.header("idempotency-key"));
  if (!validated.ok) return { ok: false, error: idempotencyKeyErrorToApiError(validated.error) };

  return {
    ok: true,
    value: {
      key: validated.key,
      operation,
      fingerprint: requestFingerprint(payload),
      at: new Date().toISOString()
    }
  };
}

function toApiError(error: RequestCommandError): ApiError {
  if (error.kind === "workflow") return workflowErrorToApiError(error.error);

  switch (error.outcome) {
    case "conflict":
      return idempotencyKeyReusedError();
    case "expired":
      return idempotencyRecordExpiredError();
    case "in_progress":
      return invalidStateError("A request with this Idempotency-Key is still in progress.");
    case "unknown_outcome":
      return invalidStateError(
        "The original request's outcome is unknown; resolve it by enquiry before retrying."
      );
  }
}

export function mountOnboardingCommandRoutes(app: Express, options: OnboardingCommandRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;

  const withdraw: RequestHandler = (req, res, next) => {
    void (async () => {
      const requestId = req.params.requestId;
      if (typeof requestId !== "string" || !UUID.test(requestId)) {
        next(
          validationError([
            { field: "requestId", code: "invalid_format", message: "requestId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("onboarding command route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseWithdrawBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "request.withdraw", {
        tenant_id: principal.tenantId,
        request_id: requestId,
        expected_version: parsed.expectedVersion,
        reason: parsed.reason ?? null
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.withdraw(
        principal,
        principal.tenantId,
        requestId,
        {
          requestType: "ONBOARDING_CLIENT",
          expectedVersion: parsed.expectedVersion,
          ...(parsed.reason === undefined ? {} : { reason: parsed.reason }),
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(200).json({
        request_id: result.state.requestId,
        status: "CANCELLED",
        request_version: result.state.version,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  const assign: RequestHandler = (req, res, next) => {
    void (async () => {
      const requestId = req.params.requestId;
      if (typeof requestId !== "string" || !UUID.test(requestId)) {
        next(
          validationError([
            { field: "requestId", code: "invalid_format", message: "requestId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("onboarding command route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseAssignBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "request.assign", {
        tenant_id: principal.tenantId,
        request_id: requestId,
        expected_version: parsed.expectedVersion,
        assignee_subject: parsed.assigneeSubject
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.assign(
        principal,
        principal.tenantId,
        requestId,
        {
          requestType: "ONBOARDING_CLIENT",
          expectedVersion: parsed.expectedVersion,
          assigneeSubject: parsed.assigneeSubject,
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(200).json({
        request_id: result.state.requestId,
        status: result.state.status,
        request_version: result.state.version,
        assignee_subject: result.state.assigneeSubject,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  const reject: RequestHandler = (req, res, next) => {
    void (async () => {
      const requestId = req.params.requestId;
      if (typeof requestId !== "string" || !UUID.test(requestId)) {
        next(
          validationError([
            { field: "requestId", code: "invalid_format", message: "requestId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("onboarding command route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseRejectBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "request.reject", {
        tenant_id: principal.tenantId,
        request_id: requestId,
        expected_version: parsed.expectedVersion,
        decision_note: parsed.decisionNote
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.reject(
        principal,
        principal.tenantId,
        requestId,
        {
          requestType: "ONBOARDING_CLIENT",
          expectedVersion: parsed.expectedVersion,
          decisionNote: parsed.decisionNote,
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(200).json({
        request_id: result.state.requestId,
        status: "REJECTED",
        request_version: result.state.version,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  const approve: RequestHandler = (req, res, next) => {
    void (async () => {
      const requestId = req.params.requestId;
      if (typeof requestId !== "string" || !UUID.test(requestId)) {
        next(
          validationError([
            { field: "requestId", code: "invalid_format", message: "requestId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("onboarding command route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseApproveBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "request.approve", {
        tenant_id: principal.tenantId,
        request_id: requestId,
        expected_version: parsed.expectedVersion,
        decision_note: parsed.decisionNote
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.approve(
        principal,
        principal.tenantId,
        requestId,
        {
          requestType: "ONBOARDING_CLIENT",
          expectedVersion: parsed.expectedVersion,
          decisionNote: parsed.decisionNote,
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      if (result.operationId === undefined) {
        // Unreachable through this route: it only creates executable request
        // types. Never report a request id as an operation id (issue #126).
        next(new Error("approved request has no operation"));
        return;
      }

      res.status(202).json({
        request_id: result.state.requestId,
        operation_id: result.operationId,
        status: "PENDING",
        request_version: result.state.version,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  const create: RequestHandler = (req, res, next) => {
    (async () => {
      const principal = principalOf(res);
      if (principal === null) throw new Error("onboarding command route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseCreateBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "request.create", {
        tenant_id: principal.tenantId,
        firstname: parsed.firstname,
        lastname: parsed.lastname,
        active: parsed.active,
        office_id: parsed.officeId,
        legal_form_id: parsed.legalFormId,
        date_format: parsed.dateFormat,
        activation_date: parsed.activationDate,
        locale: parsed.locale,
        evidence_reference: parsed.evidenceReference,
        reason_code: parsed.reasonCode
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.create(
        principal,
        principal.tenantId,
        {
          // No CBA client exists yet; the execution worker links it on success.
          customerId: null,
          newPhone: null,
          commandPayload: onboardingClientPayload({
            firstname: parsed.firstname,
            lastname: parsed.lastname,
            active: parsed.active,
            officeId: parsed.officeId,
            legalFormId: parsed.legalFormId,
            dateFormat: parsed.dateFormat,
            activationDate: parsed.activationDate,
            locale: parsed.locale
          }),
          reasonCode: parsed.reasonCode,
          evidenceReference: parsed.evidenceReference,
          requestType: "ONBOARDING_CLIENT",
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(result.replayed === true ? 200 : 201).json({
        request_id: result.state.requestId,
        status: "PENDING_APPROVAL",
        created_at: result.state.createdAt,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  // Creation requires request.create capability and is scoped by tenant and branch.
  app.post(
    "/api/v1/onboarding/clients",
    ...protect(verifier, "request.create", { onDenied: onAuthDenied }),
    create
  );

  // No `protect`: withdrawal has no static permission by contract. Authentication
  // is still mandatory, and the domain re-checks tenant, branch and maker.
  app.post("/api/v1/onboarding/clients/:requestId/withdraw", authenticate(verifier), withdraw);

  // Assignment requires request.assign capability.
  app.post(
    "/api/v1/onboarding/clients/:requestId/assign",
    ...protect(verifier, "request.assign", { onDenied: onAuthDenied }),
    assign
  );

  // Rejection requires workflow.approve capability and enforces checker != maker.
  app.post(
    "/api/v1/onboarding/clients/:requestId/reject",
    ...protect(verifier, "workflow.approve", { onDenied: onAuthDenied }),
    reject
  );

  // Approval requires workflow.approve capability and enforces checker != maker.
  // 202 Accepted: approval authorizes downstream execution but does not assert
  // the core-banking write has already succeeded.
  app.post(
    "/api/v1/onboarding/clients/:requestId/approve",
    ...protect(verifier, "workflow.approve", { onDenied: onAuthDenied }),
    approve
  );
}

function parseWithdrawBody(req: Request): WithdrawBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, WITHDRAW_FIELDS),
    ...validateObject(body, [
      { field: "expected_version", required: true, type: "number" },
      { field: "reason", type: "string", maxLength: 500 }
    ])
  ];

  const source = body as Record<string, unknown>;
  if (source.reason === null) {
    details.push({ field: "reason", code: "must_be_string", message: "reason must be a string." });
  }

  const expectedVersion = source.expected_version;
  if (typeof expectedVersion === "number") {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      details.push({
        field: "expected_version",
        code: "invalid",
        message: "expected_version must be a non-negative integer."
      });
    }
  }

  if (details.length > 0) return details;

  const rawReason = source.reason;
  const reason =
    typeof rawReason === "string" && rawReason.trim() !== "" ? rawReason.trim() : undefined;

  return {
    expectedVersion: expectedVersion as number,
    ...(reason === undefined ? {} : { reason })
  };
}

function parseAssignBody(req: Request): AssignBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, ASSIGN_FIELDS),
    ...validateObject(body, [
      { field: "expected_version", required: true, type: "number" },
      { field: "assignee_subject", required: true, type: "string", maxLength: 200 }
    ])
  ];

  const source = body as Record<string, unknown>;
  const rawSubject = source.assignee_subject;
  if (typeof rawSubject === "string" && rawSubject.trim() === "") {
    details.push({
      field: "assignee_subject",
      code: "invalid",
      message: "assignee_subject cannot be blank."
    });
  }

  const expectedVersion = source.expected_version;
  if (typeof expectedVersion === "number") {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      details.push({
        field: "expected_version",
        code: "invalid",
        message: "expected_version must be a non-negative integer."
      });
    }
  }

  if (details.length > 0) return details;

  return {
    expectedVersion: expectedVersion as number,
    assigneeSubject: (rawSubject as string).trim()
  };
}

function parseRejectBody(req: Request): RejectBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, REJECT_FIELDS),
    ...validateObject(body, [
      { field: "expected_version", required: true, type: "number" },
      { field: "decision_note", required: true, type: "string", maxLength: 1000 }
    ])
  ];

  const source = body as Record<string, unknown>;
  const rawNote = source.decision_note;
  if (typeof rawNote === "string" && rawNote.trim() === "") {
    details.push({
      field: "decision_note",
      code: "invalid",
      message: "decision_note cannot be blank."
    });
  }

  const expectedVersion = source.expected_version;
  if (typeof expectedVersion === "number") {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      details.push({
        field: "expected_version",
        code: "invalid",
        message: "expected_version must be a non-negative integer."
      });
    }
  }

  if (details.length > 0) return details;

  return {
    expectedVersion: expectedVersion as number,
    decisionNote: (rawNote as string).trim()
  };
}

function parseApproveBody(req: Request): ApproveBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, APPROVE_FIELDS),
    ...validateObject(body, [
      { field: "expected_version", required: true, type: "number" },
      { field: "decision_note", required: true, type: "string", maxLength: 1000 }
    ])
  ];

  const source = body as Record<string, unknown>;
  const rawNote = source.decision_note;
  if (typeof rawNote === "string" && rawNote.trim() === "") {
    details.push({
      field: "decision_note",
      code: "invalid",
      message: "decision_note cannot be blank."
    });
  }

  const expectedVersion = source.expected_version;
  if (typeof expectedVersion === "number") {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      details.push({
        field: "expected_version",
        code: "invalid",
        message: "expected_version must be a non-negative integer."
      });
    }
  }

  if (details.length > 0) return details;

  return {
    expectedVersion: expectedVersion as number,
    decisionNote: (rawNote as string).trim()
  };
}
