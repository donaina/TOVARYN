// Documents: create a record, then store its file (W4.1).
// Design: docs/11-Build-Packs/document-management/r1/
//
// Order matters when storing. The file is written to storage first, under a name
// no other attempt can use, and only then does one conditional update make it
// the version's file. A crash or a lost race therefore leaves an unused object,
// never a record that points at nothing. State, audit and event commit together.

import { createHash, randomUUID } from "node:crypto";

import type { DocumentStore } from "@tovaryn/contracts";
import type { Pool, PoolClient } from "pg";

import { branchAllowed, hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind } from "../domain/audit.js";
import { sealFile, type MasterKeys } from "../domain/document-crypto.js";
import {
  DOCUMENT_UPLOADS_PER_HOUR,
  expiryError,
  type CheckState,
  type ContentState,
  type CreateDocumentRequest,
  type DocumentClassification,
  type DocumentError,
  type DocumentMediaType,
  type DocumentRecord,
  type DocumentService,
  type DocumentVersion,
  type ExpiryRule,
  type LinkTarget,
  type LinkedType
} from "../domain/document.js";
import { appendAuditEvent } from "./audit-store.js";
import { CaseRuleError, idempotencyFailure, runInTransaction, staffIdFor } from "./case-support.js";
import { withIdempotency } from "./idempotency-store.js";
import { enqueueEvent } from "./outbox-store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DOCUMENT_EVENT_TYPE = "document.version.changed";

export interface DocumentServiceOptions {
  pool: Pool;
  store: DocumentStore;
  keys: MasterKeys;
  /** Asks the core banking system. Rejects when it cannot answer. */
  customerExists: (_tenantId: string, _customerId: string) => Promise<boolean>;
}

type Queryable = Pick<PoolClient, "query">;

class DocumentRuleError extends Error {
  constructor(readonly detail: DocumentError) {
    super(detail.message);
    this.name = "DocumentRuleError";
  }
}

const NOT_FOUND: DocumentError = { code: "not_found", message: "The requested document was not found." };

interface VersionRow {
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

const VERSION_SELECT = `
SELECT v.id, v.version_number, v.original_name, v.issue_date::text, v.expiry_date::text,
       v.content_state, v.check_state, v.media_type, v.size_bytes, v.sha256,
       uploader.external_subject AS uploaded_by_subject, v.created_at, v.scanned_at,
       checker.external_subject AS checked_by_subject, v.checked_at, v.check_reason
  FROM document_version v
  JOIN staff_user uploader ON uploader.id = v.uploaded_by
  LEFT JOIN staff_user checker ON checker.id = v.checked_by`;

function toVersion(row: VersionRow): DocumentVersion {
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

async function loadVersion(db: Queryable, tenantId: string, documentId: string, versionId: string): Promise<VersionRow | null> {
  const { rows } = await db.query<VersionRow>(
    `${VERSION_SELECT} WHERE v.tenant_id = $1 AND v.document_id = $2 AND v.id = $3`,
    [tenantId, documentId, versionId]
  );
  return rows[0] ?? null;
}

async function loadDocument(db: Queryable, tenantId: string, documentId: string): Promise<DocumentRecord | null> {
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
  const links = await db.query<{
    id: string; linked_type: string; linked_id: string; subject: string; added_at: Date; removed_at: Date | null;
  }>(
    `SELECT l.id, l.linked_type, l.linked_id, s.external_subject AS subject, l.added_at, l.removed_at
       FROM document_link l JOIN staff_user s ON s.id = l.added_by
      WHERE l.tenant_id = $1 AND l.document_id = $2 ORDER BY l.added_at, l.id`,
    [tenantId, documentId]
  );
  return {
    documentId: row.id,
    documentType: row.document_type,
    documentTypeLabel: row.label,
    classification: row.classification as DocumentClassification,
    title: row.title,
    createdAt: row.created_at.toISOString(),
    versions: versions.rows.map(toVersion),
    links: links.rows.map((link) => ({
      linkId: link.id,
      linkedType: link.linked_type as LinkedType,
      linkedId: link.linked_id,
      addedBySubject: link.subject,
      addedAt: link.added_at.toISOString(),
      removedAt: link.removed_at?.toISOString() ?? null
    }))
  };
}

/** State changes carry ids and states only: never a title, file name or hash. */
async function recordChange(
  client: PoolClient,
  input: {
    principal: Principal; tenantId: string; documentId: string; versionId: string; action: string;
    contentState: ContentState; at: string; correlationId: string; metadata: Record<string, unknown>;
  }
): Promise<void> {
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId: input.tenantId,
    eventType: "BUSINESS_CONTROL",
    action: input.action,
    outcome: "SUCCEEDED",
    actor: { type: actorTypeForIdentityKind(input.principal.kind), id: input.principal.subject },
    resourceType: "DOCUMENT",
    resourceId: input.documentId,
    correlationId: input.correlationId,
    sourceModule: "tovaryn-api",
    metadata: { document_version_id: input.versionId, ...input.metadata }
  });
  await enqueueEvent(client, {
    tenantId: input.tenantId,
    aggregateType: "DOCUMENT",
    aggregateId: input.documentId,
    eventType: DOCUMENT_EVENT_TYPE,
    eventVersion: "0.1",
    producer: "tovaryn-api",
    occurredAt: input.at,
    correlationId: input.correlationId,
    payload: {
      document_id: input.documentId,
      document_version_id: input.versionId,
      content_state: input.contentState,
      check_state: "UNVERIFIED"
    }
  });
}

export function createDocumentService(options: DocumentServiceOptions): DocumentService {
  const { pool, store, keys, customerExists } = options;

  /** A document is reachable only through a record the caller can already open. */
  async function canOpenLink(principal: Principal, tenantId: string, link: LinkTarget): Promise<boolean> {
    switch (link.linkedType) {
      case "CASE": {
        if (!hasPermission(principal, "case.view") || !UUID.test(link.linkedId)) return false;
        const { rows } = await pool.query(`SELECT 1 FROM case_record WHERE tenant_id = $1 AND id = $2`, [tenantId, link.linkedId]);
        return rows.length > 0;
      }
      case "REQUEST": {
        if (!hasPermission(principal, "request.view") || !UUID.test(link.linkedId)) return false;
        const { rows } = await pool.query<{ branch_reference: string | null }>(
          `SELECT branch_reference FROM operational_request WHERE tenant_id = $1 AND id = $2`,
          [tenantId, link.linkedId]
        );
        const row = rows[0];
        return row !== undefined && (row.branch_reference === null || branchAllowed(principal, row.branch_reference));
      }
      case "CUSTOMER":
        return hasPermission(principal, "customer.read") && customerExists(tenantId, link.linkedId);
    }
  }

  async function canOpenDocument(principal: Principal, tenantId: string, documentId: string): Promise<boolean> {
    const { rows } = await pool.query<{ linked_type: LinkedType; linked_id: string }>(
      `SELECT linked_type, linked_id FROM document_link
        WHERE tenant_id = $1 AND document_id = $2 AND removed_at IS NULL
        ORDER BY linked_type = 'CUSTOMER', added_at`,
      [tenantId, documentId]
    );
    for (const row of rows) {
      if (await canOpenLink(principal, tenantId, { linkedType: row.linked_type, linkedId: row.linked_id })) return true;
    }
    return false;
  }

  /** Someone else's upload looks the same as a missing one. */
  async function ownUpload(principal: Principal, tenantId: string, documentId: string, versionId: string): Promise<VersionRow | null> {
    if (!hasPermission(principal, "document.upload") || !tenantAllowed(principal, tenantId)) return null;
    const row = await loadVersion(pool, tenantId, documentId, versionId);
    if (row === null || row.uploaded_by_subject !== principal.subject) return null;
    return (await canOpenDocument(principal, tenantId, documentId)) ? row : null;
  }

  async function insertDocument(
    client: PoolClient,
    principal: Principal,
    tenantId: string,
    request: CreateDocumentRequest,
    at: string,
    correlationId: string
  ): Promise<DocumentRecord> {
    const staffId = await staffIdFor(client, tenantId, principal.subject);

    const type = await client.query<{ classification: string; expiry_rule: string }>(
      `SELECT classification, expiry_rule FROM document_type WHERE tenant_id = $1 AND code = $2 AND status = 'ACTIVE'`,
      [tenantId, request.documentType]
    );
    const rule = type.rows[0];
    if (rule === undefined) {
      throw new DocumentRuleError({ code: "unknown_document_type", message: "This is not one of your institution's document types." });
    }
    const expiry = expiryError(rule.expiry_rule as ExpiryRule, request.expiryDate);
    if (expiry !== null) throw new DocumentRuleError(expiry);

    // A courtesy limit, not a security one: simultaneous requests can pass it slightly.
    const recent = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM document_version
        WHERE uploaded_by = $1 AND created_at > $2::timestamptz - interval '1 hour'`,
      [staffId, at]
    );
    if ((recent.rows[0]?.count ?? 0) >= DOCUMENT_UPLOADS_PER_HOUR) {
      throw new DocumentRuleError({ code: "too_many_uploads", message: "You have added many documents this hour. Try again later." });
    }

    const documentId = randomUUID();
    const versionId = randomUUID();
    await client.query(
      `INSERT INTO document (id, tenant_id, document_type, classification, title, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [documentId, tenantId, request.documentType, rule.classification, request.title, staffId, at]
    );
    await client.query(
      `INSERT INTO document_version (id, tenant_id, document_id, version_number, original_name, issue_date, expiry_date, uploaded_by, created_at)
       VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8)`,
      [versionId, tenantId, documentId, request.originalName, request.issueDate, request.expiryDate, staffId, at]
    );
    await client.query(
      `INSERT INTO document_link (id, tenant_id, document_id, linked_type, linked_id, added_by, added_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), tenantId, documentId, request.link.linkedType, request.link.linkedId, staffId, at]
    );
    await recordChange(client, {
      principal, tenantId, documentId, versionId, at, correlationId,
      action: "document.created",
      contentState: "AWAITING_CONTENT",
      metadata: {
        document_type: request.documentType,
        classification: rule.classification,
        linked_type: request.link.linkedType,
        linked_id: request.link.linkedId
      }
    });
    return (await loadDocument(client, tenantId, documentId)) as DocumentRecord;
  }

  return {
    async listTypes(tenantId) {
      const { rows } = await pool.query<{ code: string; label: string; classification: string; expiry_rule: string }>(
        `SELECT code, label, classification, expiry_rule FROM document_type
          WHERE tenant_id = $1 AND status = 'ACTIVE' ORDER BY label, code`,
        [tenantId]
      );
      return rows.map((row) => ({
        code: row.code,
        label: row.label,
        classification: row.classification as DocumentClassification,
        expiryRule: row.expiry_rule as ExpiryRule
      }));
    },

    async create(principal, tenantId, request, idempotency, correlationId) {
      if (!hasPermission(principal, "document.upload") || !tenantAllowed(principal, tenantId)) {
        return { ok: false, error: { code: "missing_permission", message: "Not authorized to add documents." } };
      }
      if (!(await canOpenLink(principal, tenantId, request.link))) {
        return { ok: false, error: { code: "linked_record_not_found", message: "The record to attach this to was not found." } };
      }
      try {
        let created: DocumentRecord | undefined;
        const outcome = await withIdempotency(
          pool,
          {
            tenantId,
            scope: principal.clientId ?? principal.subject,
            operation: idempotency.operation,
            key: idempotency.key,
            fingerprint: idempotency.fingerprint,
            expiresAt: null,
            at: idempotency.at
          },
          async (client) => {
            created = await insertDocument(client, principal, tenantId, request, idempotency.at, correlationId);
            return { responseReference: created.documentId };
          }
        );
        if (outcome.outcome === "created") return { ok: true, value: created as DocumentRecord, replayed: false };
        if (outcome.outcome === "replayed") {
          const document = outcome.responseReference === null ? null : await loadDocument(pool, tenantId, outcome.responseReference);
          return document === null ? { ok: false, error: NOT_FOUND } : { ok: true, value: document, replayed: true };
        }
        return { ok: false, error: idempotencyFailure(outcome.outcome) as DocumentError };
      } catch (error) {
        if (error instanceof DocumentRuleError) return { ok: false, error: error.detail };
        if (error instanceof CaseRuleError) return { ok: false, error: { code: "unknown_actor", message: error.message } };
        throw error;
      }
    },

    async findUpload(principal, tenantId, documentId, versionId) {
      const row = await ownUpload(principal, tenantId, documentId, versionId);
      return row === null ? null : toVersion(row);
    },

    async storeContent(principal, tenantId, documentId, versionId, file, correlationId) {
      const sha256 = createHash("sha256").update(file.bytes).digest();

      /** The version already has a file, or can no longer take one. */
      const settled = (row: VersionRow) =>
        row.sha256 !== null && row.sha256.equals(sha256)
          ? { ok: true as const, value: toVersion(row), replayed: true }
          : {
              ok: false as const,
              error: row.sha256 === null
                ? { code: "invalid_state" as const, message: "This upload was not finished in time. Add the document again." }
                : { code: "content_conflict" as const, message: "This version already has a different file. Add a new version instead." }
            };

      const before = await ownUpload(principal, tenantId, documentId, versionId);
      if (before === null) return { ok: false, error: NOT_FOUND };
      if (before.content_state !== "AWAITING_CONTENT") return settled(before);

      const sealed = sealFile(keys, tenantId, versionId, file.bytes);
      const objectKey = `tenants/${tenantId.toLowerCase()}/${versionId.toLowerCase()}/${randomUUID()}`;
      await store.putOnce(objectKey, sealed.bytes);

      const stored = await runInTransaction(pool, async (client) => {
        const at = new Date().toISOString();
        const { rowCount } = await client.query(
          `UPDATE document_version
              SET content_state = 'SCANNING', object_key = $4, media_type = $5, size_bytes = $6, sha256 = $7,
                  key_id = $8, wrapped_key = $9, nonce = $10, stored_at = $11, scan_due_at = $11
            WHERE tenant_id = $1 AND document_id = $2 AND id = $3 AND content_state = 'AWAITING_CONTENT'`,
          [tenantId, documentId, versionId, objectKey, file.mediaType, file.bytes.byteLength, sha256,
            sealed.keyId, sealed.wrappedKey, sealed.nonce, at]
        );
        if (rowCount !== 1) return null;
        await recordChange(client, {
          principal, tenantId, documentId, versionId, at, correlationId,
          action: "document.file_stored",
          contentState: "SCANNING",
          metadata: { media_type: file.mediaType, size_bytes: file.bytes.byteLength }
        });
        return loadVersion(client, tenantId, documentId, versionId);
      });
      if (stored !== null) return { ok: true, value: toVersion(stored), replayed: false };

      // Another upload of the same version won. Its object is the version's file.
      const after = await loadVersion(pool, tenantId, documentId, versionId);
      return after === null ? { ok: false, error: NOT_FOUND } : settled(after);
    }
  };
}
