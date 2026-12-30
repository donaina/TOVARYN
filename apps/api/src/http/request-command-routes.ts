// Request command routes (tickets B04a.2 maker withdrawal, B04a.3 assignment, B04a.4 rejection, B04a.5 creation, B15 approval).
//
// POST /api/v1/customers/{customerId}/phone-change-requests
// POST /api/v1/phone-change-requests/{requestId}/withdraw
// POST /api/v1/phone-change-requests/{requestId}/assign
// POST /api/v1/phone-change-requests/{requestId}/reject
// POST /api/v1/phone-change-requests/{requestId}/approve
//
// Creation requires `request.create` and is guarded by `protect`. The route
// accepts customerId and phone change details, enforcing idempotency.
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
// and returns 202 with a PhoneChangeApprovalReceipt. Approval authorizes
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

export interface RequestCommandRoutesOptions {
  verifier: TokenVerifier;
  service: RequestCommandService;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CREATE_FIELDS = ["new_phone", "reason_code", "evidence_reference"] as const;

interface CreatePhoneChangeRequestBody {
  newPhone: string;
  reasonCode: string;
  evidenceReference: string;
}

function parseCreateBody(req: Request): CreatePhoneChangeRequestBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, CREATE_FIELDS),
    ...validateObject(body, [
      { field: "new_phone", required: true, type: "string" },
      { field: "reason_code", required: true, type: "string" },
      { field: "evidence_reference", required: true, type: "string" }
    ])
  ];

  const source = body as Record<string, unknown>;

  const rawPhone = source.new_phone;
  if (typeof rawPhone === "string") {
    const trimmed = rawPhone.trim();
    if (trimmed.length < 5 || trimmed.length > 32) {
      details.push({
        field: "new_phone",
        code: "invalid",
        message: "new_phone must be between 5 and 32 characters."
      });
    }
  }

  const rawReason = source.reason_code;
  if (typeof rawReason === "string" && rawReason.trim() === "") {
    details.push({
      field: "reason_code",
      code: "invalid",
      message: "reason_code cannot be blank."
    });
  }

  const rawEvidence = source.evidence_reference;
  if (typeof rawEvidence === "string" && rawEvidence.trim() === "") {
    details.push({
      field: "evidence_reference",
      code: "invalid",
      message: "evidence_reference cannot be blank."
    });
  }

  if (details.length > 0) return details;

  return {
    newPhone: (rawPhone as string).trim(),
    reasonCode: (rawReason as string).trim(),
    evidenceReference: (rawEvidence as string).trim()
  };
}
const WITHDRAW_FIELDS = ["expected_version", "reason"] as const;

interface WithdrawBody {
  expectedVersion: number;
  reason?: string;
}

type IdempotencyRead =
  | { ok: true; value: RequestCommandIdempotency }
  | { ok: false; error: ApiError };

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

  // Trim only for the optional human reason. The domain also trims before
  // storage, so the fingerprint and the stored note describe the same command.
  const rawReason = source.reason;
  const reason =
    typeof rawReason === "string" && rawReason.trim() !== "" ? rawReason.trim() : undefined;

  return {
    expectedVersion: expectedVersion as number,
    ...(reason === undefined ? {} : { reason })
  };
}

const ASSIGN_FIELDS = ["expected_version", "assignee_subject"] as const;

interface AssignBody {
  expectedVersion: number;
  assigneeSubject: string;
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

const REJECT_FIELDS = ["expected_version", "decision_note"] as const;

interface RejectBody {
  expectedVersion: number;
  decisionNote: string;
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

const APPROVE_FIELDS = ["expected_version", "decision_note"] as const;

interface ApproveBody {
  expectedVersion: number;
  decisionNote: string;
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

/**
 * §6/§23: a keyed operation must carry a key. §10: the fingerprint covers the
 * tenant, target and normalized payload, so a key reused for a different request
 * or body is a conflict, not a silent replay of the wrong effect.
 */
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

export function mountRequestCommandRoutes(app: Express, options: RequestCommandRoutesOptions): void {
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
      if (principal === null) throw new Error("request command route reached without a principal");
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
          requestType: "PHONE_CHANGE",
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
        // The command only succeeds by moving the request to CANCELLED; the
        // service also refuses a replay whose state is not CANCELLED.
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
      if (principal === null) throw new Error("request command route reached without a principal");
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
          requestType: "PHONE_CHANGE",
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
      if (principal === null) throw new Error("request command route reached without a principal");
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
          requestType: "PHONE_CHANGE",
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
      if (principal === null) throw new Error("request command route reached without a principal");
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
          requestType: "PHONE_CHANGE",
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
      const customerId = req.params.customerId?.trim();
      if (!customerId) {
        next(
          validationError([
            { field: "customerId", code: "required", message: "customerId is required." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("request command route reached without a principal");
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
        customer_id: customerId,
        new_phone: parsed.newPhone,
        reason_code: parsed.reasonCode,
        evidence_reference: parsed.evidenceReference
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
          customerId,
          newPhone: parsed.newPhone,
          reasonCode: parsed.reasonCode,
          evidenceReference: parsed.evidenceReference,
          requestType: "PHONE_CHANGE",
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(201).json({
        request_id: result.state.requestId,
        status: "PENDING_APPROVAL",
        created_at: result.state.createdAt,
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  // Creation requires request.create capability and is scoped by tenant and branch.
  app.post(
    "/api/v1/customers/:customerId/phone-change-requests",
    ...protect(verifier, "request.create", { onDenied: onAuthDenied }),
    create
  );

  // No `protect`: withdrawal has no static permission by contract. Authentication
  // is still mandatory, and the domain re-checks tenant, branch and maker.
  app.post("/api/v1/phone-change-requests/:requestId/withdraw", authenticate(verifier), withdraw);

  // Assignment requires request.assign capability.
  app.post(
    "/api/v1/phone-change-requests/:requestId/assign",
    ...protect(verifier, "request.assign", { onDenied: onAuthDenied }),
    assign
  );

  // Rejection requires workflow.approve capability and enforces checker != maker.
  app.post(
    "/api/v1/phone-change-requests/:requestId/reject",
    ...protect(verifier, "workflow.approve", { onDenied: onAuthDenied }),
    reject
  );

  // Approval requires workflow.approve capability and enforces checker != maker.
  // 202 Accepted: approval authorizes downstream execution but does not assert
  // the core-banking write has already succeeded.
  app.post(
    "/api/v1/phone-change-requests/:requestId/approve",
    ...protect(verifier, "workflow.approve", { onDenied: onAuthDenied }),
    approve
  );
}
