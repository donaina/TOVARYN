// Document routes (W4.1, W4.3): add, send, list, read, download, replace, check, link.
// Contract: schemas/openapi/mvp-read-and-status.openapi.json, tag Documents.

import type { DocumentStoreError } from "@tovaryn/contracts";
import express, { type Express, type Request, type RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  CHECK_STATES,
  DOCUMENT_DOWNLOADS_AT_ONCE,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MEDIA_TYPES,
  DOCUMENT_PAGE_LIMIT_DEFAULT,
  DOCUMENT_PAGE_LIMIT_MAX,
  DOCUMENT_UPLOADS_AT_ONCE,
  LINKED_TYPES,
  cleanFileName,
  detectMediaType,
  downloadName,
  hasHiddenCharacters,
  isCalendarDate,
  isExpired,
  type AddVersionRequest,
  type CheckState,
  type CreateDocumentRequest,
  type DocumentError,
  type DocumentIdempotency,
  type DocumentLink,
  type DocumentQuery,
  type DocumentRecord,
  type DocumentResult,
  type DocumentService,
  type DocumentSummary,
  type DocumentVersion,
  type LinkTarget,
  type LinkedType
} from "../domain/document.js";
import type { Permission, Principal } from "../auth/model.js";
import { decodeAnnotationCursor, encodeAnnotationCursor } from "../domain/case-annotations.js";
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
      return permissionDeniedError();
    case "restricted":
      return permissionDeniedError("document.view_restricted");
    case "own_upload":
      return new ApiError("BANKOS_DOCUMENT_OWN_UPLOAD", "conflict", 409, error.message);
    case "file_unreadable":
      return new ApiError("BANKOS_DOCUMENT_UNREADABLE", "dependency_failure", 503, error.message);
    case "unknown_actor":
      return unprovisionedActorError();
    case "unknown_document_type":
      return validationError([{ field: "document_type", code: error.code, message: error.message }]);
    case "expiry_date_required":
    case "expiry_date_not_allowed":
      return validationError([{ field: "version.expiry_date", code: error.code, message: error.message }]);
    case "storage_full":
      return new ApiError("BANKOS_DOCUMENT_STORAGE_FULL", "dependency_failure", 503, error.message);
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
    check_reason: version.checkReason,
    ...(version.sameFileAs === undefined ? {} : { same_file_as: version.sameFileAs })
  };
}

const linkToWire = (link: DocumentLink): Record<string, unknown> => ({
  id: link.linkId,
  linked_type: link.linkedType,
  linked_id: link.linkedId,
  added_by_subject: link.addedBySubject,
  added_at: link.addedAt,
  removed_at: link.removedAt
});

function summaryToWire(document: DocumentSummary, now: Date): Record<string, unknown> {
  return {
    id: document.documentId,
    document_type: document.documentType,
    document_type_label: document.documentTypeLabel,
    classification: document.classification,
    title: document.title,
    created_at: document.createdAt,
    current_version: document.currentVersion === null ? null : versionToWire(document.currentVersion, now),
    latest_version: versionToWire(document.latestVersion, now)
  };
}

const documentToWire = (document: DocumentRecord, now: Date): Record<string, unknown> => ({
  ...summaryToWire(document, now),
  versions: document.versions.map((version) => versionToWire(version, now)),
  links: document.links.map(linkToWire)
});

const LINKED_ID = /^[\x21-\x7e]+$/;
/** TOVARYN's own ids are kept in one spelling, so one record cannot be linked twice. */
const toLinkTarget = (linkedType: LinkedType, linkedId: string): LinkTarget => ({
  linkedType, linkedId: linkedType === "CUSTOMER" ? linkedId : linkedId.toLowerCase()
});

const asObject = (body: unknown): Record<string, unknown> | null =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
const notAnObject = (): ErrorDetail[] => [{ code: "invalid_json", message: "Send a single well-formed JSON object." }];

/** `prefix` is where the fields sit in the request, so errors point at them. */
function parseVersion(version: Record<string, unknown>, prefix: string, errors: ErrorDetail[]): AddVersionRequest {
  const originalName = cleanFileName(version.original_name as string);
  if (originalName === null) {
    errors.push({ field: `${prefix}original_name`, code: "invalid_format", message: "The file needs a name." });
  }
  const issueDate = (version.issue_date as string | null | undefined) ?? null;
  const expiryDate = (version.expiry_date as string | null | undefined) ?? null;
  for (const [field, value] of [[`${prefix}issue_date`, issueDate], [`${prefix}expiry_date`, expiryDate]] as const) {
    if (value !== null && !isCalendarDate(value)) {
      errors.push({ field, code: "invalid_format", message: `${field} must be a real date, written YYYY-MM-DD.` });
    }
  }
  if (errors.length === 0 && issueDate !== null && expiryDate !== null && issueDate > expiryDate) {
    errors.push({ field: `${prefix}expiry_date`, code: "before_issue_date", message: "The expiry date is before the issue date." });
  }
  return { originalName: originalName as string, issueDate, expiryDate };
}

const versionRules = (prefix: string) => [
  { field: `${prefix}original_name`, required: true, type: "string" as const, maxLength: 200 },
  { field: `${prefix}issue_date`, type: "string" as const },
  { field: `${prefix}expiry_date`, type: "string" as const }
];
const linkRules = (prefix: string) => [
  { field: `${prefix}linked_type`, required: true, type: "string" as const, oneOf: LINKED_TYPES },
  { field: `${prefix}linked_id`, required: true, type: "string" as const, maxLength: 200, pattern: LINKED_ID }
];

function parseNewVersion(body: unknown): AddVersionRequest | ErrorDetail[] {
  const source = asObject(body);
  if (source === null) return notAnObject();
  const errors = [...unknownKeys(source, ["original_name", "issue_date", "expiry_date"]), ...validateObject(source, versionRules(""))];
  if (errors.length > 0) return errors;
  const version = parseVersion(source, "", errors);
  return errors.length > 0 ? errors : version;
}

function parseLink(body: unknown): LinkTarget | ErrorDetail[] {
  const source = asObject(body);
  if (source === null) return notAnObject();
  const errors = [...unknownKeys(source, ["linked_type", "linked_id"]), ...validateObject(source, linkRules(""))];
  return errors.length > 0 ? errors : toLinkTarget(source.linked_type as LinkedType, source.linked_id as string);
}

/** A reason or a note: 1 to 1000 characters once trimmed. */
function parseText(body: unknown, field: "reason" | "note", required: boolean): { text: string | null } | ErrorDetail[] {
  const source = asObject(body ?? {});
  if (source === null) return notAnObject();
  const errors = [...unknownKeys(source, [field]), ...validateObject(source, [{ field, required, type: "string", maxLength: 1000 }])];
  if (errors.length > 0) return errors;
  const text = (source[field] as string | null | undefined)?.trim() ?? null;
  return text === "" ? [{ field, code: "invalid_format", message: `${field} cannot be blank.` }] : { text };
}

function parseQuery(source: Record<string, unknown>): DocumentQuery | ErrorDetail[] {
  const errors = [
    ...unknownKeys(source, ["linked_type", "linked_id", "document_type", "check_state", "expires_before", "limit", "cursor"]),
    ...validateObject(source, [
      { field: "linked_type", type: "string", oneOf: LINKED_TYPES },
      { field: "linked_id", type: "string", maxLength: 200, pattern: LINKED_ID },
      { field: "document_type", type: "string", maxLength: 64 },
      { field: "check_state", type: "string", oneOf: CHECK_STATES },
      { field: "expires_before", type: "string" },
      { field: "limit", type: "string", pattern: /^[1-9]\d{0,2}$/ },
      { field: "cursor", type: "string" }
    ])
  ];
  if (errors.length > 0) return errors;
  const text = source as Record<string, string | undefined>;
  if ((text.linked_type === undefined) !== (text.linked_id === undefined)) {
    errors.push({ field: "linked_id", code: "required", message: "Give linked_type and linked_id together." });
  }
  if (text.expires_before !== undefined && !isCalendarDate(text.expires_before)) {
    errors.push({ field: "expires_before", code: "invalid_format", message: "expires_before must be a real date, written YYYY-MM-DD." });
  }
  const limit = Number(text.limit ?? DOCUMENT_PAGE_LIMIT_DEFAULT);
  if (limit > DOCUMENT_PAGE_LIMIT_MAX) {
    errors.push({ field: "limit", code: "out_of_range", message: `limit must be from 1 to ${DOCUMENT_PAGE_LIMIT_MAX}.` });
  }
  const cursor = text.cursor === undefined ? null : decodeAnnotationCursor(text.cursor);
  if (text.cursor !== undefined && cursor === null) errors.push({ field: "cursor", code: "invalid_cursor", message: "cursor is not valid." });
  if (errors.length > 0) return errors;
  return {
    link: text.linked_type === undefined ? null : toLinkTarget(text.linked_type as LinkedType, text.linked_id as string),
    documentType: text.document_type ?? null,
    checkState: (text.check_state as CheckState | undefined) ?? null,
    expiresBefore: text.expires_before ?? null,
    limit,
    cursor
  };
}

/** Saved, never shown in the page: with no scripts, no guessing and no copy kept. */
function contentDisposition(name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(Buffer.from(name, "utf8").toString("utf8")).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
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
    ...linkRules("link."),
    ...versionRules("version.")
  ]));
  if (errors.length > 0) return errors;

  const title = (source.title as string).trim();
  if (title === "" || hasHiddenCharacters(title)) {
    errors.push({ field: "title", code: "invalid_format", message: "Give the document a title in ordinary characters." });
  }
  const parsed = parseVersion(version, "version.", errors);
  if (errors.length > 0) return errors;
  return {
    documentType: source.document_type as string,
    title,
    link: toLinkTarget(link.linked_type as LinkedType, link.linked_id as string),
    ...parsed
  };
}

function idempotencyOf(req: Request, principal: Principal, operation: string): DocumentIdempotency {
  const key = validateIdempotencyKey(req.header("idempotency-key"));
  if (!key.ok) {
    throw key.error.code === "idempotency_key_required"
      ? idempotencyKeyRequiredError()
      : idempotencyKeyInvalidError(key.error.message);
  }
  const { tenantId, ...target } = req.params;
  return {
    key: key.key,
    operation,
    // The person is included: two people must not be answered with one document.
    fingerprint: requestFingerprint({ tenant_id: tenantId, subject: principal.subject, ...(Object.keys(target).length === 0 ? {} : { target }), body: req.body }),
    at: new Date().toISOString()
  };
}

export function mountDocumentRoutes(app: Express, options: DocumentRoutesOptions): void {
  const { verifier, service, logger, onAuthDenied } = options;
  let uploading = 0;
  let downloading = 0;

  const who = (res: Parameters<RequestHandler>[1]): Principal => {
    const principal = principalOf(res);
    if (principal === null) throw new Error("document route reached without a principal");
    return principal;
  };

  /** A change to one document. Everything about the ids and the key is checked here. */
  const change = <Input extends object, Value>(
    operation: string,
    parse: (_body: unknown) => Input | ErrorDetail[],
    run: (_who: Principal, _ids: { tenantId: string; documentId: string; versionId: string; linkId: string }, _input: Input, _key: DocumentIdempotency, _correlationId: string) => Promise<DocumentResult<Value>>,
    toWire: (_value: Value) => Record<string, unknown>,
    created = 200
  ): RequestHandler => (req, res, next) => {
    void (async () => {
      const ids = req.params as { tenantId: string; documentId: string; versionId: string; linkId: string };
      for (const id of [ids.documentId, ids.versionId, ids.linkId]) if (id !== undefined && !UUID.test(id)) throw notFound();
      const parsed = parse(req.body);
      if (Array.isArray(parsed)) throw validationError(parsed);
      const principal = who(res);
      const result = await run(principal, ids, parsed, idempotencyOf(req, principal, operation), correlationIdOf(res) ?? "none");
      if (!result.ok) throw toApiError(result.error);
      res.status(result.replayed ? 200 : created).json(toWire(result.value));
    })().catch(next);
  };

  const list: RequestHandler = (req, res, next) => {
    void (async () => {
      const query = parseQuery(req.query as Record<string, unknown>);
      if (Array.isArray(query)) throw validationError(query);
      const result = await service.list(who(res), req.params.tenantId as string, query);
      if (!result.ok) throw toApiError(result.error);
      const now = new Date();
      const { items, nextCursor } = result.value;
      res.json({
        items: items.map((item) => summaryToWire(item, now)),
        next_cursor: nextCursor === null ? null : encodeAnnotationCursor(nextCursor)
      });
    })().catch(next);
  };

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const { tenantId, documentId } = req.params as Record<string, string>;
      const document = UUID.test(documentId as string) ? await service.get(who(res), tenantId as string, documentId as string) : null;
      if (document === null) throw notFound();
      res.json(documentToWire(document, new Date()));
    })().catch(next);
  };

  const storageFailed = (res: Parameters<RequestHandler>[1], next: Parameters<RequestHandler>[2]) => (error: unknown): void => {
    if (error instanceof Error && error.name === "DocumentStoreError") {
      logger?.error("document_storage_failed", { type: (error as DocumentStoreError).type, correlation_id: correlationIdOf(res) });
      next(dependencyFailureError());
      return;
    }
    next(error);
  };

  const getContent: RequestHandler = (req, res, next) => {
    void (async () => {
      const { tenantId, documentId, versionId } = req.params as Record<string, string>;
      if (downloading >= DOCUMENT_DOWNLOADS_AT_ONCE) {
        res.setHeader("Retry-After", "5");
        throw tooMany("Several files are being opened right now. Try again in a few seconds.");
      }
      downloading += 1;
      try {
        const correlationId = correlationIdOf(res) ?? "none";
        const result = await service.readContent(who(res), tenantId as string, documentId as string, versionId as string, correlationId);
        if (!result.ok) {
          if (result.error.code === "file_unreadable") {
            logger?.error("document_alert", { alert: "file_not_opened", document_version_id: versionId, correlation_id: correlationId });
          }
          throw toApiError(result.error);
        }
        const { bytes, mediaType, originalName } = result.value;
        res.writeHead(200, {
          "Content-Type": mediaType,
          "Content-Length": bytes.byteLength,
          "Content-Disposition": contentDisposition(downloadName(originalName, mediaType)),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Cross-Origin-Resource-Policy": "same-origin"
        });
        // Holds its place until the bytes have left, because they stay in memory.
        await new Promise<void>((resolve) => {
          res.once("close", resolve);
          res.end(bytes);
        });
      } finally {
        downloading -= 1;
      }
    })().catch(storageFailed(res, next));
  };

  const version = (value: DocumentVersion) => versionToWire(value, new Date());
  const addVersion = change("document.version.add", parseNewVersion, (principal, ids, input, key, correlationId) =>
    service.addVersion(principal, ids.tenantId, ids.documentId, input, key, correlationId), version, 201);
  const verify = change("document.verify", (body) => parseText(body, "note", false), (principal, ids, input, key, correlationId) =>
    service.decide(principal, ids.tenantId, ids.documentId, ids.versionId, { state: "VERIFIED", reason: input.text }, key, correlationId), version);
  const reject = change("document.reject", (body) => parseText(body, "reason", true), (principal, ids, input, key, correlationId) =>
    service.decide(principal, ids.tenantId, ids.documentId, ids.versionId, { state: "REJECTED", reason: input.text }, key, correlationId), version);
  const addLink = change("document.link", parseLink, (principal, ids, input, key, correlationId) =>
    service.link(principal, ids.tenantId, ids.documentId, input, key, correlationId), linkToWire, 201);
  const removeLink = change("document.unlink", (body) => parseText(body, "reason", true), (principal, ids, input, key, correlationId) =>
    service.unlink(principal, ids.tenantId, ids.documentId, ids.linkId, input.text as string, key, correlationId), linkToWire);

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
      const principal = who(res);

      const result = await service.create(principal, req.params.tenantId as string, parsed,
        idempotencyOf(req, principal, "document.create"), correlationIdOf(res) ?? "none");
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
      const principal = who(res);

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
    })().catch(storageFailed(res, next));
  };

  const base = "/api/v1/tenants/:tenantId";
  const guard = (permission: Permission) =>
    protect(verifier, permission, { tenantParam: "tenantId", onDenied: onAuthDenied });
  app.get(`${base}/document-types`, ...guard("document.view"), listTypes);
  app.post(`${base}/documents`, ...guard("document.upload"), create);
  app.put(`${base}/documents/:documentId/versions/:versionId/content`, ...guard("document.upload"), putContent);
  const one = `${base}/documents/:documentId`;
  app.get(`${base}/documents`, ...guard("document.view"), list);
  app.get(one, ...guard("document.view"), readOne);
  app.get(`${one}/versions/:versionId/content`, ...guard("document.view"), getContent);
  app.post(`${one}/versions`, ...guard("document.upload"), addVersion);
  app.post(`${one}/versions/:versionId/verify`, ...guard("document.verify"), verify);
  app.post(`${one}/versions/:versionId/reject`, ...guard("document.verify"), reject);
  app.post(`${one}/links`, ...guard("document.link"), addLink);
  app.post(`${one}/links/:linkId/remove`, ...guard("document.link"), removeLink);
}
