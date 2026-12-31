// Working with documents (W4.3): list, read, download, replace, check, link.
// Design: docs/11-Build-Packs/document-management/r1/
//
// Access is always decided first, through document-access.ts. Changes to one
// document that depend on each other (versions, links, evidence) take a lock on
// its row, so two people cannot both act on the same old picture.

import { createHash, randomUUID } from "node:crypto";

import type { DocumentStore } from "@tovaryn/contracts";
import type { Pool, PoolClient } from "pg";

import { hasPermission } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";
import { hasRoom, type DocumentSpace } from "../documents-config.js";
import { actorTypeForIdentityKind, type AuditActor } from "../domain/audit.js";
import { DocumentIntegrityError, openFile, type MasterKeys } from "../domain/document-crypto.js";
import {
  DOCUMENT_UPLOADS_PER_HOUR,
  expiryError,
  isExpired,
  type CheckState,
  type DocumentClassification,
  type DocumentError,
  type DocumentIdempotency,
  type DocumentLink,
  type DocumentMediaType,
  type DocumentResult,
  type DocumentService,
  type DocumentSummary,
  type DocumentVersion,
  type ExpiryRule,
  type LinkTarget
} from "../domain/document.js";
import { appendAuditEvent, recordAuditEvent } from "./audit-store.js";
import { casesFor } from "./case-access.js";
import { CaseRuleError, idempotencyFailure, staffIdFor } from "./case-support.js";
import { mayOpenFile, type CustomerMemo, type DocumentAccess } from "./document-access.js";
import { recordDocumentChange } from "./document-changes.js";
import {
  DocumentRuleError,
  NOT_FOUND,
  VERSION_SELECT,
  loadDocument,
  loadLink,
  loadVersion,
  toVersion,
  type VersionRow
} from "./document-records.js";
import { withIdempotency } from "./idempotency-store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE = "tovaryn-api";

export const by = (principal: Principal): { actor: AuditActor; source: string } => ({
  actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
  source: SOURCE
});

const fail = (code: DocumentError["code"], message: string): { ok: false; error: DocumentError } => ({ ok: false, error: { code, message } });
const missing = { ok: false as const, error: NOT_FOUND };
const denied = fail("missing_permission", "Not authorized to do this with documents.");
const refuse = (code: DocumentError["code"], message: string): never => {
  throw new DocumentRuleError({ code, message });
};

/** One effect for one key. `reload` answers a repeat with what is stored now. */
export async function once<T>(
  pool: Pool, principal: Principal, tenantId: string, idempotency: DocumentIdempotency,
  work: (_client: PoolClient) => Promise<{ reference: string; value: T }>,
  reload: (_reference: string) => Promise<T | null>
): Promise<DocumentResult<T>> {
  try {
    let done: { value: T } | undefined;
    const outcome = await withIdempotency(
      pool,
      { tenantId, scope: principal.clientId ?? principal.subject, expiresAt: null, ...idempotency },
      async (client) => {
        const result = await work(client);
        done = result;
        return { responseReference: result.reference };
      }
    );
    if (outcome.outcome === "created") return { ok: true, value: (done as { value: T }).value, replayed: false };
    if (outcome.outcome === "replayed") {
      const value = outcome.responseReference === null ? null : await reload(outcome.responseReference);
      return value === null ? missing : { ok: true, value, replayed: true };
    }
    return { ok: false, error: idempotencyFailure(outcome.outcome) as DocumentError };
  } catch (error) {
    if (error instanceof DocumentRuleError) return { ok: false, error: error.detail };
    if (error instanceof CaseRuleError) return fail("unknown_actor", error.message);
    throw error;
  }
}

export const STORAGE_FULL: DocumentError = {
  code: "storage_full",
  message: "New files cannot be added because storage is nearly full. Tell your administrator."
};

/** A courtesy limit, not a security one: simultaneous requests can pass it slightly. */
export async function refuseTooMany(client: PoolClient, staffId: string, at: string): Promise<void> {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM document_version
      WHERE uploaded_by = $1 AND created_at > $2::timestamptz - interval '1 hour'`,
    [staffId, at]
  );
  if ((rows[0]?.count ?? 0) >= DOCUMENT_UPLOADS_PER_HOUR) {
    refuse("too_many_uploads", "You have added many documents this hour. Try again later.");
  }
}

export async function lockDocument(client: PoolClient, tenantId: string, documentId: string): Promise<void> {
  const { rowCount } = await client.query(`SELECT 1 FROM document WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, documentId]);
  if (rowCount !== 1) throw new DocumentRuleError(NOT_FOUND);
}

async function recordLink(
  client: PoolClient, principal: Principal, tenantId: string, documentId: string,
  action: "document.linked" | "document.unlinked", linkId: string, link: LinkTarget, correlationId: string | null
): Promise<void> {
  const { actor } = by(principal);
  await appendAuditEvent(client, {
    scope: "TENANT", tenantId, eventType: "BUSINESS_CONTROL", action, outcome: "SUCCEEDED", actor,
    resourceType: "DOCUMENT", resourceId: documentId, correlationId, sourceModule: SOURCE,
    metadata: { link_id: linkId, linked_type: link.linkedType, linked_id: link.linkedId }
  });
}

/** Caller holds the document lock and has checked access. False when already linked. */
export async function insertLink(
  client: PoolClient, principal: Principal, tenantId: string, documentId: string,
  link: LinkTarget, staffId: string, at: string, correlationId: string | null
): Promise<string | null> {
  const linkId = randomUUID();
  const { rowCount } = await client.query(
    `INSERT INTO document_link (id, tenant_id, document_id, linked_type, linked_id, added_by, added_at)
     SELECT $1, $2, $3, $4::text, $5::text, $6, $7
      WHERE NOT EXISTS (SELECT 1 FROM document_link
                         WHERE tenant_id = $2 AND document_id = $3 AND linked_type = $4 AND linked_id = $5 AND removed_at IS NULL)`,
    [linkId, tenantId, documentId, link.linkedType, link.linkedId, staffId, at]
  );
  if (rowCount !== 1) return null;
  await recordLink(client, principal, tenantId, documentId, "document.linked", linkId, link, correlationId);
  return linkId;
}

interface StoredFile {
  object_key: string;
  size_bytes: string;
  sha256: Buffer;
  key_id: string;
  wrapped_key: Buffer;
  nonce: Buffer;
}

type Work = Omit<DocumentService, "listTypes" | "create" | "findUpload" | "storeContent">;

export function createDocumentWork(options: {
  pool: Pool;
  store: Pick<DocumentStore, "get">;
  keys: MasterKeys;
  access: DocumentAccess;
  space?: DocumentSpace;
}): Work {
  const { pool, store, keys, access, space } = options;

  /** For display only: a customer nobody can confirm right now is simply left out. */
  const visible = async (check: Promise<unknown>): Promise<boolean> => {
    try {
      return Boolean(await check);
    } catch {
      return false;
    }
  };

  async function sameFiles(principal: Principal, tenantId: string, documentId: string, memo: CustomerMemo): Promise<Map<string, string[]>> {
    const { rows } = await pool.query<{ version_id: string; other: string }>(
      `SELECT DISTINCT v.id AS version_id, o.document_id AS other
         FROM document_version v
         JOIN document_version o ON o.tenant_id = v.tenant_id AND o.sha256 = v.sha256 AND o.document_id <> v.document_id
        WHERE v.tenant_id = $1 AND v.document_id = $2 AND v.sha256 IS NOT NULL
        ORDER BY other LIMIT 50`,
      [tenantId, documentId]
    );
    const allowed = new Map<string, boolean>();
    const result = new Map<string, string[]>();
    for (const { version_id: version, other } of rows) {
      if (!allowed.has(other)) allowed.set(other, await visible(access.open(principal, tenantId, other, memo)));
      if (allowed.get(other) === true) result.set(version, [...(result.get(version) ?? []), other]);
    }
    return result;
  }

  async function recordDownload(
    principal: Principal, tenantId: string, documentId: string, versionId: string, correlationId: string,
    outcome: "SUCCEEDED" | "DENIED" | "FAILED", why?: string
  ): Promise<void> {
    const { actor } = by(principal);
    await recordAuditEvent(pool, {
      scope: "TENANT", tenantId, eventType: "DATA_ACCESS", action: "document.download", outcome, actor,
      resourceType: "DOCUMENT", resourceId: documentId, correlationId, sourceModule: SOURCE,
      metadata: { document_version_id: versionId, ...(why === undefined ? {} : { why }) }
    });
  }

  return {
    async list(principal, tenantId, query) {
      if (!hasPermission(principal, "document.view")) return denied;
      const values: unknown[] = [tenantId, principal.subject, hasPermission(principal, "document.view_restricted")];
      const value = (entry: unknown): string => `$${values.push(entry)}`;
      const where = [
        "d.tenant_id = $1",
        `($3::boolean OR d.classification <> 'RESTRICTED' OR EXISTS (
            SELECT 1 FROM staff_user s WHERE s.tenant_id = d.tenant_id AND s.external_subject = $2
               AND (s.id = d.created_by OR EXISTS (SELECT 1 FROM document_version o WHERE o.document_id = d.id AND o.uploaded_by = s.id))))`
      ];
      const current = "l.tenant_id = d.tenant_id AND l.document_id = d.id AND l.removed_at IS NULL";
      if (query.link !== null) {
        if (!(await access.canOpenLink(principal, tenantId, query.link))) {
          return fail("linked_record_not_found", "The record was not found.");
        }
        where.push(`EXISTS (SELECT 1 FROM document_link l WHERE ${current} AND l.linked_type = ${value(query.link.linkedType)} AND l.linked_id = ${value(query.link.linkedId)})`);
      } else {
        // Without a record to list for, only links that TOVARYN can judge itself
        // count. Asking the core banking system about every customer would be slow,
        // and paging past the hidden ones would show that they exist.
        const paths: string[] = [];
        if (hasPermission(principal, "case.view")) {
          paths.push(`(l.linked_type = 'CASE' AND EXISTS (SELECT 1 FROM ${casesFor(principal, tenantId, value)} c WHERE c.visible AND c.id::text = lower(l.linked_id)))`);
        }
        if (hasPermission(principal, "request.view")) {
          const branch = principal.branchIds.length === 0 ? "" : ` AND (r.branch_reference IS NULL OR r.branch_reference = ANY(${value(principal.branchIds)}::text[]))`;
          paths.push(`(l.linked_type = 'REQUEST' AND EXISTS (SELECT 1 FROM operational_request r WHERE r.tenant_id = l.tenant_id AND r.id::text = lower(l.linked_id)${branch}))`);
        }
        if (paths.length === 0) return { ok: true, value: { items: [], nextCursor: null }, replayed: false };
        where.push(`EXISTS (SELECT 1 FROM document_link l WHERE ${current} AND (${paths.join(" OR ")}))`);
      }
      if (query.documentType !== null) where.push(`d.document_type = ${value(query.documentType)}`);
      if (query.checkState !== null) where.push(`cur.check_state = ${value(query.checkState)}`);
      if (query.expiresBefore !== null) where.push(`cur.expiry_date < ${value(query.expiresBefore)}::date`);
      if (query.cursor !== null) where.push(`(d.created_at, d.id) < (${value(query.cursor.at)}::timestamptz, ${value(query.cursor.id)}::uuid)`);

      const { rows } = await pool.query<{
        id: string; document_type: string; label: string; classification: string; title: string; created_at: Date;
        current_id: string | null; latest_id: string;
      }>(
        `SELECT d.id, d.document_type, t.label, d.classification, d.title, d.created_at, cur.id AS current_id, latest.id AS latest_id
           FROM document d
           JOIN document_type t ON t.tenant_id = d.tenant_id AND t.code = d.document_type
           JOIN LATERAL (SELECT id FROM document_version WHERE document_id = d.id ORDER BY version_number DESC LIMIT 1) latest ON true
           LEFT JOIN LATERAL (SELECT id, check_state, expiry_date FROM document_version
                               WHERE document_id = d.id AND content_state = 'AVAILABLE' ORDER BY version_number DESC LIMIT 1) cur ON true
          WHERE ${where.join(" AND ")}
          ORDER BY d.created_at DESC, d.id DESC LIMIT ${value(query.limit + 1)}`,
        values
      );
      const page = rows.slice(0, query.limit);
      const versions = await pool.query<VersionRow>(`${VERSION_SELECT} WHERE v.tenant_id = $1 AND v.id = ANY($2::uuid[])`, [
        tenantId, page.flatMap((row) => (row.current_id === null ? [row.latest_id] : [row.latest_id, row.current_id]))
      ]);
      const byId = new Map(versions.rows.map((row) => [row.id, toVersion(row)]));
      const items = page.map((row): DocumentSummary => ({
        documentId: row.id,
        documentType: row.document_type,
        documentTypeLabel: row.label,
        classification: row.classification as DocumentClassification,
        title: row.title,
        createdAt: row.created_at.toISOString(),
        currentVersion: row.current_id === null ? null : (byId.get(row.current_id) as DocumentVersion),
        latestVersion: byId.get(row.latest_id) as DocumentVersion
      }));
      const last = items.at(-1);
      const nextCursor = rows.length > query.limit && last !== undefined ? { at: last.createdAt, id: last.documentId } : null;
      return { ok: true, value: { items, nextCursor }, replayed: false };
    },

    async get(principal, tenantId, documentId) {
      const memo: CustomerMemo = new Map();
      if ((await access.open(principal, tenantId, documentId, memo)) === null) return null;
      const document = await loadDocument(pool, tenantId, documentId);
      if (document === null) return null;
      const links: DocumentLink[] = [];
      for (const link of document.links) {
        if (await visible(access.canOpenLink(principal, tenantId, link, memo))) links.push(link);
      }
      const same = await sameFiles(principal, tenantId, documentId, memo);
      const versions = document.versions.map((version) => ({ ...version, sameFileAs: same.get(version.versionId) ?? [] }));
      const find = (version: DocumentVersion | null) => versions.find((entry) => entry.versionId === version?.versionId) ?? null;
      return {
        ...document, links, versions,
        currentVersion: find(document.currentVersion),
        latestVersion: find(document.latestVersion) as DocumentVersion
      };
    },

    async readContent(principal, tenantId, documentId, versionId, correlationId) {
      if (!UUID.test(documentId) || !UUID.test(versionId)) return missing;
      const document = await access.open(principal, tenantId, documentId);
      const version = await loadVersion(pool, tenantId, documentId, versionId);
      if (version === null) return missing;
      const record = (outcome: "SUCCEEDED" | "DENIED" | "FAILED", why?: string) =>
        recordDownload(principal, tenantId, documentId, versionId, correlationId, outcome, why);

      if (document === null) {
        await record("DENIED", "not_visible");
        return missing;
      }
      if (!mayOpenFile(principal, document.classification, version.uploaded_by_subject)) {
        await record("DENIED", "restricted");
        return fail("restricted", "This file is restricted, and someone else uploaded it.");
      }
      if (version.content_state !== "AVAILABLE") {
        await record("DENIED", version.content_state.toLowerCase());
        return fail("invalid_state", "This file cannot be opened. Only a file that passed its virus check can.");
      }

      const { rows } = await pool.query<StoredFile>(
        `SELECT object_key, size_bytes, sha256, key_id, wrapped_key, nonce FROM document_version WHERE tenant_id = $1 AND id = $2`,
        [tenantId, versionId]
      );
      const file = rows[0] as StoredFile;
      let bytes: Buffer;
      try {
        const sealed = await store.get(file.object_key, Number(file.size_bytes) + 16);
        bytes = openFile(keys, tenantId, versionId, { bytes: sealed, keyId: file.key_id, wrappedKey: file.wrapped_key, nonce: file.nonce });
        if (!createHash("sha256").update(bytes).digest().equals(file.sha256)) throw new DocumentIntegrityError();
      } catch (error) {
        const { name, type } = (error ?? {}) as { name?: string; type?: string };
        const altered = name === "DocumentIntegrityError" || (name === "DocumentStoreError" && (type === "not_found" || type === "invalid_response"));
        await record("FAILED", altered ? "file_not_opened" : "storage");
        if (!altered) throw error;
        return fail("file_unreadable", "The stored file is missing or has been changed, so it was not sent. Tell your administrator.");
      }
      // Last, and before anything is sent: no record, no file.
      await record("SUCCEEDED");
      return { ok: true, value: { bytes, mediaType: version.media_type as DocumentMediaType, originalName: version.original_name }, replayed: false };
    },

    async addVersion(principal, tenantId, documentId, request, idempotency, correlationId) {
      if (!hasPermission(principal, "document.upload")) return denied;
      if ((await access.open(principal, tenantId, documentId)) === null) return missing;
      return once(pool, principal, tenantId, idempotency, async (client) => {
        const staffId = await staffIdFor(client, tenantId, principal.subject);
        await lockDocument(client, tenantId, documentId);
        const { rows } = await client.query<{ expiry_rule: string; next: number }>(
          `SELECT t.expiry_rule, (SELECT max(version_number) + 1 FROM document_version WHERE document_id = d.id) AS next
             FROM document d JOIN document_type t ON t.tenant_id = d.tenant_id AND t.code = d.document_type
            WHERE d.tenant_id = $1 AND d.id = $2`,
          [tenantId, documentId]
        );
        const { expiry_rule: rule, next } = rows[0] as { expiry_rule: string; next: number };
        const expiry = expiryError(rule as ExpiryRule, request.expiryDate);
        if (expiry !== null) throw new DocumentRuleError(expiry);
        await refuseTooMany(client, staffId, idempotency.at);
        if (!(await hasRoom(space))) throw new DocumentRuleError(STORAGE_FULL);

        const versionId = randomUUID();
        await client.query(
          `INSERT INTO document_version (id, tenant_id, document_id, version_number, original_name, issue_date, expiry_date, uploaded_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [versionId, tenantId, documentId, next, request.originalName, request.issueDate, request.expiryDate, staffId, idempotency.at]
        );
        await recordDocumentChange(client, {
          ...by(principal), tenantId, documentId, versionId, at: idempotency.at, correlationId,
          action: "document.version_added", contentState: "AWAITING_CONTENT", metadata: { version_number: next }
        });
        return { reference: versionId, value: toVersion((await loadVersion(client, tenantId, documentId, versionId)) as VersionRow) };
      }, async (reference) => {
        const row = await loadVersion(pool, tenantId, documentId, reference);
        return row === null ? null : toVersion(row);
      });
    },

    async decide(principal, tenantId, documentId, versionId, decision, idempotency, correlationId) {
      if (!hasPermission(principal, "document.verify")) return denied;
      if (!UUID.test(versionId)) return missing;
      const document = await access.open(principal, tenantId, documentId);
      const before = document === null ? null : await loadVersion(pool, tenantId, documentId, versionId);
      if (document === null || before === null) return missing;
      if (before.uploaded_by_subject === principal.subject) {
        return fail("own_upload", "You uploaded this file, so someone else must check it.");
      }
      if (!mayOpenFile(principal, document.classification, before.uploaded_by_subject)) {
        return fail("restricted", "This file is restricted, and someone else uploaded it.");
      }
      const reload = async (): Promise<DocumentVersion | null> => {
        const row = await loadVersion(pool, tenantId, documentId, versionId);
        return row === null ? null : toVersion(row);
      };
      return once(pool, principal, tenantId, idempotency, async (client) => {
        if (before.content_state !== "AVAILABLE") refuse("invalid_state", "Only a file that passed its virus check can be checked.");
        const from = before.check_state as CheckState;
        if (from === "REJECTED" || from === decision.state) refuse("invalid_state", `This file is already ${from.toLowerCase()}.`);
        if (decision.state === "VERIFIED" && isExpired(before.expiry_date, new Date(idempotency.at))) {
          refuse("invalid_state", "This document has expired, so it cannot be verified.");
        }
        const staffId = await staffIdFor(client, tenantId, principal.subject);
        const { rowCount } = await client.query(
          `UPDATE document_version SET check_state = $4, checked_by = $5, checked_at = $6, check_reason = $7
            WHERE tenant_id = $1 AND id = $2 AND check_state = $3 AND content_state = 'AVAILABLE'`,
          [tenantId, versionId, from, decision.state, staffId, idempotency.at, decision.reason]
        );
        if (rowCount !== 1) refuse("invalid_state", "Someone else has just decided on this file. Reload to see it.");
        await recordDocumentChange(client, {
          ...by(principal), tenantId, documentId, versionId, at: idempotency.at, correlationId,
          action: decision.state === "VERIFIED" ? "document.verified" : "document.rejected",
          contentState: "AVAILABLE", checkState: decision.state, metadata: { from }
        });
        return { reference: versionId, value: toVersion((await loadVersion(client, tenantId, documentId, versionId)) as VersionRow) };
      }, reload);
    },

    async link(principal, tenantId, documentId, link, idempotency, correlationId) {
      if (!hasPermission(principal, "document.link" satisfies Permission)) return denied;
      if ((await access.open(principal, tenantId, documentId)) === null) return missing;
      if (!(await access.canOpenLink(principal, tenantId, link))) return fail("linked_record_not_found", "The record to link to was not found.");
      return once(pool, principal, tenantId, idempotency, async (client) => {
        const staffId = await staffIdFor(client, tenantId, principal.subject);
        await lockDocument(client, tenantId, documentId);
        const linkId = await insertLink(client, principal, tenantId, documentId, link, staffId, idempotency.at, correlationId)
          ?? refuse("invalid_state", "This document is already linked to that record.");
        return { reference: linkId, value: (await loadLink(client, tenantId, documentId, linkId)) as DocumentLink };
      }, (reference) => loadLink(pool, tenantId, documentId, reference));
    },

    async unlink(principal, tenantId, documentId, linkId, reason, idempotency, correlationId) {
      if (!hasPermission(principal, "document.link")) return denied;
      if (!UUID.test(linkId) || (await access.open(principal, tenantId, documentId)) === null) return missing;
      const seen = await loadLink(pool, tenantId, documentId, linkId);
      if (seen === null || !(await access.canOpenLink(principal, tenantId, seen))) return missing;
      return once(pool, principal, tenantId, idempotency, async (client) => {
        const staffId = await staffIdFor(client, tenantId, principal.subject);
        await lockDocument(client, tenantId, documentId);
        const link = (await loadLink(client, tenantId, documentId, linkId)) as DocumentLink;
        if (link.removedAt !== null) refuse("invalid_state", "This link has already been removed.");
        const { rows } = await client.query<{ links: number; evidence: boolean }>(
          `SELECT (SELECT count(*)::int FROM document_link WHERE tenant_id = $1 AND document_id = $2 AND removed_at IS NULL) AS links,
                  $3::text = 'CASE' AND EXISTS (
                    SELECT 1 FROM case_evidence e JOIN document_version v ON v.tenant_id = e.tenant_id AND v.id = e.document_version_id
                     WHERE e.tenant_id = $1 AND v.document_id = $2 AND e.case_id::text = lower($4::text)) AS evidence`,
          [tenantId, documentId, link.linkedType, link.linkedId]
        );
        if (rows[0]?.evidence === true) refuse("invalid_state", "This case uses the document as evidence, so the link must stay.");
        if ((rows[0]?.links ?? 0) <= 1) refuse("invalid_state", "This is the only record the document is linked to. Link it to another first.");
        await client.query(
          `UPDATE document_link SET removed_by = $3, removed_at = $4, removed_reason = $5 WHERE tenant_id = $1 AND id = $2`,
          [tenantId, linkId, staffId, idempotency.at, reason]
        );
        await recordLink(client, principal, tenantId, documentId, "document.unlinked", linkId, link, correlationId);
        return { reference: linkId, value: (await loadLink(client, tenantId, documentId, linkId)) as DocumentLink };
      }, (reference) => loadLink(pool, tenantId, documentId, reference));
    }
  };
}
