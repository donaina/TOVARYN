// Document routes (W4.1): list types, create a document, send its file.
// Contract: schemas/openapi/mvp-read-and-status.openapi.json, tag Documents.

import type { DocumentStoreError } from "@tovaryn/contracts";
import express, { type Express, type Request, type RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MEDIA_TYPES,
  DOCUMENT_UPLOADS_AT_ONCE,
  LINKED_TYPES,
  cleanFileName,
  detectMediaType,
  hasHiddenCharacters,
  isCalendarDate,
  isExpired,
  type CreateDocumentRequest,
  type DocumentError,
  type DocumentRecord,
  type DocumentService,
  type DocumentVersion,
  type LinkedType
} from "../domain/document.js";
import { requestFingerprint, validateIdempotencyKey } from "../domain/idempotency.js";
import { correlationIdOf } from "./correlation.js";
import {
  ApiError,
  dependencyFailureError,
  idempotencyKeyInvalidError,
  idempotencyKeyRequiredError,
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  payloadTooLargeError,
  permissionDeniedError,
  unprovisionedActorError,
  validationError,
  type ErrorDetail
} from "./errors.js";
import type { Logger } from "./logging.js";
import { unknownKeys, validateObject } from "./validation.js";

export interface DocumentRoutesOptions {
  verifier: TokenVerifier;
  service: DocumentService;
  logger?: Logger;
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Long enough for 10 MB on a slow line, short enough to free the place it holds. */
const BODY_DEADLINE_MS = 120_000;

const notFound = (): ApiError =>
  new ApiError("BANKOS_DOCUMENT_NOT_FOUND", "not_found", 404, "The requested document was not found.");
const unsupportedKind = (): ApiError =>
  new ApiError("BANKOS_DOCUMENT_KIND_NOT_ALLOWED", "validation", 415, "Send a PDF, JPEG or PNG file.");
const tooMany = (message: string): ApiError => new ApiError("BANKOS_RATE_LIMITED", "rate_limited", 429, message);

function toApiError(error: DocumentError): ApiError {
  switch (error.code) {
    case "not_found":
      return notFound();
    case "linked_record_not_found":
      return new ApiError("BANKOS_DOCUMENT_LINK_NOT_FOUND", "not_found", 404, error.message);
    case "missing_permission":
      return permissionDeniedError("document.upload");
    case "unknown_actor":
      return unprovisionedActorError();
    case "unknown_document_type":
      return validationError([{ field: "document_type", code: error.code, message: error.message }]);
    case "expiry_date_required":
    case "expiry_date_not_allowed":
      return validationError([{ field: "version.expiry_date", code: error.code, message: error.message }]);
    case "too_many_uploads":
      return tooMany(error.message);
    case "content_conflict":
      return new ApiError("BANKOS_DOCUMENT_CONTENT_CONFLICT", "conflict", 409, error.message);
    case "idempotency_conflict":
      return idempotencyKeyReusedError();
    case "idempotency_expired":
      return idempotencyRecordExpiredError();
    case "invalid_state":
    case "idempotency_in_progress":
    case "unknown_outcome":
      return invalidStateError(error.message);
  }
}

function versionToWire(version: DocumentVersion, now: Date): Record<string, unknown> {
  return {
    id: version.versionId,
    version_number: version.versionNumber,
    original_name: version.originalName,
    issue_date: version.issueDate,
    expiry_date: version.expiryDate,
    content_state: version.contentState,
    check_state: version.checkState,
    expired: isExpired(version.expiryDate, now),
    media_type: version.mediaType,
    size_bytes: version.sizeBytes,
    uploaded_by_subject: version.uploadedBySubject,
    created_at: version.createdAt,
    scanned_at: version.scannedAt,
    checked_by_subject: version.checkedBySubject,
    checked_at: version.checkedAt,
    check_reason: version.checkReason
  };
}

function documentToWire(document: DocumentRecord, now: Date): Record<string, unknown> {
  const current = document.versions.find((version) => version.contentState === "AVAILABLE");
  return {
    id: document.documentId,
    document_type: document.documentType,
    document_type_label: document.documentTypeLabel,
    classification: document.classification,
    title: document.title,
    created_at: document.createdAt,
    current_version: current === undefined ? null : versionToWire(current, now),
    latest_version: versionToWire(document.versions[0] as DocumentVersion, now),
    versions: document.versions.map((version) => versionToWire(version, now)),
    links: document.links.map((link) => ({
      id: link.linkId,
      linked_type: link.linkedType,
      linked_id: link.linkedId,
      added_by_subject: link.addedBySubject,
      added_at: link.addedAt,
      removed_at: link.removedAt
    }))
  };
}

function parseCreate(body: unknown): CreateDocumentRequest | ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ code: "invalid_json", message: "Send a single well-formed JSON object." }];
  }
  const source = body as Record<string, unknown>;
  const part = (name: "link" | "version"): Record<string, unknown> => {
    const value = source[name];
    if (value !== null && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    errors.push({ field: name, code: "required", message: `${name} is required, as an object.` });
    return {};
  };
  errors.push(...unknownKeys(source, ["document_type", "title", "link", "version"]));
  const link = part("link");
  const version = part("version");
  const nested = (name: string, value: unknown, allowed: readonly string[]) =>
    unknownKeys(value, allowed).map((detail) => ({ ...detail, field: `${name}.${detail.field}` }));
  errors.push(...nested("link", link, ["linked_type", "linked_id"]));
  errors.push(...nested("version", version, ["original_name", "issue_date", "expiry_date"]));
  if (errors.length > 0) return errors;

  errors.push(...validateObject(source, [
    { field: "document_type", required: true, type: "string", maxLength: 64 },
    { field: "title", required: true, type: "string", maxLength: 200 },
    { field: "link.linked_type", required: true, type: "string", oneOf: LINKED_TYPES },
    { field: "link.linked_id", required: true, type: "string", maxLength: 200, pattern: /^[\x21-\x7e]+$/ },
    { field: "version.original_name", required: true, type: "string", maxLength: 200 },
    { field: "version.issue_date", type: "string" },
    { field: "version.expiry_date", type: "string" }
  ]));
  if (errors.length > 0) return errors;

  const title = (source.title as string).trim();
  if (title === "" || hasHiddenCharacters(title)) {
    errors.push({ field: "title", code: "invalid_format", message: "Give the document a title in ordinary characters." });
  }
  const originalName = cleanFileName(version.original_name as string);
  if (originalName === null) {
    errors.push({ field: "version.original_name", code: "invalid_format", message: "The file needs a name." });
  }
  const issueDate = (version.issue_date as string | null | undefined) ?? null;
  const expiryDate = (version.expiry_date as string | null | undefined) ?? null;
  for (const [field, value] of [["version.issue_date", issueDate], ["version.expiry_date", expiryDate]] as const) {
    if (value !== null && !isCalendarDate(value)) {
      errors.push({ field, code: "invalid_format", message: `${field} must be a real date, written YYYY-MM-DD.` });
    }
  }
  if (errors.length === 0 && issueDate !== null && expiryDate !== null && issueDate > expiryDate) {
    errors.push({ field: "version.expiry_date", code: "before_issue_date", message: "The expiry date is before the issue date." });
  }
  if (errors.length > 0) return errors;
  return {
    documentType: source.document_type as string,
    title,
    link: { linkedType: link.linked_type as LinkedType, linkedId: link.linked_id as string },
    originalName: originalName as string,
    issueDate,
    expiryDate
  };
}

export function mountDocumentRoutes(app: Express, options: DocumentRoutesOptions): void {
  const { verifier, service, logger, onAuthDenied } = options;
  let uploading = 0;

  const listTypes: RequestHandler = (req, res, next) => {
    void (async () => {
      const types = await service.listTypes(req.params.tenantId as string);
      res.json({
        items: types.map((type) => ({
          code: type.code,
          label: type.label,
          classification: type.classification,
          expiry_rule: type.expiryRule
        }))
      });
    })().catch(next);
  };

  const create: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseCreate(req.body);
      if (Array.isArray(parsed)) throw validationError(parsed);
      const principal = principalOf(res);
      if (principal === null) throw new Error("document route reached without a principal");

      const key = validateIdempotencyKey(req.header("idempotency-key"));
      if (!key.ok) {
        throw key.error.code === "idempotency_key_required"
          ? idempotencyKeyRequiredError()
          : idempotencyKeyInvalidError(key.error.message);
      }
      const tenantId = req.params.tenantId as string;
      const result = await service.create(principal, tenantId, parsed, {
        key: key.key,
        operation: "document.create",
        // The person is included: two people must not be answered with one document.
        fingerprint: requestFingerprint({ tenant_id: tenantId, subject: principal.subject, body: req.body }),
        at: new Date().toISOString()
      }, correlationIdOf(res) ?? "none");
      if (!result.ok) throw toApiError(result.error);
      res.status(result.replayed ? 200 : 201).json(documentToWire(result.value, new Date()));
    })().catch(next);
  };

  const readRaw = express.raw({ type: () => true, limit: DOCUMENT_MAX_BYTES, inflate: false });

  function readBody(req: Request, res: Parameters<RequestHandler>[1]): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => req.destroy(), BODY_DEADLINE_MS);
      readRaw(req, res, (error?: unknown) => {
        clearTimeout(deadline);
        if (error !== undefined) reject(error as Error);
        else resolve(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
      });
    });
  }

  const putContent: RequestHandler = (req, res, next) => {
    void (async () => {
      const { tenantId, documentId, versionId } = req.params as Record<string, string>;
      if (!UUID.test(documentId as string) || !UUID.test(versionId as string)) throw notFound();
      const principal = principalOf(res);
      if (principal === null) throw new Error("document route reached without a principal");

      // Everything that can be refused without reading the file is refused first.
      const declared = (req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (!(DOCUMENT_MEDIA_TYPES as readonly string[]).includes(declared)) throw unsupportedKind();
      if (req.header("content-encoding") !== undefined) throw unsupportedKind();
      const length = req.header("content-length");
      if (length === undefined || !/^\d+$/.test(length)) {
        throw new ApiError("BANKOS_LENGTH_REQUIRED", "validation", 411, "The size of the file must be sent first.");
      }
      if (Number(length) > DOCUMENT_MAX_BYTES) throw payloadTooLargeError();
      const target = [principal, tenantId as string, documentId as string, versionId as string] as const;
      if ((await service.findUpload(...target)) === null) throw notFound();

      if (uploading >= DOCUMENT_UPLOADS_AT_ONCE) {
        res.setHeader("Retry-After", "5");
        throw tooMany("Several files are being uploaded right now. Try again in a few seconds.");
      }
      uploading += 1;
      try {
        const bytes = await readBody(req, res);
        const mediaType = detectMediaType(bytes);
        if (mediaType === null || mediaType !== declared) throw unsupportedKind();
        const result = await service.storeContent(...target, { bytes, mediaType }, correlationIdOf(res) ?? "none");
        if (!result.ok) throw toApiError(result.error);
        res.status(result.replayed ? 200 : 202).json(versionToWire(result.value, new Date()));
      } finally {
        uploading -= 1;
      }
    })().catch((error: unknown) => {
      if (error instanceof Error && error.name === "DocumentStoreError") {
        logger?.error("document_storage_failed", { type: (error as DocumentStoreError).type, correlation_id: correlationIdOf(res) });
        next(dependencyFailureError());
        return;
      }
      next(error);
    });
  };

  const base = "/api/v1/tenants/:tenantId";
  const guard = (permission: "document.view" | "document.upload") =>
    protect(verifier, permission, { tenantParam: "tenantId", onDenied: onAuthDenied });
  app.get(`${base}/document-types`, ...guard("document.view"), listTypes);
  app.post(`${base}/documents`, ...guard("document.upload"), create);
  app.put(`${base}/documents/:documentId/versions/:versionId/content`, ...guard("document.upload"), putContent);
}
