// Durable case annotations (ticket B25b).
//
// Proves the properties the route and domain cannot prove alone:
//   * comments and evidence are written with their audit event in one transaction
//   * the capability and closure gates hold at the store, not only at the boundary
//   * keyed additions replay once and leave no claim when the effect fails
//   * the same document cannot be attached twice, even concurrently
//   * PostgreSQL itself rejects UPDATE/DELETE/TRUNCATE on both tables
//   * tenant scoping and keyset pagination are real
//
// Requires DATABASE_URL:
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_case_annotation_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";

const staff = {
  author: "22222222-0000-0000-0000-000000000001",
  otherTenant: "22222222-0000-0000-0000-000000000002"
};

function principal(overrides = {}) {
  return {
    subject: "user:author",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["case.view", "case.create", "case.comment", "case.evidence"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

/** A manager is needed for the lifecycle steps that reach CLOSED. */
function manager(overrides = {}) {
  return principal({
    roles: ["staff.operations_manager"],
    permissions: [
      "case.view",
      "case.create",
      "case.update",
      "case.assign",
      "case.close",
      "case.comment",
      "case.evidence"
    ],
    ...overrides
  });
}

const request = () => ({
  caseType: "CUSTOMER_COMPLAINT",
  summary: "Customer reports a duplicate debit"
});

function idem(key, operation, fingerprint, at = "2026-10-20T10:00:00.000Z") {
  return { key, operation, fingerprint, at };
}

async function auditRows(pool) {
  const { rows } = await pool.query(
    `SELECT action, resource_type, resource_id, actor_id, metadata
       FROM audit_event ORDER BY recorded_at, id`
  );
  return rows;
}

async function createCase(service) {
  const created = await service.create(principal(), TENANT, request());
  assert.equal(created.ok, true, created.ok ? undefined : created.error.message);
  return created.view.state.caseId;
}

async function closeCase(service, caseId) {
  const base = { actor: "user:author", at: "2026-10-20T09:00:00.000Z" };
  const moves = [
    { type: "transition", targetStatus: "IN_PROGRESS", expectedVersion: 0 },
    { type: "transition", targetStatus: "RESOLVED", expectedVersion: 1, note: "Debit reversed." },
    { type: "transition", targetStatus: "CLOSED", expectedVersion: 2 }
  ];
  for (const move of moves) {
    const result = await service.command(manager(), TENANT, caseId, { ...base, ...move });
    assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  }
}

describe("case annotation store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createCaseService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(pool, "case_record, staff_user, tenant");
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $2, 'user:author', 'Author'),
         ($3, $4, 'user:author', 'Other-tenant author')`,
      [staff.author, TENANT, staff.otherTenant, OTHER_TENANT]
    );
  });

  // ── Comments ────────────────────────────────────────────────────────────────

  it("adds an internal comment and its audit event in the same transaction", async () => {
    const caseId = await createCase(service);

    const result = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "Customer called back and confirmed the debit." },
      idem("idem-comment-0001", "case.comment", "a".repeat(64))
    );
    assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
    assert.equal(result.comment.caseId, caseId);
    assert.equal(result.comment.visibility, "INTERNAL");
    assert.equal(result.comment.authorSubject, "user:author");

    const stored = await pool.query(
      `SELECT visibility, body, author_id FROM case_comment WHERE case_id = $1`,
      [caseId]
    );
    assert.equal(stored.rows.length, 1);
    assert.equal(stored.rows[0].visibility, "INTERNAL");
    assert.equal(stored.rows[0].body, "Customer called back and confirmed the debit.");
    assert.equal(stored.rows[0].author_id, staff.author);

    const audit = await auditRows(pool);
    assert.deepEqual(
      audit.map((row) => row.action),
      ["case.created", "case.comment_added"]
    );
    const commentAudit = audit.find((row) => row.action === "case.comment_added");
    assert.equal(commentAudit.resource_type, "CASE");
    assert.equal(commentAudit.resource_id, caseId);
    assert.equal(commentAudit.actor_id, "user:author");
    assert.deepEqual(commentAudit.metadata, {
      comment_id: result.comment.commentId,
      visibility: "INTERNAL"
    });
    // The body must not be copied into the audit record.
    assert.equal(JSON.stringify(commentAudit.metadata).includes("Customer called back"), false);
  });

  it("refuses a comment without the capability, and writes nothing", async () => {
    const caseId = await createCase(service);

    const result = await service.addComment(
      principal({ permissions: ["case.view", "case.evidence"] }),
      TENANT,
      caseId,
      { body: "not allowed" }
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "missing_permission");

    const rows = await pool.query(`SELECT count(*)::int AS n FROM case_comment`);
    assert.equal(rows.rows[0].n, 0);
    assert.deepEqual(
      (await auditRows(pool)).map((row) => row.action),
      ["case.created"]
    );
  });

  it("refuses a blank body at the store as well as the boundary", async () => {
    const caseId = await createCase(service);
    const result = await service.addComment(principal(), TENANT, caseId, { body: "   " });

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "comment_body_invalid");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_comment`)).rows[0].n, 0);
  });

  it("refuses a subject with no staff row", async () => {
    const caseId = await createCase(service);
    const result = await service.addComment(
      principal({ subject: "user:missing" }),
      TENANT,
      caseId,
      { body: "note" }
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "unknown_actor");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_comment`)).rows[0].n, 0);
  });

  it("applies a keyed comment once, then replays the same comment", async () => {
    const caseId = await createCase(service);
    const key = "idem-comment-0002";
    const fingerprint = "b".repeat(64);

    const first = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "one" },
      idem(key, "case.comment", fingerprint)
    );
    assert.equal(first.ok, true);
    assert.equal(first.replayed, undefined);

    const second = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "one" },
      idem(key, "case.comment", fingerprint)
    );
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.comment.commentId, first.comment.commentId);

    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_comment`)).rows[0].n, 1);
    assert.deepEqual(
      (await auditRows(pool)).map((row) => row.action),
      ["case.created", "case.comment_added"]
    );

    const record = await pool.query(
      `SELECT status, expires_at, request_id, response_reference
         FROM idempotency_record WHERE idempotency_key = $1`,
      [key]
    );
    assert.equal(record.rows[0].status, "COMPLETED");
    assert.equal(record.rows[0].expires_at, null);
    assert.equal(record.rows[0].request_id, null);
    assert.equal(record.rows[0].response_reference, first.comment.commentId);
  });

  it("refuses the same key with a different comment body", async () => {
    const caseId = await createCase(service);
    const key = "idem-comment-0003";

    const first = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "one" },
      idem(key, "case.comment", "c".repeat(64))
    );
    assert.equal(first.ok, true);

    const second = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "two" },
      idem(key, "case.comment", "d".repeat(64))
    );
    assert.equal(second.ok, false);
    assert.equal(second.error.code, "idempotency_conflict");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_comment`)).rows[0].n, 1);
  });

  it("a failed keyed comment leaves no claim, so a corrected retry can succeed", async () => {
    const caseId = await createCase(service);
    const key = "idem-comment-0004";

    const failed = await service.addComment(
      principal({ permissions: ["case.view"] }),
      TENANT,
      caseId,
      { body: "one" },
      idem(key, "case.comment", "e".repeat(64))
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, "missing_permission");

    const claims = await pool.query(
      `SELECT count(*)::int AS n FROM idempotency_record WHERE idempotency_key = $1`,
      [key]
    );
    assert.equal(claims.rows[0].n, 0);

    const retried = await service.addComment(
      principal(),
      TENANT,
      caseId,
      { body: "one" },
      idem(key, "case.comment", "e".repeat(64))
    );
    assert.equal(retried.ok, true);
    assert.equal(retried.replayed, undefined);
  });

  // ── Evidence ────────────────────────────────────────────────────────────────

  it("adds a governed evidence reference and audits it without copying the document", async () => {
    const caseId = await createCase(service);

    const result = await service.addEvidence(
      principal(),
      TENANT,
      caseId,
      {
        documentReference: "DOC-1001",
        title: "Signed complaint form",
        note: "Uploaded by the branch."
      },
      idem("idem-evidence-0001", "case.evidence", "f".repeat(64))
    );
    assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
    assert.equal(result.evidence.documentReference, "DOC-1001");
    assert.equal(result.evidence.addedBySubject, "user:author");

    const stored = await pool.query(
      `SELECT document_reference, title, note, added_by FROM case_evidence WHERE case_id = $1`,
      [caseId]
    );
    assert.equal(stored.rows.length, 1);
    assert.deepEqual(stored.rows[0], {
      document_reference: "DOC-1001",
      title: "Signed complaint form",
      note: "Uploaded by the branch.",
      added_by: staff.author
    });

    const audit = await auditRows(pool);
    const evidenceAudit = audit.find((row) => row.action === "case.evidence_added");
    assert.equal(evidenceAudit.resource_type, "CASE");
    assert.equal(evidenceAudit.resource_id, caseId);
    assert.deepEqual(evidenceAudit.metadata, {
      evidence_id: result.evidence.evidenceId,
      document_reference: "DOC-1001"
    });
  });

  it("refuses the same document twice and leaves no claim for the failed attempt", async () => {
    const caseId = await createCase(service);

    const first = await service.addEvidence(
      principal(),
      TENANT,
      caseId,
      { documentReference: "DOC-2001", title: "First" },
      idem("idem-evidence-0002", "case.evidence", "1".repeat(64))
    );
    assert.equal(first.ok, true);

    const second = await service.addEvidence(
      principal(),
      TENANT,
      caseId,
      { documentReference: "DOC-2001", title: "Second" },
      idem("idem-evidence-0003", "case.evidence", "2".repeat(64))
    );
    assert.equal(second.ok, false);
    assert.equal(second.error.code, "evidence_duplicate");

    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_evidence`)).rows[0].n, 1);
    const claims = await pool.query(
      `SELECT count(*)::int AS n FROM idempotency_record WHERE idempotency_key = $1`,
      ["idem-evidence-0003"]
    );
    assert.equal(claims.rows[0].n, 0);
  });

  it("allows exactly one of two concurrent identical evidence additions", async () => {
    const caseId = await createCase(service);

    const add = (key, fingerprint) =>
      service.addEvidence(
        principal(),
        TENANT,
        caseId,
        { documentReference: "DOC-3001", title: "Concurrent" },
        idem(key, "case.evidence", fingerprint)
      );

    const [a, b] = await Promise.all([
      add("idem-evidence-0004", "3".repeat(64)),
      add("idem-evidence-0005", "4".repeat(64))
    ]);

    const successes = [a, b].filter((result) => result.ok);
    const failures = [a, b].filter((result) => !result.ok);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].error.code, "evidence_duplicate");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_evidence`)).rows[0].n, 1);
  });

  it("refuses evidence without its own capability", async () => {
    const caseId = await createCase(service);
    const result = await service.addEvidence(
      principal({ permissions: ["case.view", "case.comment"] }),
      TENANT,
      caseId,
      { documentReference: "DOC-4001", title: "Not allowed" }
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "missing_permission");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_evidence`)).rows[0].n, 0);
  });

  // ── Closure gate ────────────────────────────────────────────────────────────

  it("refuses both annotations on a CLOSED case, before writing anything", async () => {
    const caseId = await createCase(service);
    await closeCase(service, caseId);

    const comment = await service.addComment(principal(), TENANT, caseId, { body: "after closure" });
    assert.equal(comment.ok, false);
    assert.equal(comment.error.code, "case_closed");

    const evidence = await service.addEvidence(principal(), TENANT, caseId, {
      documentReference: "DOC-5001",
      title: "After closure"
    });
    assert.equal(evidence.ok, false);
    assert.equal(evidence.error.code, "case_closed");

    // Only how it was resolved, which came with the command.
    assert.deepEqual((await pool.query(`SELECT purpose FROM case_comment`)).rows, [{ purpose: "RESOLVED" }]);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_evidence`)).rows[0].n, 0);

    // Creation plus the three lifecycle moves, and nothing else.
    assert.deepEqual(
      (await auditRows(pool)).map((row) => row.action),
      ["case.created", "case.status_changed", "case.resolved", "case.closed"]
    );
  });

  // ── Append-only ─────────────────────────────────────────────────────────────

  it("PostgreSQL rejects UPDATE, DELETE and TRUNCATE on both annotation tables", async () => {
    const caseId = await createCase(service);
    await service.addComment(principal(), TENANT, caseId, { body: "immutable" });
    await service.addEvidence(principal(), TENANT, caseId, {
      documentReference: "DOC-6001",
      title: "Immutable"
    });

    await assert.rejects(
      pool.query(`UPDATE case_comment SET body = 'tampered'`),
      /case_comment is append-only \(UPDATE rejected\)/
    );
    await assert.rejects(
      pool.query(`DELETE FROM case_comment`),
      /case_comment is append-only \(DELETE rejected\)/
    );
    await assert.rejects(
      pool.query(`TRUNCATE case_comment`),
      /case_comment is append-only \(TRUNCATE rejected\)/
    );

    await assert.rejects(
      pool.query(`UPDATE case_evidence SET title = 'tampered'`),
      /case_evidence is append-only \(UPDATE rejected\)/
    );
    await assert.rejects(
      pool.query(`DELETE FROM case_evidence`),
      /case_evidence is append-only \(DELETE rejected\)/
    );
    await assert.rejects(
      pool.query(`TRUNCATE case_evidence`),
      /case_evidence is append-only \(TRUNCATE rejected\)/
    );

    assert.equal((await pool.query(`SELECT body FROM case_comment`)).rows[0].body, "immutable");
    assert.equal(
      (await pool.query(`SELECT title FROM case_evidence`)).rows[0].title,
      "Immutable"
    );
  });

  // ── Reads, tenancy and pagination ───────────────────────────────────────────

  it("lists a thread oldest first with a keyset cursor", async () => {
    const caseId = await createCase(service);
    const times = [
      "2026-10-20T10:00:00.000Z",
      "2026-10-20T10:01:00.000Z",
      "2026-10-20T10:02:00.000Z"
    ];
    for (const [index, at] of times.entries()) {
      const result = await service.addComment(
        principal(),
        TENANT,
        caseId,
        { body: `comment ${index}` },
        idem(`idem-page-${index}`, "case.comment", String(index).repeat(64), at)
      );
      assert.equal(result.ok, true);
    }

    const page = await service.listComments(principal(), { tenantId: TENANT, caseId, limit: 2, cursor: null });
    assert.notEqual(page, null);
    assert.deepEqual(
      page.comments.map((comment) => comment.body),
      ["comment 0", "comment 1"]
    );
    assert.notEqual(page.nextCursor, null);
    assert.equal(page.nextCursor.id, page.comments[1].commentId);

    const next = await service.listComments(principal(), {
      tenantId: TENANT,
      caseId,
      limit: 2,
      cursor: page.nextCursor
    });
    assert.notEqual(next, null);
    assert.deepEqual(
      next.comments.map((comment) => comment.body),
      ["comment 2"]
    );
    assert.equal(next.nextCursor, null);
  });

  it("lists evidence in insertion order", async () => {
    const caseId = await createCase(service);
    for (const [index, at] of [
      "2026-10-20T10:00:00.000Z",
      "2026-10-20T10:01:00.000Z"
    ].entries()) {
      const result = await service.addEvidence(
        principal(),
        TENANT,
        caseId,
        { documentReference: `DOC-70${index}`, title: `Evidence ${index}` },
        idem(`idem-evidence-list-${index}`, "case.evidence", String(index + 5).repeat(64), at)
      );
      assert.equal(result.ok, true);
    }

    const page = await service.listEvidence(principal(), { tenantId: TENANT, caseId, limit: 10, cursor: null });
    assert.notEqual(page, null);
    assert.deepEqual(
      page.evidence.map((item) => item.documentReference),
      ["DOC-700", "DOC-701"]
    );
    assert.equal(page.nextCursor, null);
  });

  it("does not reveal another tenant's annotations", async () => {
    const caseId = await createCase(service);
    await service.addComment(principal(), TENANT, caseId, { body: "visible only to T1" });
    await service.addEvidence(principal(), TENANT, caseId, {
      documentReference: "DOC-8001",
      title: "T1 only"
    });

    assert.equal(
      await service.listComments(principal({ tenantId: OTHER_TENANT }), { tenantId: OTHER_TENANT, caseId, limit: 50, cursor: null }),
      null
    );
    assert.equal(
      await service.listEvidence(principal({ tenantId: OTHER_TENANT }), { tenantId: OTHER_TENANT, caseId, limit: 50, cursor: null }),
      null
    );

    const crossTenantComment = await service.addComment(
      principal({ tenantId: OTHER_TENANT, subject: "user:author" }),
      TENANT,
      caseId,
      { body: "cross-tenant" }
    );
    assert.equal(crossTenantComment.ok, false);
    assert.equal(crossTenantComment.error.code, "not_found", "the same answer as a missing case");
  });

  it("returns null for a case that does not exist", async () => {
    assert.equal(
      await service.listComments(principal(), {
        tenantId: TENANT,
        caseId: "33333333-0000-0000-0000-00000000dead",
        limit: 50,
        cursor: null
      }),
      null
    );
    assert.equal(
      await service.listEvidence(principal(), {
        tenantId: TENANT,
        caseId: "33333333-0000-0000-0000-00000000dead",
        limit: 50,
        cursor: null
      }),
      null
    );
  });
});
