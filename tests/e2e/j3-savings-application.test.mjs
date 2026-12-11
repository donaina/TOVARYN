// End-to-end journey J3: Savings account application.
//
// Synthetic fixtures only. The request command service is faked so no durable
// store or real core-banking system is involved. Covers: maker creates a
// savings application under an allowed product, checker assigns, checker
// approves (202 PENDING); maker-checker separation, rejection, idempotency
// replay, UNKNOWN outcome handling, and authorization boundaries. A created
// application is an acceptable result; activation is a separate, explicitly
// approved step and is not asserted here.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";
import { createDevVerifier } from "../../apps/api/src/auth/dev-verifier.js";

const TENANT = "11111111-1111-1111-1111-111111111111";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const OPERATION_ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-12-06T10:00:00.000Z";
const KEY = "savings-key-0001";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

const createBody = {
  clientId: 1001,
  productId: 201,
  dateFormat: "dd MM yyyy",
  locale: "en",
  submittedOnDate: "2026-12-06",
  evidence_reference: "EVID-DOC-001",
  reason_code: "NEW_ACCOUNT"
};

function auth(key = KEY, correlation = "corr-sav-e2e-1", token = "Bearer dev-token-maker") {
  const headers = { authorization: token, "x-correlation-id": correlation };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

function principal(overrides = {}) {
  return {
    subject: "staff-maker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    permissions: ["request.create", "request.view", "customer.read"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

// A checker eligible to both assign and approve, but a different person from the
// maker (dev-token-maker = staff-maker-1 has request.create only).
function checkerPrincipal() {
  return principal({
    subject: "staff-checker-1",
    permissions: ["request.assign", "workflow.approve", "request.view", "customer.read", "operation.view"]
  });
}

function tokenOf(subject) {
  return subject === "staff-checker-1" ? "Bearer dev-token-checker" : "Bearer dev-token-maker";
}

// Idempotency-aware happy-flow fake: record the first keyed create and replay it
// unchanged on a repeat of the same key.
function happyFlowService() {
  const seen = new Map();
  let state = {
    requestId: REQUEST_ID,
    status: "PENDING_APPROVAL",
    version: 0,
    makerSubject: "staff-maker-1",
    assigneeSubject: null,
    createdAt: AT,
    updatedAt: AT
  };
  return {
    create: async (_p, _t, _r, idem) => {
      if (seen.has(idem.key)) {
        const recorded = seen.get(idem.key);
        return { ok: true, state: recorded.state, replayed: true };
      }
      state = { ...state, status: "PENDING_APPROVAL", version: 1, updatedAt: AT };
      seen.set(idem.key, { state: { ...state }, version: 1 });
      return { ok: true, state, replayed: false };
    },
    assign: async (_p, _t, _r, input) => {
      state = {
        ...state,
        status: "PENDING_APPROVAL",
        version: state.version + 1,
        assigneeSubject: input.assigneeSubject,
        updatedAt: input.at
      };
      return { ok: true, state, replayed: false };
    },
    approve: async (principal, _t, _r, input) => {
      if (principal.subject === state.makerSubject) {
        return {
          ok: false,
          error: { kind: "workflow", error: { code: "self_approval_forbidden", message: "The maker cannot approve their own request." } }
        };
      }
      state = {
        ...state,
        status: "APPROVED",
        version: state.version + 1,
        updatedAt: input.at
      };
      return { ok: true, state, replayed: false, operationId: OPERATION_ID };
    },
    reject: async (principal, _t, _r, input) => {
      if (principal.subject === state.makerSubject) {
        return {
          ok: false,
          error: { kind: "workflow", error: { code: "self_approval_forbidden", message: "The maker cannot reject their own request." } }
        };
      }
      state = { ...state, status: "REJECTED", version: state.version + 1, updatedAt: input.at };
      return { ok: true, state, replayed: false };
    },
    withdraw: async () => ({ ok: true, state: { ...state, status: "CANCELLED" }, replayed: false })
  };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, savingsCommands: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("J3: maker creates, checker assigns, checker approves (202 PENDING)", async () => {
  const service = happyFlowService();
  const verifier = {
    verify: async (token) => {
      const subject = token === "dev-token-checker" ? "staff-checker-1" : "staff-maker-1";
      return subject === "staff-checker-1" ? checkerPrincipal() : principal();
    }
  };

  await withServer(service, verifier, async (base) => {
    // Maker creates.
    const createRes = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth(KEY, "corr-sav-create-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const createText = await createRes.text();
    assert.equal(createRes.status, 201, createText);
    const created = JSON.parse(createText);
    assert.equal(created.status, "PENDING_APPROVAL");
    assert.equal(created.request_id, REQUEST_ID);
    assert.ok(created.created_at);

    // Checker assigns (needs request.assign, which dev-token-checker lacks, so a
    // checker-eligible principal is used instead).
    const assignRes = await fetch(`${base}/api/v1/savings-applications/${REQUEST_ID}/assign`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "savings-key-assign-1",
        "x-correlation-id": "corr-sav-assign-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 1, assignee_subject: "user:checker-2" })
    });
    const assignText = await assignRes.text();
    assert.equal(assignRes.status, 200, assignText);
    const assigned = JSON.parse(assignText);
    assert.equal(assigned.assignee_subject, "user:checker-2");

    // Checker approves -> 202 PENDING (approval authorizes execution; the core
    // banking write is a separate step).
    const approveRes = await fetch(`${base}/api/v1/savings-applications/${REQUEST_ID}/approve`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "savings-key-approve-1",
        "x-correlation-id": "corr-sav-approve-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 2, decision_note: "Product and client verified." })
    });
    const approveText = await approveRes.text();
    assert.equal(approveRes.status, 202, approveText);
    const approved = JSON.parse(approveText);
    assert.equal(approved.status, "PENDING");
    assert.equal(approved.operation_id, OPERATION_ID);
  });
});

test("J3: maker cannot approve their own savings application -> 409", async () => {
  const service = happyFlowService();
  const verifier = {
    verify: async () => principal({ permissions: ["workflow.approve"], subject: "staff-maker-1" })
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications/${REQUEST_ID}/approve`, {
      method: "POST",
      headers: {
        ...auth("savings-key-self-approve-1", "corr-sav-self-1"),
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 1, decision_note: "Approving my own application" })
    });
    const text = await res.text();
    assert.equal(res.status, 409, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN");
  });
});

test("J3: checker rejects a savings application -> 200 REJECTED", async () => {
  const service = happyFlowService();
  const verifier = {
    verify: async (token) => {
      return token === "dev-token-checker" ? checkerPrincipal() : principal();
    }
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications/${REQUEST_ID}/reject`, {
      method: "POST",
      headers: {
        authorization: "Bearer dev-token-checker",
        "idempotency-key": "savings-key-reject-1",
        "x-correlation-id": "corr-sav-reject-1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ expected_version: 1, decision_note: "Product not available to this client." })
    });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const body = JSON.parse(text);
    assert.equal(body.status, "REJECTED");
  });
});

test("J3: idempotency replay returns the original result without a fresh effect", async () => {
  const service = happyFlowService();
  const verifier = {
    verify: async (token) => {
      return token === "dev-token-checker" ? checkerPrincipal() : principal();
    }
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth(KEY, "corr-sav-replay-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const createText = await res.text();
    assert.equal(res.status, 201, createText);
    const first = JSON.parse(createText);
    assert.equal(first.request_id, REQUEST_ID);
    assert.equal(first.status, "PENDING_APPROVAL");

    // Same idempotency key, same body -> replayed (200 per route convention).
    const replayRes = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth(KEY, "corr-sav-replay-2"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const replayText = await replayRes.text();
    assert.equal(replayRes.status, 200, replayText);
    const replayed = JSON.parse(replayText);
    assert.equal(replayed.request_id, REQUEST_ID);
    assert.equal(replayed.status, "PENDING_APPROVAL");
  });
});

test("J3: UNKNOWN outcome maps to 409 and directs enquiry before retry", async () => {
  const service = {
    create: async () => ({
      ok: false,
      error: { kind: "idempotency", outcome: "unknown_outcome" }
    })
  };
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("savings-key-unknown-1", "corr-sav-unknown-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 409, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_INVALID_STATE");
    assert.match(error.error.message, /unknown|enquire/i);
  });
});

test("J3: missing request.create permission is 403 before the service", async () => {
  const service = happyFlowService();
  const verifier = { verify: async () => principal({ permissions: ["request.view"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("savings-key-noperm-1", "corr-sav-noperm-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 403, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

test("J3: missing Idempotency-Key is 400 before the service", async () => {
  const service = happyFlowService();
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth(null, "corr-sav-nokey-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 400, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });
});

test("J3: unauthenticated create is 401", async () => {
  const service = happyFlowService();
  const verifier = {
    verify: async () => {
      throw new Error("invalid token");
    }
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("savings-key-noauth-1", "corr-sav-noauth-1"), "content-type": "application/json" },
      body: JSON.stringify(createBody)
    });
    const text = await res.text();
    assert.equal(res.status, 401, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });
});
