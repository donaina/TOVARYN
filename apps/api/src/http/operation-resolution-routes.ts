// Operator resolution routes (ticket B17).
//
// POST /api/v1/operations/:operationId/enquire
// POST /api/v1/operations/:operationId/resolve
//
// Grounded in the operator-resolution contract: an operation left in UNKNOWN
// status after a core-banking write timed out can be enquired into (recording
// the operator's findings without changing the outcome) and resolved (SUCCEEDED
// or FAILED, with evidence and a decision note). Both require an Idempotency-Key
// and are guarded by a dedicated capability. The domain re-checks dual control:
// the resolver must not be the operation's initiator or its maker.
//
// The routes are boundaries only: they validate the allowlisted body and the
// Idempotency-Key, then hand a normalized command to OperationResolutionService,
// which owns the transaction that couples the state change, audit evidence,
// outbox event and idempotency record.
//
// A timeout after a write is UNKNOWN until resolved by operator enquiry or
// operator evidence. These routes never replay the write and never retry it
// blindly — they only record what an operator determined from independent
// evidence.

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import { validateIdempotencyKey, requestFingerprint } from "../domain/idempotency.js";
import type { OperationResolutionService } from "../persistence/operation-resolution-service.js";
import { correlationIdOf } from "./correlation.js";
import { idempotencyKeyErrorToApiError, resolutionErrorToApiError } from "./domain-error-mapping.js";
import {
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  tenantContextRequiredError,
  validationError
} from "./errors.js";
import type { ErrorDetail } from "./errors.js";
import { unknownKeys, validateObject } from "./validation.js";

export interface OperationResolutionRoutesOptions {
  verifier: TokenVerifier;
  service: OperationResolutionService;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESOLUTIONS = ["SUCCEEDED", "FAILED"] as const;

const ENQUIRE_FIELDS = ["evidence_reference", "note"] as const;

interface EnquireBody {
  evidenceReference: string;
  note?: string;
}

function parseEnquireBody(req: Request): EnquireBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, ENQUIRE_FIELDS),
    ...validateObject(body, [
      { field: "evidence_reference", required: true, type: "string" },
      { field: "note", type: "string" }
    ])
  ];

  const source = body as Record<string, unknown>;
  const rawEvidence = source.evidence_reference;
  if (typeof rawEvidence === "string" && rawEvidence.trim() === "") {
    details.push({
      field: "evidence_reference",
      code: "invalid",
      message: "evidence_reference cannot be blank."
    });
  }
  const rawNote = source.note;
  if (typeof rawNote === "string" && rawNote.trim() === "") {
    details.push({
      field: "note",
      code: "invalid",
      message: "note cannot be blank."
    });
  }

  if (details.length > 0) return details;

  return {
    evidenceReference: (rawEvidence as string).trim(),
    ...(typeof rawNote === "string" && rawNote.trim() !== "" ? { note: rawNote.trim() } : {})
  };
}

const RESOLVE_FIELDS = ["resolution", "evidence_reference", "note"] as const;

interface ResolveBody {
  resolution: "SUCCEEDED" | "FAILED";
  evidenceReference: string;
  note: string;
}

function parseResolveBody(req: Request): ResolveBody | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "body", code: "must_be_object", message: "The request body must be a JSON object." }];
  }

  const details = [
    ...unknownKeys(body, RESOLVE_FIELDS),
    ...validateObject(body, [
      { field: "resolution", required: true, type: "string", oneOf: RESOLUTIONS },
      { field: "evidence_reference", required: true, type: "string" },
      { field: "note", required: true, type: "string" }
    ])
  ];

  const source = body as Record<string, unknown>;
  const rawResolution = source.resolution;
  if (typeof rawResolution === "string" && !RESOLUTIONS.includes(rawResolution as "SUCCEEDED" | "FAILED")) {
    details.push({
      field: "resolution",
      code: "not_allowed",
      message: `resolution must be one of: ${RESOLUTIONS.join(", ")}.`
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
  const rawNote = source.note;
  if (typeof rawNote === "string" && rawNote.trim() === "") {
    details.push({
      field: "note",
      code: "invalid",
      message: "note cannot be blank."
    });
  }

  if (details.length > 0) return details;

  return {
    resolution: rawResolution as "SUCCEEDED" | "FAILED",
    evidenceReference: (rawEvidence as string).trim(),
    note: (rawNote as string).trim()
  };
}

function readIdempotency(
  req: Request,
  operation: "operation.enquire" | "operation.resolve",
  payload: unknown
): { ok: true; value: { key: string; operation: string; fingerprint: string; at: string } } | { ok: false; error: import("./errors.js").ApiError } {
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

function toApiError(error: import("../persistence/operation-resolution-service.js").ResolutionServiceError): import("./errors.js").ApiError {
  if (error.kind === "workflow") return resolutionErrorToApiError(error.error);

  switch (error.outcome) {
    case "conflict":
      return idempotencyKeyReusedError();
    case "expired":
      return idempotencyRecordExpiredError();
    case "in_progress":
      return invalidStateError("An operation with this Idempotency-Key is still in progress.");
    case "unknown_outcome":
      return invalidStateError("The original operation's outcome is unknown; resolve it by enquiry before retrying.");
  }
}

export function mountOperationResolutionRoutes(app: Express, options: OperationResolutionRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;

  const enquire: RequestHandler = (req, res, next) => {
    void (async () => {
      const operationId = req.params.operationId;
      if (typeof operationId !== "string" || !UUID.test(operationId)) {
        next(
          validationError([
            { field: "operationId", code: "invalid_format", message: "operationId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("operation resolution route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseEnquireBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "operation.enquire", {
        tenant_id: principal.tenantId,
        operation_id: operationId,
        evidence_reference: parsed.evidenceReference,
        note: parsed.note ?? null
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.enquire(
        principal,
        principal.tenantId,
        operationId,
        {
          evidenceReference: parsed.evidenceReference,
          ...(parsed.note === undefined ? {} : { note: parsed.note }),
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(200).json({
        operation_id: operationId,
        request_id: result.state.requestId,
        status: result.state.status,
        ...(result.state.resolvedAt === null ? {} : { resolved_at: result.state.resolvedAt }),
        ...(result.replayed ? { replayed: true } : {}),
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  const resolve: RequestHandler = (req, res, next) => {
    void (async () => {
      const operationId = req.params.operationId;
      if (typeof operationId !== "string" || !UUID.test(operationId)) {
        next(
          validationError([
            { field: "operationId", code: "invalid_format", message: "operationId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("operation resolution route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const parsed = parseResolveBody(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const idem = readIdempotency(req, "operation.resolve", {
        tenant_id: principal.tenantId,
        operation_id: operationId,
        resolution: parsed.resolution,
        evidence_reference: parsed.evidenceReference,
        note: parsed.note
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const correlationId = correlationIdOf(res);
      const result = await service.resolve(
        principal,
        principal.tenantId,
        operationId,
        {
          resolution: parsed.resolution,
          evidenceReference: parsed.evidenceReference,
          note: parsed.note,
          correlationId
        },
        idem.value
      );

      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(200).json({
        operation_id: operationId,
        request_id: result.state.requestId,
        status: result.state.status,
        resolved_at: result.state.resolvedAt,
        resolved_by: result.state.resolvedBy,
        resolution_note: result.state.resolutionNote,
        resolution_evidence_reference: result.state.resolutionEvidenceReference,
        ...(result.replayed ? { replayed: true } : {}),
        ...(correlationId === null ? {} : { correlation_id: correlationId })
      });
    })().catch(next);
  };

  // Enquiry records the operator's findings; the operation stays UNKNOWN.
  app.post(
    "/api/v1/operations/:operationId/enquire",
    ...protect(verifier, "operation.enquire", { onDenied: onAuthDenied }),
    enquire
  );

  // Resolution records SUCCEEDED or FAILED with evidence; dual control applies.
  app.post(
    "/api/v1/operations/:operationId/resolve",
    ...protect(verifier, "operation.resolve", { onDenied: onAuthDenied }),
    resolve
  );
}
