// End-to-end journey J5: Case and exception operations.
//
// Exercises the case routes (B25a/B25b) at the HTTP boundary with a faked
// CaseService: create, assign, status transition, close, reopen, version
// conflict, invalid transition, authorization boundaries, idempotency replay
// and NOT_FOUND. Synthetic fixtures only; no database or identity provider.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const CASE_ID = "33333333-0000-0000-0000-000000000001";
const AT = "2026-12-06T10:00:00.000Z";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

const createBody = {
  case_type: "CUSTOMER_COMPLAINT",
  summary: "Client reports incorrect statement balance.",
  priority: "HIGH",
  customer_reference: "CUST-1001",
  sla_due_at: "2026-12-07T10:00:00.000Z"
};

function auth(key, correlation, token = "Bearer dev-token-maker") {
  const headers = { authorization: token, "x-correlation-id": correlation };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

function makerPrincipal() {
  return {
    subject: "staff-maker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["case.create", "case.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  };
}

function checkerPrincipal() {
  return {
    subject: "staff-checker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["case.assign", "case.update", "case.close", "case.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  };
}

function verifierOf() {
  return {
    verify: async (token) => {
      if (typeof token !== "string" || token.trim() === "") throw new Error("invalid token");
      const t = token.trim();
      if (t === "dev-token-maker") return makerPrincipal();
      if (t === "dev-token-checker") return checkerPrincipal();
      throw new Error("invalid token");
    }
  };
}

function caseService() {
  let state = null;
  const seen = new Map();

  function viewOf(s) {
    return { state: s, linkedRequestIds: [] };
  }

  return {
    create: async (_principal, tenantId, request, idem) => {
      if (seen.has(idem.key)) {
        return { ok: true, view: viewOf(seen.get(idem.key)), replayed: true };
      }
      const s = {
        caseId: CASE_ID,
        tenantId,
        caseType: request.caseType,
        status: "NEW",
        priority: request.priority ?? "NORMAL",
        summary: request.summary,
        assigneeSubject: null,
        customerReference: request.customerReference ?? null,
        resolutionNote: null,
        openedBySubject: "staff-maker-1",
        openedAt: idem.at,
        updatedAt: idem.at,
        slaDueAt: request.slaDueAt ?? null,
        resolvedAt: null,
        closedAt: null,
        version: 0
      };
      state = s;
      seen.set(idem.key, s);
      return { ok: true, view: viewOf(s), replayed: false };
    },
    get: async (_tenantId, caseId) => (state && state.caseId === caseId ? viewOf(state) : null),
    list: async () => ({ cases: state ? [viewOf(state)] : [], nextCursor: null }),
    command: async (_principal, _tenantId, _caseId, command, _idem) => {
      if (!state) {
        return { ok: false, error: { code: "not_found", message: "Case not found." } };
      }
      if (command.expectedVersion !== state.version) {
        return {
          ok: false,
          error: { code: "version_conflict", message: `Case ${CASE_ID} has moved on.` }
        };
      }
      let next;
      if (command.type === "assign") {
        next = {
          ...state,
          assigneeSubject: command.assigneeSubject,
          status: state.status === "NEW" ? "ASSIGNED" : state.status,
          version: state.version + 1,
          updatedAt: command.at
        };
      } else {
        const legal = {
          NEW: ["ASSIGNED", "IN_PROGRESS", "RESOLVED"],
          ASSIGNED: ["IN_PROGRESS", "RESOLVED"],
          IN_PROGRESS: ["PENDING_EXTERNAL_INPUT", "RESOLVED"],
          PENDING_EXTERNAL_INPUT: ["IN_PROGRESS", "RESOLVED"],
          RESOLVED: ["CLOSED", "IN_PROGRESS"],
          CLOSED: ["IN_PROGRESS"]
        }[state.status];
        if (!legal.includes(command.targetStatus)) {
          return {
            ok: false,
            error: { code: "invalid_transition", message: `A ${state.status} case cannot move to ${command.targetStatus}.` }
          };
        }
        if (command.targetStatus === "RESOLVED" && !command.note) {
          return { ok: false, error: { code: "resolution_note_required", message: "A resolution note is required." } };
        }
        next = {
          ...state,
          status: command.targetStatus,
          version: state.version + 1,
          updatedAt: command.at,
          resolvedAt: command.targetStatus === "RESOLVED" ? (state.resolvedAt ?? command.at) : null,
          closedAt: command.targetStatus === "CLOSED" ? command.at : null,
          resolutionNote: command.targetStatus === "RESOLVED" ? command.note : command.targetStatus === "CLOSED" ? state.resolutionNote : null
        };
      }
      state = next;
      return { ok: true, view: viewOf(next), replayed: false };
    },
    addComment: async () => ({ ok: true, comment: { commentId: "c1", body: "ok" }, replayed: false }),
    listComments: async () => ({ comments: [], nextCursor: null }),
    addEvidence: async () => ({ ok: true, evidence: { evidenceId: "e1" }, replayed: false }),
    listEvidence: async () => ({ evidence: [], nextCursor: null })
  };
}

async function withServer(service, run) {
  const app = createApp({ logger: silentLogger, cases: { verifier: verifierOf(), service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("J5: happy flow create -> assign -> in progress -> close -> reopen", async () => {
  const service = caseService();

  await withServer(service, async (base) => {
    const createRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-create-1", "corr-j5-create-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const createText = await createRes.text();
    assert.equal(createRes.status, 201, createText);
    const created = JSON.parse(createText);
    assert.equal(created.status, "NEW");
    assert.equal(created.id, CASE_ID);
    assert.equal(created.version, 0);

    const assignRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/assign`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-assign-1",
        "x-correlation-id": "corr-j5-assign-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 0, assignee_subject: "user:checker-2" })
    });
    const assignText = await assignRes.text();
    assert.equal(assignRes.status, 200, assignText);
    const assigned = JSON.parse(assignText);
    assert.equal(assigned.status, "ASSIGNED");
    assert.equal(assigned.assignee_subject, "user:checker-2");
    assert.equal(assigned.version, 1);

    const progressRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/status`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-status-1",
        "x-correlation-id": "corr-j5-status-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 1, status: "IN_PROGRESS" })
    });
    const progressText = await progressRes.text();
    assert.equal(progressRes.status, 200, progressText);
    assert.equal(JSON.parse(progressText).status, "IN_PROGRESS");

    const resolveRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/status`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-resolve-1",
        "x-correlation-id": "corr-j5-resolve-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 2, status: "RESOLVED", note: "Issue fixed." })
    });
    const resolveText = await resolveRes.text();
    assert.equal(resolveRes.status, 200, resolveText);
    assert.equal(JSON.parse(resolveText).status, "RESOLVED");

    const closeRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/close`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-close-1",
        "x-correlation-id": "corr-j5-close-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 3 })
    });
    const closeText = await closeRes.text();
    assert.equal(closeRes.status, 200, closeText);
    assert.equal(JSON.parse(closeText).status, "CLOSED");

    const reopenRes = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/reopen`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-reopen-1",
        "x-correlation-id": "corr-j5-reopen-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 4, reason: "Customer disagrees" })
    });
    const reopenText = await reopenRes.text();
    assert.equal(reopenRes.status, 200, reopenText);
    assert.equal(JSON.parse(reopenText).status, "IN_PROGRESS");
  });
});

test("J5: maker cannot close (lacks case.close) -> 403", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/close`, {
      method: "POST",
      headers: { ...auth("j5-case-noclose-1", "corr-j5-noclose-1"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 0 })
    });
    const text = await res.text();
    assert.equal(res.status, 403, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

test("J5: stale expected_version -> 409 version conflict", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    // First close advances version to 1 (from NEW=0... actually close on NEW is illegal).
    // Use assign to advance to version 1, then re-assign with stale version 0.
    await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-vc-create-1", "corr-j5-vc-create-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/assign`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-vc-assign-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 0, assignee_subject: "user:checker-2" })
    });
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/assign`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-vc-assign-2",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 0, assignee_subject: "user:checker-2" })
    });
    const text = await res.text();
    assert.equal(res.status, 409, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_RESOURCE_VERSION_CONFLICT");
  });
});

test("J5: invalid transition NEW -> CLOSED -> 409", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-it-create-1", "corr-j5-it-create-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/${CASE_ID}/close`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "j5-case-it-close-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 0 })
    });
    const text = await res.text();
    assert.equal(res.status, 409, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_INVALID_STATE");
  });
});

test("J5: idempotency replay of create -> 200 same case", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    const first = await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-replay-1", "corr-j5-replay-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const firstText = await first.text();
    assert.equal(first.status, 201, firstText);
    const firstBody = JSON.parse(firstText);
    assert.equal(firstBody.version, 0);

    const replay = await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-replay-1", "corr-j5-replay-2"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await replay.text();
    assert.equal(replay.status, 200, text);
    const replayBody = JSON.parse(text);
    assert.equal(replayBody.id, CASE_ID);
    assert.equal(replayBody.version, 0);
  });
});

test("J5: missing idempotency key -> 400", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth(null, "corr-j5-nokey-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 400, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });
});

test("J5: unauthenticated create -> 401", async () => {
  const service = caseService();
  const app = createApp({
    logger: silentLogger,
    cases: {
      verifier: { verify: async () => { throw new Error("invalid token"); } },
      service
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("j5-case-noauth-1", "corr-j5-noauth-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 401, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_AUTH_INVALID_TOKEN");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("J5: get unknown case -> 404", async () => {
  const service = caseService();
  await withServer(service, async (base) => {
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/cases/ffffffff-0000-0000-0000-000000000000`, {
      headers: auth("j5-case-404-1", "corr-j5-404-1")
    });
    assert.equal(res.status, 404, await res.text());
  });
});
