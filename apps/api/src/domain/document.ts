// Document rules (W4.1). Pure: no I/O and no clock.
// Design: docs/11-Build-Packs/document-management/r1/

import type { Principal } from "../auth/model.js";

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_UPLOADS_PER_HOUR = 60;
export const DOCUMENT_UPLOADS_AT_ONCE = 4;

export const DOCUMENT_MEDIA_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type DocumentMediaType = (typeof DOCUMENT_MEDIA_TYPES)[number];

export const CONTENT_STATES = ["AWAITING_CONTENT", "SCANNING", "AVAILABLE", "QUARANTINED", "REFUSED", "ABANDONED"] as const;
export type ContentState = (typeof CONTENT_STATES)[number];

export const CHECK_STATES = ["UNVERIFIED", "VERIFIED", "REJECTED"] as const;
export type CheckState = (typeof CHECK_STATES)[number];

export const LINKED_TYPES = ["CASE", "CUSTOMER", "REQUEST"] as const;
export type LinkedType = (typeof LINKED_TYPES)[number];

export type DocumentClassification = "CONFIDENTIAL" | "RESTRICTED";
export type ExpiryRule = "NONE" | "OPTIONAL" | "REQUIRED";

export interface DocumentType {
  code: string;
  label: string;
  classification: DocumentClassification;
  expiryRule: ExpiryRule;
}

export interface LinkTarget {
  linkedType: LinkedType;
  linkedId: string;
}

export interface CreateDocumentRequest {
  documentType: string;
  title: string;
  link: LinkTarget;
  originalName: string;
  issueDate: string | null;
  expiryDate: string | null;
}

export interface DocumentVersion {
  versionId: string;
  versionNumber: number;
  originalName: string;
  issueDate: string | null;
  expiryDate: string | null;
  contentState: ContentState;
  checkState: CheckState;
  mediaType: DocumentMediaType | null;
  sizeBytes: number | null;
  uploadedBySubject: string;
  createdAt: string;
  scannedAt: string | null;
  checkedBySubject: string | null;
  checkedAt: string | null;
  checkReason: string | null;
}

export interface DocumentLink extends LinkTarget {
  linkId: string;
  addedBySubject: string;
  addedAt: string;
  removedAt: string | null;
}

export interface DocumentRecord {
  documentId: string;
  documentType: string;
  documentTypeLabel: string;
  classification: DocumentClassification;
  title: string;
  createdAt: string;
  /** Newest first. */
  versions: DocumentVersion[];
  links: DocumentLink[];
}

export type DocumentErrorCode =
  | "not_found"
  | "linked_record_not_found"
  | "missing_permission"
  | "unknown_actor"
  | "unknown_document_type"
  | "expiry_date_required"
  | "expiry_date_not_allowed"
  | "too_many_uploads"
  | "content_conflict"
  | "invalid_state"
  | "idempotency_conflict"
  | "idempotency_expired"
  | "idempotency_in_progress"
  | "unknown_outcome";

export interface DocumentError {
  code: DocumentErrorCode;
  message: string;
}

export type DocumentResult<T> = { ok: true; value: T; replayed: boolean } | { ok: false; error: DocumentError };

export interface DocumentService {
  listTypes(_tenantId: string): Promise<DocumentType[]>;
  create(
    _principal: Principal,
    _tenantId: string,
    _request: CreateDocumentRequest,
    _idempotency: { key: string; operation: string; fingerprint: string; at: string },
    _correlationId: string
  ): Promise<DocumentResult<DocumentRecord>>;
  /** Asked before the body is read, so a stranger cannot make the API read 10 MB. */
  findUpload(_principal: Principal, _tenantId: string, _documentId: string, _versionId: string): Promise<DocumentVersion | null>;
  storeContent(
    _principal: Principal,
    _tenantId: string,
    _documentId: string,
    _versionId: string,
    _file: { bytes: Uint8Array; mediaType: DocumentMediaType },
    _correlationId: string
  ): Promise<DocumentResult<DocumentVersion>>;
}

const SIGNATURES: ReadonlyArray<readonly [DocumentMediaType, readonly number[]]> = [
  ["application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]
];

/** Decided from the file's first bytes, never from what the browser says. */
export function detectMediaType(bytes: Uint8Array): DocumentMediaType | null {
  return SIGNATURES.find(([, start]) => start.every((byte, index) => bytes[index] === byte))?.[0] ?? null;
}

/** Control characters, and the ones that make text read backwards. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

export function hasHiddenCharacters(value: string): boolean {
  return value.search(HIDDEN) !== -1;
}

/** For display only; never used as a path. Null when nothing usable is left. */
export function cleanFileName(value: string): string | null {
  const last = value.replace(HIDDEN, "").split(/[\\/]/).at(-1) ?? "";
  const name = [...last.trim()].slice(0, 200).join("").trim();
  return name === "" || /^\.+$/.test(name) ? null : name;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01") return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** The last valid day is the expiry date itself. UTC until institutions have a time zone. */
export function isExpired(expiryDate: string | null, now: Date): boolean {
  return expiryDate !== null && expiryDate < now.toISOString().slice(0, 10);
}

export function expiryError(rule: ExpiryRule, expiryDate: string | null): DocumentError | null {
  if (rule === "REQUIRED" && expiryDate === null) {
    return { code: "expiry_date_required", message: "This type of document needs an expiry date." };
  }
  if (rule === "NONE" && expiryDate !== null) {
    return { code: "expiry_date_not_allowed", message: "This type of document has no expiry date." };
  }
  return null;
}
