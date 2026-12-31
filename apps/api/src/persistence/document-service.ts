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

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { hasRoom, type DocumentSpace } from "../documents-config.js";
import { sealFile, type MasterKeys } from "../domain/document-crypto.js";
import {
  expiryError,
  type CreateDocumentRequest,
  type DocumentClassification,
  type DocumentRecord,
  type DocumentService,
  type ExpiryRule
} from "../domain/document.js";
import { runInTransaction, staffIdFor } from "./case-support.js";
import type { DocumentAccess } from "./document-access.js";
import { recordDocumentChange } from "./document-changes.js";
import { DocumentRuleError, NOT_FOUND, loadDocument, loadVersion, toVersion, type VersionRow } from "./document-records.js";
import { STORAGE_FULL, by, createDocumentWork, once, refuseTooMany } from "./document-work.js";

export interface DocumentServiceOptions {
  pool: Pool;
  store: DocumentStore;
  keys: MasterKeys;
  access: DocumentAccess;
  space?: DocumentSpace;
}

export function createDocumentService(options: DocumentServiceOptions): DocumentService {
  const { pool, store, keys, access, space } = options;

  /** Someone else's upload looks the same as a missing one. */
  async function ownUpload(principal: Principal, tenantId: string, documentId: string, versionId: string): Promise<VersionRow | null> {
    if (!hasPermission(principal, "document.upload") || !tenantAllowed(principal, tenantId)) return null;
    const row = await loadVersion(pool, tenantId, documentId, versionId);
    if (row === null || row.uploaded_by_subject !== principal.subject) return null;
    return (await access.canReach(principal, tenantId, documentId)) ? row : null;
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

    await refuseTooMany(client, staffId, at);
    if (!(await hasRoom(space))) throw new DocumentRuleError(STORAGE_FULL);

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
    await recordDocumentChange(client, {
      ...by(principal), tenantId, documentId, versionId, at, correlationId,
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
    ...createDocumentWork(options),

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
      if (!(await access.canOpenLink(principal, tenantId, request.link))) {
        return { ok: false, error: { code: "linked_record_not_found", message: "The record to attach this to was not found." } };
      }
      return once(pool, principal, tenantId, idempotency, async (client) => {
        const document = await insertDocument(client, principal, tenantId, request, idempotency.at, correlationId);
        return { reference: document.documentId, value: document };
      }, (reference) => loadDocument(pool, tenantId, reference));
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
      if (!(await hasRoom(space))) return { ok: false, error: STORAGE_FULL };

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
        await recordDocumentChange(client, {
          ...by(principal), tenantId, documentId, versionId, at, correlationId,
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
