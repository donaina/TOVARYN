// Case annotations (ticket B25b): pure rules only.
//
// Comments and evidence share the lifecycle's authorization shape but have their
// own capabilities and a closure gate. Cursor and validation rules are pure, so
// they are tested here; persistence, append-only triggers and audit coupling are
// tested in tests/db.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import {
  ANNOTATION_PAGE_LIMIT_DEFAULT,
  ANNOTATION_PAGE_LIMIT_MAX,
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_VISIBILITIES,
  EVIDENCE_NOTE_MAX_LENGTH,
  EVIDENCE_REFERENCE_MAX_LENGTH,
  EVIDENCE_TITLE_MAX_LENGTH,
  annotationClosureError,
  authorizeCaseComment,
  authorizeCaseEvidence,
  commentBodyError,
  decodeAnnotationCursor,
  encodeAnnotationCursor,
  evidenceInputError
} from "../../apps/api/src/domain/case-annotations.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["case.view", "case.comment", "case.evidence"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function target(overrides = {}) {
  return { tenantId: TENANT, status: "IN_PROGRESS", ...overrides };
}

// ── Authorization ────────────────────────────────────────────────────────────

test("commenting needs its own capability, not case.update", () => {
  const allowed = authorizeCaseComment(principal(), target());
  assert.equal(allowed.allowed, true);

  const denied = authorizeCaseComment(
    principal({ permissions: ["case.view", "case.update", "case.close"] }),
    target()
  );
  assert.equal(denied.allowed, false);
  assert.equal(denied.reason, "missing_permission");
});

test("evidence needs its own capability, so a commenter cannot attach documents by default", () => {
  const denied = authorizeCaseEvidence(principal({ permissions: ["case.view", "case.comment"] }), target());
  assert.equal(denied.allowed, false);
  assert.equal(denied.reason, "missing_permission");

  assert.equal(authorizeCaseEvidence(principal(), target()).allowed, true);
});

test("a principal from another tenant cannot annotate", () => {
  for (const check of [authorizeCaseComment, authorizeCaseEvidence]) {
    const decision = check(principal({ tenantId: OTHER_TENANT }), target());
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, "tenant_mismatch");
  }
});

// ── Closure gate ─────────────────────────────────────────────────────────────

test("a CLOSED case refuses annotation; reopening is the governed path", () => {
  const error = annotationClosureError(target({ status: "CLOSED" }));
  assert.equal(error?.code, "case_closed");
  assert.match(error?.message ?? "", /reopen/i);
});

test("every non-closed state is annotatable", () => {
  for (const status of ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT", "RESOLVED"]) {
    assert.equal(annotationClosureError(target({ status })), null, status);
  }
});

// ── Validation ───────────────────────────────────────────────────────────────

test("a comment body must be present and bounded", () => {
  assert.equal(commentBodyError("Customer called back."), null);
  assert.equal(commentBodyError("x".repeat(COMMENT_BODY_MAX_LENGTH)), null);

  assert.equal(commentBodyError("")?.code, "comment_body_invalid");
  assert.equal(commentBodyError("   ")?.code, "comment_body_invalid");
  assert.equal(commentBodyError("x".repeat(COMMENT_BODY_MAX_LENGTH + 1))?.code, "comment_body_invalid");
});

test("evidence requires a reference and a title and bounds every field", () => {
  const valid = {
    documentReference: "DOC-1001",
    title: "Signed complaint form",
    note: "Uploaded by the branch."
  };
  assert.equal(evidenceInputError(valid), null);
  assert.equal(evidenceInputError({ documentReference: "DOC-1001", title: "t", note: null }), null);
  assert.equal(evidenceInputError({ documentReference: "DOC-1001", title: "t" }), null);

  assert.equal(
    evidenceInputError({ documentReference: " ", title: "t" })?.code,
    "evidence_reference_invalid"
  );
  assert.equal(
    evidenceInputError({
      documentReference: "x".repeat(EVIDENCE_REFERENCE_MAX_LENGTH + 1),
      title: "t"
    })?.code,
    "evidence_reference_invalid"
  );
  assert.equal(
    evidenceInputError({ documentReference: "DOC-1", title: " " })?.code,
    "evidence_title_invalid"
  );
  assert.equal(
    evidenceInputError({
      documentReference: "DOC-1",
      title: "x".repeat(EVIDENCE_TITLE_MAX_LENGTH + 1)
    })?.code,
    "evidence_title_invalid"
  );
  assert.equal(
    evidenceInputError({ documentReference: "DOC-1", title: "t", note: "   " })?.code,
    "evidence_note_invalid"
  );
  assert.equal(
    evidenceInputError({
      documentReference: "DOC-1",
      title: "t",
      note: "x".repeat(EVIDENCE_NOTE_MAX_LENGTH + 1)
    })?.code,
    "evidence_note_invalid"
  );
});

// ── Cursors ──────────────────────────────────────────────────────────────────

test("an annotation cursor round-trips and rejects forged or malformed values", () => {
  const cursor = { at: "2026-10-20T10:00:00.000Z", id: "44444444-0000-0000-0000-000000000004" };
  assert.deepEqual(decodeAnnotationCursor(encodeAnnotationCursor(cursor)), cursor);

  for (const raw of [
    "",
    "not base64 json",
    Buffer.from(JSON.stringify({ t: "yesterday", i: cursor.id }), "utf8").toString("base64url"),
    Buffer.from(JSON.stringify({ t: cursor.at, i: "not-a-uuid" }), "utf8").toString("base64url"),
    Buffer.from(JSON.stringify({ t: cursor.at }), "utf8").toString("base64url")
  ]) {
    assert.equal(decodeAnnotationCursor(raw), null, raw);
  }
});

test("annotation page bounds match the case and audit conventions", () => {
  assert.equal(ANNOTATION_PAGE_LIMIT_DEFAULT, 50);
  assert.equal(ANNOTATION_PAGE_LIMIT_MAX, 200);
  assert.deepEqual(COMMENT_VISIBILITIES, ["INTERNAL"]);
});
