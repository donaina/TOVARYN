// Case annotations (ticket B25b): internal comments and append-only evidence.
//
// Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md
// BANKOS-CASE-160/161/180/181 and the reviewed B25b decisions:
//
//   * comments are internal only; customer-facing communication is B27
//   * both annotations require their own capability (`case.comment`,
//     `case.evidence`) and are refused once the case is CLOSED
//   * evidence is a reference to the Enterprise Document platform, never bytes
//     copied into TOVARYN, and the database rejects UPDATE/DELETE/TRUNCATE
//   * every addition is audited in the same transaction
//   * keyed POSTs are idempotent, using the same claim/transaction machinery as
//     the case lifecycle (docs/06-API/05-Idempotency.md §26/§32)
//
// Pagination is oldest-first keyset: a thread reads naturally in order, and the
// cursor is the same opaque, unsigned shape as the case list (§44).

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind } from "../domain/audit.js";
import {
  ANNOTATION_PAGE_LIMIT_MAX,
  annotationClosureError,
  authorizeCaseComment,
  authorizeCaseEvidence,
  commentBodyError,
  evidenceInputError,
  type AddCaseCommentRequest,
  type AddCaseEvidenceRequest,
  type AnnotationQuery,
  type CaseComment,
  type CaseCommentOutcome,
  type CaseCommentPage,
  type CaseEvidence,
  type CaseEvidenceOutcome,
  type CaseEvidencePage,
  type CommentPurpose,
  type CommentVisibility
} from "../domain/case-annotations.js";
import type { CaseIdempotency, CaseService } from "../domain/case.js";
import { hasPermission } from "../auth/authorize.js";
import { appendAuditEvent } from "./audit-store.js";
import { canSeeCase, HiddenCaseError, openForReading, readCaseAccess, recordRestrictedAccess, requireVisible } from "./case-access.js";
import {
  CaseRuleError,
  claimFor,
  idempotencyFailure,
  runInTransaction,
  staffIdFor,
  type CaseQueryable
} from "./case-support.js";
import { mayOpenFile, type DocumentAccess } from "./document-access.js";
import { insertLink, lockDocument } from "./document-work.js";
import { withIdempotency } from "./idempotency-store.js";

const COMMENT_SELECT = `
  c.id, c.tenant_id, c.case_id, c.visibility, c.purpose, c.body, c.created_at,
  author.external_subject AS author_subject`;

const COMMENT_FROM = `
  FROM case_comment c
  JOIN staff_user author ON author.id = c.author_id`;

const EVIDENCE_SELECT = `
  e.id, e.tenant_id, e.case_id, e.document_reference, e.document_version_id, v.document_id, e.title, e.note, e.added_at,
  adder.external_subject AS added_by_subject`;

const EVIDENCE_FROM = `
  FROM case_evidence e
  JOIN staff_user adder ON adder.id = e.added_by
  LEFT JOIN document_version v ON v.tenant_id = e.tenant_id AND v.id = e.document_version_id`;

interface CommentRow {
  id: string;
  tenant_id: string;
  case_id: string;
  visibility: string;
  purpose: string;
  body: string;
  created_at: Date;
  author_subject: string;
}

interface EvidenceRow {
  id: string;
  tenant_id: string;
  case_id: string;
  document_reference: string;
  document_version_id: string | null;
  document_id: string | null;
  title: string;
  note: string | null;
  added_at: Date;
  added_by_subject: string;
}

function toComment(row: CommentRow): CaseComment {
  return {
    commentId: row.id,
    tenantId: row.tenant_id,
    caseId: row.case_id,
    visibility: row.visibility as CommentVisibility,
    purpose: row.purpose as CommentPurpose,
    body: row.body,
    authorSubject: row.author_subject,
    createdAt: row.created_at.toISOString()
  };
}

function toEvidence(row: EvidenceRow): CaseEvidence {
  return {
    evidenceId: row.id,
    tenantId: row.tenant_id,
    caseId: row.case_id,
    documentReference: row.document_reference,
    documentId: row.document_id,
    documentVersionId: row.document_version_id,
    title: row.title,
    note: row.note,
    addedBySubject: row.added_by_subject,
    addedAt: row.added_at.toISOString()
  };
}

async function loadComment(
  db: CaseQueryable,
  tenantId: string,
  caseId: string,
  commentId: string
): Promise<CaseComment | null> {
  const { rows } = await db.query(
    `SELECT ${COMMENT_SELECT} ${COMMENT_FROM}
      WHERE c.id = $1 AND c.tenant_id = $2 AND c.case_id = $3`,
    [commentId, tenantId, caseId]
  );
  const row = rows[0] as CommentRow | undefined;
  return row === undefined ? null : toComment(row);
}

async function loadEvidence(
  db: CaseQueryable,
  tenantId: string,
  caseId: string,
  evidenceId: string
): Promise<CaseEvidence | null> {
  const { rows } = await db.query(
    `SELECT ${EVIDENCE_SELECT} ${EVIDENCE_FROM}
      WHERE e.id = $1 AND e.tenant_id = $2 AND e.case_id = $3`,
    [evidenceId, tenantId, caseId]
  );
  const row = rows[0] as EvidenceRow | undefined;
  return row === undefined ? null : toEvidence(row);
}

function actorOf(principal: Principal) {
  return { type: actorTypeForIdentityKind(principal.kind), id: principal.subject };
}

function isEvidenceDuplicate(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505" &&
    (error as { constraint?: unknown }).constraint === "case_evidence_document_unique"
  );
}

// ── Commands ─────────────────────────────────────────────────────────────────

async function addCommentInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  caseId: string,
  request: AddCaseCommentRequest,
  at: string
): Promise<CaseComment> {
  // Locked, so the case cannot move out of this person's sight meanwhile.
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, true));

  // Authorization first, then the state and value rules, so a denial is a denial
  // and not a state disclosure (the same order as the lifecycle commands).
  const decision = authorizeCaseComment(principal, target);
  if (!decision.allowed) {
    throw new CaseRuleError({
      code: decision.reason,
      message: "Not authorized to comment on this case."
    });
  }

  const closed = annotationClosureError(target);
  if (closed !== null) throw new CaseRuleError(closed);

  const invalid = commentBodyError(request.body);
  if (invalid !== null) throw new CaseRuleError(invalid);

  const authorId = await staffIdFor(client, tenantId, principal.subject);
  const commentId = randomUUID();

  await client.query(
    `INSERT INTO case_comment (id, tenant_id, case_id, author_id, visibility, body, created_at)
     VALUES ($1, $2, $3, $4, 'INTERNAL', $5, $6)`,
    [commentId, tenantId, caseId, authorId, request.body, new Date(at)]
  );

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action: "case.comment_added",
    outcome: "SUCCEEDED",
    actor: actorOf(principal),
    resourceType: "CASE",
    resourceId: caseId,
    sourceModule: "tovaryn-api",
    // The body is deliberately absent: audit metadata must not become a second,
    // less-protected copy of case content.
    metadata: { comment_id: commentId, visibility: "INTERNAL" }
  });

  const comment = await loadComment(client, tenantId, caseId, commentId);
  if (comment === null) throw new Error("inserted comment could not be read back");
  return comment;
}

/**
 * The document behind a piece of evidence (W4.3). Asked before the transaction,
 * because a customer's document may need the core banking system's answer.
 */
async function findEvidenceDocument(
  pool: Pool, documents: DocumentAccess | undefined, principal: Principal, tenantId: string, versionId: string
): Promise<string> {
  const missing = new CaseRuleError({ code: "evidence_document_not_found", message: "The document was not found." });
  if (documents === undefined) throw missing;
  const { rows } = await pool.query<{ document_id: string; content_state: string; uploaded_by: string }>(
    `SELECT v.document_id, v.content_state, s.external_subject AS uploaded_by
       FROM document_version v JOIN staff_user s ON s.id = v.uploaded_by
      WHERE v.tenant_id = $1 AND v.id = $2`,
    [tenantId, versionId]
  );
  const version = rows[0];
  const document = version === undefined ? null : await documents.open(principal, tenantId, version.document_id);
  if (version === undefined || document === null || !mayOpenFile(principal, document.classification, version.uploaded_by)) throw missing;
  if (version.content_state !== "AVAILABLE") {
    throw new CaseRuleError({ code: "evidence_document_not_ready", message: "Only a file that passed its virus check can be evidence." });
  }
  return version.document_id;
}

/** Evidence must stay readable from its case, so the two are linked together. */
async function linkEvidenceDocument(
  client: PoolClient, principal: Principal, tenantId: string, caseId: string, documentId: string, staffId: string, at: string
): Promise<void> {
  await lockDocument(client, tenantId, documentId);
  const linkId = await insertLink(client, principal, tenantId, documentId, { linkedType: "CASE", linkedId: caseId }, staffId, at, null);
  if (linkId !== null && !hasPermission(principal, "document.link")) {
    throw new CaseRuleError({ code: "evidence_link_denied", message: "This document is not linked to the case yet, and you may not link documents." });
  }
}

async function addEvidenceInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  caseId: string,
  request: AddCaseEvidenceRequest,
  at: string,
  documentId: string | null
): Promise<CaseEvidence> {
  // Locked, so the case cannot move out of this person's sight meanwhile.
  const target = requireVisible(await readCaseAccess(client, principal, tenantId, caseId, true));

  const decision = authorizeCaseEvidence(principal, target);
  if (!decision.allowed) {
    throw new CaseRuleError({
      code: decision.reason,
      message: "Not authorized to add evidence to this case."
    });
  }

  const closed = annotationClosureError(target);
  if (closed !== null) throw new CaseRuleError(closed);

  const invalid = evidenceInputError(request);
  if (invalid !== null) throw new CaseRuleError(invalid);

  const addedBy = await staffIdFor(client, tenantId, principal.subject);
  const evidenceId = randomUUID();
  if (documentId !== null) await linkEvidenceDocument(client, principal, tenantId, caseId.toLowerCase(), documentId, addedBy, at);

  try {
    await client.query(
      `INSERT INTO case_evidence
         (id, tenant_id, case_id, document_reference, title, note, added_by, added_at, document_version_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        evidenceId,
        tenantId,
        caseId,
        request.documentReference,
        request.title,
        request.note ?? null,
        addedBy,
        new Date(at),
        request.documentVersionId ?? null
      ]
    );
  } catch (error) {
    // A duplicate is a business conflict, not a database accident: the same
    // document is already attached. The transaction must roll back so the
    // idempotency claim is not left describing a failed effect.
    if (isEvidenceDuplicate(error)) {
      throw new CaseRuleError({
        code: "evidence_duplicate",
        message: "This document is already attached to the case."
      });
    }
    throw error;
  }

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action: "case.evidence_added",
    outcome: "SUCCEEDED",
    actor: actorOf(principal),
    resourceType: "CASE",
    resourceId: caseId,
    sourceModule: "tovaryn-api",
    metadata: {
      evidence_id: evidenceId,
      document_reference: request.documentReference,
      ...(documentId === null ? {} : { document_id: documentId })
    }
  });

  const evidence = await loadEvidence(client, tenantId, caseId, evidenceId);
  if (evidence === null) throw new Error("inserted evidence could not be read back");
  return evidence;
}

// ── Service methods ──────────────────────────────────────────────────────────

type AnnotationMethods = Pick<
  CaseService,
  "addComment" | "listComments" | "addEvidence" | "listEvidence"
>;

export function createCaseAnnotationMethods(pool: Pool, documents?: DocumentAccess): AnnotationMethods {
  async function addComment(
    principal: Principal,
    tenantId: string,
    caseId: string,
    request: AddCaseCommentRequest,
    idempotency?: CaseIdempotency
  ): Promise<CaseCommentOutcome> {
    try {
      if (idempotency === undefined) {
        const comment = await runInTransaction(pool, (client) =>
          addCommentInClient(client, principal, tenantId, caseId, request, new Date().toISOString())
        );
        return { ok: true, comment };
      }

      let added: CaseComment | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          added = await addCommentInClient(
            client,
            principal,
            tenantId,
            caseId,
            request,
            idempotency.at
          );
          return { requestId: null, responseReference: added.commentId };
        }
      );

      if (outcome.outcome === "created") {
        if (added !== undefined) return { ok: true, comment: added };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        if (outcome.responseReference === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed comment was not found." } };
        }
        const comment = await loadComment(pool, tenantId, caseId, outcome.responseReference);
        if (comment === null || !(await canSeeCase(pool, principal, tenantId, caseId))) {
          return { ok: false, error: { code: "not_found", message: "The replayed comment was not found." } };
        }
        return { ok: true, comment, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      await noteRefusal(error, principal, tenantId, caseId, "add_comment", idempotency);
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  async function addEvidence(
    principal: Principal,
    tenantId: string,
    caseId: string,
    request: AddCaseEvidenceRequest,
    idempotency?: CaseIdempotency
  ): Promise<CaseEvidenceOutcome> {
    try {
      const documentId = request.documentVersionId === undefined
        ? null
        : await findEvidenceDocument(pool, documents, principal, tenantId, request.documentVersionId);
      if (idempotency === undefined) {
        const evidence = await runInTransaction(pool, (client) =>
          addEvidenceInClient(client, principal, tenantId, caseId, request, new Date().toISOString(), documentId)
        );
        return { ok: true, evidence };
      }

      let added: CaseEvidence | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          added = await addEvidenceInClient(
            client,
            principal,
            tenantId,
            caseId,
            request,
            idempotency.at,
            documentId
          );
          return { requestId: null, responseReference: added.evidenceId };
        }
      );

      if (outcome.outcome === "created") {
        if (added !== undefined) return { ok: true, evidence: added };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        if (outcome.responseReference === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed evidence was not found." } };
        }
        const evidence = await loadEvidence(pool, tenantId, caseId, outcome.responseReference);
        if (evidence === null || !(await canSeeCase(pool, principal, tenantId, caseId))) {
          return { ok: false, error: { code: "not_found", message: "The replayed evidence was not found." } };
        }
        return { ok: true, evidence, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      await noteRefusal(error, principal, tenantId, caseId, "add_evidence", idempotency);
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  async function noteRefusal(
    error: unknown, principal: Principal, tenantId: string, caseId: string, part: string, idempotency?: CaseIdempotency
  ): Promise<void> {
    if (error instanceof HiddenCaseError && error.restricted) {
      await recordRestrictedAccess(pool, principal, tenantId, caseId, "DENIED", part, idempotency?.correlationId ?? null);
    }
  }

  async function opened(principal: Principal, query: AnnotationQuery, part: string): Promise<boolean> {
    const found = await readCaseAccess(pool, principal, query.tenantId, query.caseId);
    return (await openForReading(pool, principal, query.tenantId, query.caseId, found, part, query.correlationId ?? null)) !== null;
  }

  function assertLimit(limit: number): void {
    if (!Number.isInteger(limit) || limit < 1 || limit > ANNOTATION_PAGE_LIMIT_MAX) {
      throw new RangeError(
        `annotation query limit must be between 1 and ${ANNOTATION_PAGE_LIMIT_MAX}`
      );
    }
  }

  async function listComments(principal: Principal, query: AnnotationQuery): Promise<CaseCommentPage | null> {
    assertLimit(query.limit);
    if (!(await opened(principal, query, "comments"))) return null;

    const conditions = ["c.tenant_id = $1", "c.case_id = $2"];
    const values: unknown[] = [query.tenantId, query.caseId];
    if (query.cursor !== null) {
      values.push(new Date(query.cursor.at), query.cursor.id);
      conditions.push(`(c.created_at, c.id) > ($${values.length - 1}, $${values.length})`);
    }
    values.push(query.limit + 1);

    const { rows } = await pool.query(
      `SELECT ${COMMENT_SELECT} ${COMMENT_FROM}
        WHERE ${conditions.join(" AND ")}
        ORDER BY c.created_at, c.id
        LIMIT $${values.length}`,
      values
    );

    const fetched = (rows as CommentRow[]).map(toComment);
    const hasMore = fetched.length > query.limit;
    const comments = hasMore ? fetched.slice(0, query.limit) : fetched;
    const last = comments.at(-1);

    return {
      comments,
      nextCursor:
        hasMore && last !== undefined
          ? { at: last.createdAt, id: last.commentId }
          : null
    };
  }

  async function listEvidence(principal: Principal, query: AnnotationQuery): Promise<CaseEvidencePage | null> {
    assertLimit(query.limit);
    if (!(await opened(principal, query, "evidence"))) return null;

    const conditions = ["e.tenant_id = $1", "e.case_id = $2"];
    const values: unknown[] = [query.tenantId, query.caseId];
    if (query.cursor !== null) {
      values.push(new Date(query.cursor.at), query.cursor.id);
      conditions.push(`(e.added_at, e.id) > ($${values.length - 1}, $${values.length})`);
    }
    values.push(query.limit + 1);

    const { rows } = await pool.query(
      `SELECT ${EVIDENCE_SELECT} ${EVIDENCE_FROM}
        WHERE ${conditions.join(" AND ")}
        ORDER BY e.added_at, e.id
        LIMIT $${values.length}`,
      values
    );

    const fetched = (rows as EvidenceRow[]).map(toEvidence);
    const hasMore = fetched.length > query.limit;
    const evidence = hasMore ? fetched.slice(0, query.limit) : fetched;
    const last = evidence.at(-1);

    return {
      evidence,
      nextCursor:
        hasMore && last !== undefined ? { at: last.addedAt, id: last.evidenceId } : null
    };
  }

  return { addComment, listComments, addEvidence, listEvidence };
}
