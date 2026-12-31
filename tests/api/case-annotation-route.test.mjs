// Case annotation API boundary (ticket B25b).
//
// The service is faked so these tests are about the boundary: capability checks,
// the required Idempotency-Key, allowlisted bodies and query parameters, cursor
// handling, and the error envelope. Persistence and append-only enforcement are
// tested in tests/db; the pure rules in tests/api/case-annotations.test.mjs.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { encodeAnnotationCursor } from "../../apps/api/src/domain/case-annotations.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const CASE_ID = "33333333-0000-0000-0000-000000000003";
const COMMENT_ID = "44444444-0000-0000-0000-000000000004";
const EVIDENCE_ID = "55555555-0000-0000-0000-000000000005";
const AT = "2026-10-20T10:00:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["case.view", "case.comment", "case.evidence"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    clientId: "tovaryn-web",
    ...overrides
  };
}

function comment(overrides = {}) {
  return {
    commentId: COMMENT_ID,
    tenantId: TENANT,
    caseId: CASE_ID,
    visibility: "INTERNAL",
    body: "Customer called back and confirmed the debit.",
    authorSubject: "staff-1",
    createdAt: AT,
    ...overrides
  };
}

function evidence(overrides = {}) {
  return {
    evidenceId: EVIDENCE_ID,
    tenantId: TENANT,
    caseId: CASE_ID,
    documentReference: "DOC-1001",
    title: "Signed complaint form",
    note: null,
    addedBySubject: "staff-1",
    addedAt: AT,
    ...overrides
  };
}

function fakeService(overrides = {}) {
  const calls = { addComment: [], listComments: [], addEvidence: [], listEvidence: [] };
  const service = {
    addComment: async (...args) => {
      calls.addComment.push(args);
      return overrides.addComment ?? { ok: true, comment: comment() };
    },
    listComments: async (_principal, query) => {
      calls.listComments.push(query);
      return overrides.listComments === undefined
        ? { comments: [comment()], nextCursor: null }
        : overrides.listComments;
    },
    addEvidence: async (...args) => {
      calls.addEvidence.push(args);
      return overrides.addEvidence ?? { ok: true, evidence: evidence() };
    },
    listEvidence: async (_principal, query) => {
      calls.listEvidence.push(query);
      return overrides.listEvidence === undefined
        ? { evidence: [evidence()], nextCursor: null }
        : overrides.listEvidence;
    }
  };
  return { service, calls };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, cases: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const casesUrl = (base, tenant = TENANT) => `${base}/api/v1/tenants/${tenant}/cases`;
const auth = () => ({ authorization: "Bearer test-token", "x-correlation-id": "corr_annot-1" });
const json = () => ({ "content-type": "application/json", ...auth() });
const jsonKeyed = (key = "idem-annotation-key-1") => ({ ...json(), "idempotency-key": key });

// ── Capability checks ────────────────────────────────────────────────────────

test("a caller without case.comment cannot add a comment", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["case.view"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.addComment.length, 0);
});

test("commenting does not imply attaching evidence", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["case.view", "case.comment"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ document_reference: "DOC-1001", title: "Signed form" })
    });
    assert.equal(res.status, 403);
  });

  assert.equal(calls.addEvidence.length, 0);
});

test("reading annotations needs case.view", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["case.comment"] }) };

  await withServer(service, verifier, async (base) => {
    const comments = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, { headers: auth() });
    assert.equal(comments.status, 403);

    const evidenceRes = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, { headers: auth() });
    assert.equal(evidenceRes.status, 403);
  });

  assert.equal(calls.listComments.length, 0);
  assert.equal(calls.listEvidence.length, 0);
});

test("the URL tenant cannot differ from the authenticated tenant", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base, OTHER_TENANT)}/${CASE_ID}/comments`, {
      headers: auth()
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });
});

// ── Idempotency ──────────────────────────────────────────────────────────────

test("both annotation POSTs require an Idempotency-Key", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const comment = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(comment.status, 400);
    assert.equal((await comment.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");

    const evidenceRes = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ document_reference: "DOC-1", title: "t" })
    });
    assert.equal(evidenceRes.status, 400);
    assert.equal((await evidenceRes.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.addComment.length, 0);
  assert.equal(calls.addEvidence.length, 0);
});

test("the comment operation and key reach the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed("idem-comment-1"),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(res.status, 201);
  });

  const [p, tenantId, caseId, request, idempotency] = calls.addComment[0];
  assert.equal(p.subject, "staff-1");
  assert.equal(tenantId, TENANT);
  assert.equal(caseId, CASE_ID);
  assert.deepEqual(request, { body: "note" });
  assert.equal(idempotency.key, "idem-comment-1");
  assert.equal(idempotency.operation, "case.comment");
  assert.match(idempotency.fingerprint, /^[0-9a-f]{64}$/);
});

test("the evidence operation and key reach the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed("idem-evidence-1"),
      body: JSON.stringify({
        document_reference: "DOC-1001",
        title: "Signed form",
        note: "Uploaded by the branch."
      })
    });
    assert.equal(res.status, 201);
  });

  const [, , , request, idempotency] = calls.addEvidence[0];
  assert.deepEqual(request, {
    documentReference: "DOC-1001",
    title: "Signed form",
    note: "Uploaded by the branch."
  });
  assert.equal(idempotency.operation, "case.evidence");
});

test("a replayed annotation is 200, not a second 201", async () => {
  const verifier = { verify: async () => principal() };

  const commentService = fakeService({ addComment: { ok: true, comment: comment(), replayed: true } });
  await withServer(commentService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, COMMENT_ID);
  });

  const evidenceService = fakeService({ addEvidence: { ok: true, evidence: evidence(), replayed: true } });
  await withServer(evidenceService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ document_reference: "DOC-1001", title: "Signed form" })
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, EVIDENCE_ID);
  });
});

// ── Wire mapping and validation ──────────────────────────────────────────────

test("a created comment is internal and carries the author subject", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.id, COMMENT_ID);
    assert.equal(body.visibility, "INTERNAL");
    assert.equal(body.author_subject, "staff-1");
    assert.equal(body.case_id, CASE_ID);
    assert.equal(body.created_at, AT);
    assert.equal(body.body, comment().body);
  });
});

test("a created evidence reference is returned without any file content", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ document_reference: "DOC-1001", title: "Signed form" })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.id, EVIDENCE_ID);
    assert.equal(body.document_reference, "DOC-1001");
    assert.equal(body.added_by_subject, "staff-1");
    assert.equal(body.note, null);
    assert.equal("content" in body, false);
    assert.equal("file" in body, false);
  });
});

test("unknown fields and missing required fields are refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const unknown = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "note", visibility: "CUSTOMER" })
    });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error.details[0].code, "unknown_field");

    const missing = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ title: "Signed form" })
    });
    assert.equal(missing.status, 400);
    assert.deepEqual(
      (await missing.json()).error.details.map((detail) => detail.field),
      ["document_reference"]
    );
  });

  assert.equal(calls.addComment.length, 0);
  assert.equal(calls.addEvidence.length, 0);
});

test("a malformed case id is a validation error, not a miss", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/not-a-uuid/comments`, { headers: auth() });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "caseId");
  });

  assert.equal(calls.listComments.length, 0);
});

// ── Lists ────────────────────────────────────────────────────────────────────

test("comment list applies the default limit and echoes the page", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].visibility, "INTERNAL");
    assert.deepEqual(body.page, { limit: 50, next_cursor: null, has_more: false });
  });

  assert.equal(calls.listComments[0].limit, 50);
  assert.equal(calls.listComments[0].cursor, null);
});

test("a cursor is decoded, passed on and the next position is encoded", async () => {
  const next = { at: AT, id: COMMENT_ID };
  const { service, calls } = fakeService({
    listComments: { comments: [comment()], nextCursor: next }
  });
  const verifier = { verify: async () => principal() };
  const cursor = encodeAnnotationCursor({ at: "2026-10-20T09:00:00.000Z", id: EVIDENCE_ID });

  await withServer(service, verifier, async (base) => {
    const res = await fetch(
      `${casesUrl(base)}/${CASE_ID}/comments?limit=10&cursor=${encodeURIComponent(cursor)}`,
      { headers: auth() }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.page, {
      limit: 10,
      next_cursor: encodeAnnotationCursor(next),
      has_more: true
    });
  });

  assert.equal(calls.listComments[0].limit, 10);
  assert.deepEqual(calls.listComments[0].cursor, {
    at: "2026-10-20T09:00:00.000Z",
    id: EVIDENCE_ID
  });
});

test("an invalid cursor, an unknown parameter or an out-of-range limit is refused", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    for (const query of ["cursor=not-a-cursor", "sort=created_at", "limit=201", "limit=0"]) {
      const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments?${query}`, { headers: auth() });
      assert.equal(res.status, 400, query);
    }
  });

  assert.equal(calls.listComments.length, 0);
});

test("a missing case on a list is a 404, not an empty page", async () => {
  const verifier = { verify: async () => principal() };

  const commentService = fakeService({ listComments: null });
  await withServer(commentService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, { headers: auth() });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "BANKOS_CASE_NOT_FOUND");
  });

  const evidenceService = fakeService({ listEvidence: null });
  await withServer(evidenceService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, { headers: auth() });
    assert.equal(res.status, 404);
  });
});

test("the evidence list uses its own service method and page shape", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence?limit=5`, { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data[0].document_reference, "DOC-1001");
    assert.deepEqual(body.page, { limit: 5, next_cursor: null, has_more: false });
  });

  assert.equal(calls.listEvidence[0].limit, 5);
  assert.equal(calls.listComments.length, 0);
});

// ── Domain error mapping ─────────────────────────────────────────────────────

test("a closed case and a duplicate document map to their documented codes", async () => {
  const verifier = { verify: async () => principal() };

  const closed = fakeService({
    addComment: {
      ok: false,
      error: { code: "case_closed", message: "This case is CLOSED; reopen it first." }
    }
  });
  await withServer(closed.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "note" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_INVALID_STATE");
  });

  const duplicate = fakeService({
    addEvidence: {
      ok: false,
      error: { code: "evidence_duplicate", message: "This document is already attached." }
    }
  });
  await withServer(duplicate.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ document_reference: "DOC-1001", title: "Signed form" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_CASE_EVIDENCE_DUPLICATE");
  });
});

test("domain validation errors keep their field path", async () => {
  const verifier = { verify: async () => principal() };

  const commentService = fakeService({
    addComment: {
      ok: false,
      error: { code: "comment_body_invalid", message: "A comment body is required." }
    }
  });
  await withServer(commentService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/comments`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ body: "x" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "body");
  });

  const evidenceService = fakeService({
    addEvidence: {
      ok: false,
      error: { code: "evidence_reference_invalid", message: "A document reference is required." }
    }
  });
  await withServer(evidenceService.service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/evidence`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ document_reference: "DOC-1", title: "t" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "document_reference");
  });
});
