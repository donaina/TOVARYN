// Reading document rows (W4). No access rules here: callers check first, with
// document-access.ts.

import type { PoolClient } from "pg";

import type {
  CheckState,
  ContentState,
  DocumentClassification,
  DocumentError,
  DocumentLink,
  DocumentMediaType,
  DocumentRecord,
  DocumentVersion,
  LinkedType
} from "../domain/document.js";

export type Queryable = Pick<PoolClient, "query">;

export class DocumentRuleError extends Error {
  constructor(readonly detail: DocumentError) {
    super(detail.message);
    this.name = "DocumentRuleError";
  }
}

export const NOT_FOUND: DocumentError = { code: "not_found", message: "The requested document was not found." };

export interface VersionRow {
  id: string;
  version_number: number;
  original_name: string;
  issue_date: string | null;
  expiry_date: string | null;
  content_state: string;
  check_state: string;
  media_type: string | null;
  size_bytes: string | null;
  sha256: Buffer | null;
  uploaded_by_subject: string;
  created_at: Date;
  scanned_at: Date | null;
  checked_by_subject: string | null;
  checked_at: Date | null;
  check_reason: string | null;
}

export const VERSION_SELECT = `
SELECT v.id, v.version_number, v.original_name, v.issue_date::text, v.expiry_date::text,
       v.content_state, v.check_state, v.media_type, v.size_bytes, v.sha256,
       uploader.external_subject AS uploaded_by_subject, v.created_at, v.scanned_at,
       checker.external_subject AS checked_by_subject, v.checked_at, v.check_reason
  FROM document_version v
  JOIN staff_user uploader ON uploader.id = v.uploaded_by
  LEFT JOIN staff_user checker ON checker.id = v.checked_by`;

export function toVersion(row: VersionRow): DocumentVersion {
  return {
    versionId: row.id,
    versionNumber: row.version_number,
    originalName: row.original_name,
    issueDate: row.issue_date,
    expiryDate: row.expiry_date,
    contentState: row.content_state as ContentState,
    checkState: row.check_state as CheckState,
    mediaType: row.media_type as DocumentMediaType | null,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    uploadedBySubject: row.uploaded_by_subject,
    createdAt: row.created_at.toISOString(),
    scannedAt: row.scanned_at?.toISOString() ?? null,
    checkedBySubject: row.checked_by_subject,
    checkedAt: row.checked_at?.toISOString() ?? null,
    checkReason: row.check_reason
  };
}

export interface LinkRow {
  id: string;
  linked_type: string;
  linked_id: string;
  subject: string;
  added_at: Date;
  removed_at: Date | null;
}

export const LINK_SELECT = `
SELECT l.id, l.linked_type, l.linked_id, s.external_subject AS subject, l.added_at, l.removed_at
  FROM document_link l JOIN staff_user s ON s.id = l.added_by`;

export function toLink(row: LinkRow): DocumentLink {
  return {
    linkId: row.id,
    linkedType: row.linked_type as LinkedType,
    linkedId: row.linked_id,
    addedBySubject: row.subject,
    addedAt: row.added_at.toISOString(),
    removedAt: row.removed_at?.toISOString() ?? null
  };
}

export async function loadLink(db: Queryable, tenantId: string, documentId: string, linkId: string): Promise<DocumentLink | null> {
  const { rows } = await db.query<LinkRow>(`${LINK_SELECT} WHERE l.tenant_id = $1 AND l.document_id = $2 AND l.id = $3`, [tenantId, documentId, linkId]);
  return rows[0] === undefined ? null : toLink(rows[0]);
}

export async function loadVersion(db: Queryable, tenantId: string, documentId: string, versionId: string): Promise<VersionRow | null> {
  const { rows } = await db.query<VersionRow>(
    `${VERSION_SELECT} WHERE v.tenant_id = $1 AND v.document_id = $2 AND v.id = $3`,
    [tenantId, documentId, versionId]
  );
  return rows[0] ?? null;
}

export async function loadDocument(db: Queryable, tenantId: string, documentId: string): Promise<DocumentRecord | null> {
  const found = await db.query<{
    id: string; document_type: string; label: string; classification: string; title: string; created_at: Date;
  }>(
    `SELECT d.id, d.document_type, t.label, d.classification, d.title, d.created_at
       FROM document d
       JOIN document_type t ON t.tenant_id = d.tenant_id AND t.code = d.document_type
      WHERE d.tenant_id = $1 AND d.id = $2`,
    [tenantId, documentId]
  );
  const row = found.rows[0];
  if (row === undefined) return null;
  const versions = await db.query<VersionRow>(
    `${VERSION_SELECT} WHERE v.tenant_id = $1 AND v.document_id = $2 ORDER BY v.version_number DESC`,
    [tenantId, documentId]
  );
  const links = await db.query<LinkRow>(`${LINK_SELECT} WHERE l.tenant_id = $1 AND l.document_id = $2 ORDER BY l.added_at, l.id`, [tenantId, documentId]);
  const all = versions.rows.map(toVersion);
  return {
    documentId: row.id,
    documentType: row.document_type,
    documentTypeLabel: row.label,
    classification: row.classification as DocumentClassification,
    title: row.title,
    createdAt: row.created_at.toISOString(),
    currentVersion: all.find((version) => version.contentState === "AVAILABLE") ?? null,
    latestVersion: all[0] as DocumentVersion,
    versions: all,
    links: links.rows.map(toLink)
  };
}
