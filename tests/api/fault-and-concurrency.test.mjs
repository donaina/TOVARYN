// Fault and concurrency tests for both writes (ticket B24).
//
// Covers the HTTP boundary for onboarding (B20) and savings application (B22)
// command routes:
//   - Unexpected service faults surface as 500 BANKOS_INTERNAL_ERROR, never
//     swallowed or mis-mapped as a business result.
//   - unknown_outcome idempotency maps to 409 BANKOS_INVALID_STATE with a
//     message directing enquiry before retry (§16).
//   - Self-approval (maker decides their own request) maps to 409
//     BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN.
//   - Stale expected_version maps to 409 BANKOS_RESOURCE_VERSION_CONFLICT.
//   - Non-maker withdrawal maps to 403 BANKOS_AUTH_PERMISSION_DENIED.
//
// Underlying concurrency (same-key serialization, optimistic locking,
// maker-checker separation) is exercised at the service layer in
// tests/db/request-command-service.test.mjs. These tests verify that the
// route layer faithfully maps those domain outcomes onto the documented
// error envelope.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const AT = "2026-12-06T10:00:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-maker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    permissions: [],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

async function withServer(savingsService, onboardingService, verifier, run) {
  const appOptions = { logger: silentLogger };
  if (savingsService !== null) {
    appOptions.savingsCommands = { verifier, service: savingsService };
  }
  if (onboardingService !== null) {
    appOptions.onboardingCommands = { verifier, service: onboardingService };
  }
  const app = createApp(appOptions);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function auth(key = KEY, correlation = "corr-fault-1") {
  const headers = {
    authorization: "Bearer test-token",
    "x-correlation-id": correlation
  };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

const KEY = "fault-conc-key-0001";

// ── Fault service: throws an unexpected (non-domain) error ────────────────────

function throwingService(method) {
  return {
    [method]: async () => {
      throw new Error("database connection lost");
    }
  };
}

// ── Fault service: returns a specific workflow error ──────────────────────────

function workflowErrorService(method, workflowError) {
  return {
    [method]: async () => ({
      ok: false,
      error: { kind: "workflow", error: workflowError }
    })
  };
}

// ── Fault service: returns unknown_outcome idempotency error ──────────────────

function unknownOutcomeService(method) {
  return {
    [method]: async () => ({
      ok: false,
      error: { kind: "idempotency", outcome: "unknown_outcome" }
    })
  };
}

// ============================================================================
// Savings application routes (B22)
// ============================================================================

const SAVINGS_CREATE_URL = (base) => `${base}/api/v1/savings-applications`;
const SAVINGS_WITHDRAW_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/savings-applications/${id}/withdraw`;
const SAVINGS_ASSIGN_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/savings-applications/${id}/assign`;
const SAVINGS_REJECT_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/savings-applications/${id}/reject`;
const SAVINGS_APPROVE_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/savings-applications/${id}/approve`;

const savingsCreateBody = {
  clientId: 1001,
  productId: 201,
  dateFormat: "dd MM yyyy",
  locale: "en",
  submittedOnDate: "2026-12-06",
  evidence_reference: "EVID-001",
  reason_code: "NEW_ACCOUNT"
};

test("savings: unexpected service fault on create → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("create");
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_CREATE_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(savingsCreateBody)
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("savings: unexpected service fault on approve → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("approve");
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Verified" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("savings: unexpected service fault on reject → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("reject");
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_REJECT_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Rejected" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("savings: unexpected service fault on assign → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("assign");
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_ASSIGN_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, assignee_subject: "user:checker-2" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("savings: unexpected service fault on withdraw → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("withdraw");
  const verifier = { verify: async () => principal() };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_WITHDRAW_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("savings: unknown_outcome idempotency → 409 BANKOS_INVALID_STATE (enquire before retry)", async () => {
  const service = unknownOutcomeService("create");
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_CREATE_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(savingsCreateBody)
    });
    assert.equal(res.status, 409);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_INVALID_STATE");
    assert.match(error.message, /unknown|enquire/i);
  });
});

test("savings: self_approval_forbidden → 409 BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN", async () => {
  const service = workflowErrorService("approve", {
    code: "self_approval_forbidden",
    message: "The maker of a request cannot decide it."
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"], subject: "staff-maker-1" }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Approving own request" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN");
  });
});

test("savings: version_conflict → 409 BANKOS_RESOURCE_VERSION_CONFLICT", async () => {
  const service = workflowErrorService("approve", {
    code: "version_conflict",
    message: "Request has moved on (expected version 1, current 2)."
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Stale decision note" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_RESOURCE_VERSION_CONFLICT");
  });
});

// ============================================================================
// Onboarding routes (B20)
// ============================================================================

const ONBOARDING_CREATE_URL = (base) => `${base}/api/v1/onboarding/clients`;
const ONBOARDING_WITHDRAW_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/onboarding/clients/${id}/withdraw`;
const ONBOARDING_ASSIGN_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/onboarding/clients/${id}/assign`;
const ONBOARDING_REJECT_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/onboarding/clients/${id}/reject`;
const ONBOARDING_APPROVE_URL = (base, id = REQUEST_ID) =>
  `${base}/api/v1/onboarding/clients/${id}/approve`;

const onboardingCreateBody = {
  firstname: "Jane",
  lastname: "Doe",
  active: true,
  officeId: 1,
  legalFormId: 1,
  dateFormat: "dd MM yyyy",
  activationDate: "2026-12-06",
  locale: "en",
  evidence_reference: "EVID-001",
  reason_code: "new_customer_onboarding"
};

test("onboarding: unexpected service fault on create → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("create");
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_CREATE_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-1", "corr-onb-1"), "content-type": "application/json" },
      body: JSON.stringify(onboardingCreateBody)
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("onboarding: unexpected service fault on approve → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("approve");
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-2", "corr-onb-2"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Verified" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("onboarding: unexpected service fault on reject → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("reject");
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_REJECT_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-3", "corr-onb-3"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Rejected" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("onboarding: unexpected service fault on assign → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("assign");
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_ASSIGN_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-4", "corr-onb-4"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, assignee_subject: "user:checker-2" })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("onboarding: unexpected service fault on withdraw → 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = throwingService("withdraw");
  const verifier = { verify: async () => principal() };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_WITHDRAW_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-5", "corr-onb-5"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("onboarding: unknown_outcome idempotency → 409 BANKOS_INVALID_STATE (enquire before retry)", async () => {
  const service = unknownOutcomeService("create");
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_CREATE_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-6", "corr-onb-6"), "content-type": "application/json" },
      body: JSON.stringify(onboardingCreateBody)
    });
    assert.equal(res.status, 409);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_INVALID_STATE");
    assert.match(error.message, /unknown|enquire/i);
  });
});

test("onboarding: self_approval_forbidden → 409 BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN", async () => {
  const service = workflowErrorService("approve", {
    code: "self_approval_forbidden",
    message: "The maker of a request cannot decide it."
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"], subject: "staff-maker-1" }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-7", "corr-onb-7"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Approving own request" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN");
  });
});

test("onboarding: version_conflict → 409 BANKOS_RESOURCE_VERSION_CONFLICT", async () => {
  const service = workflowErrorService("approve", {
    code: "version_conflict",
    message: "Request has moved on (expected version 1, current 2)."
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_APPROVE_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-8", "corr-onb-8"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "Stale decision note" })
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, "BANKOS_RESOURCE_VERSION_CONFLICT");
  });
});

test("onboarding: not_the_maker withdrawal → 403 BANKOS_AUTH_PERMISSION_DENIED", async () => {
  const service = workflowErrorService("withdraw", {
    code: "not_the_maker",
    message: "Only the maker of a request may withdraw it."
  });
  const verifier = { verify: async () => principal({ subject: "staff-not-maker-1" }) };

  await withServer(null, service, verifier, async (base) => {
    const res = await fetch(ONBOARDING_WITHDRAW_URL(base), {
      method: "POST",
      headers: { ...auth("onboarding-key-9", "corr-onb-9"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

test("savings: not_the_maker withdrawal → 403 BANKOS_AUTH_PERMISSION_DENIED", async () => {
  const service = workflowErrorService("withdraw", {
    code: "not_the_maker",
    message: "Only the maker of a request may withdraw it."
  });
  const verifier = { verify: async () => principal({ subject: "staff-not-maker-1" }) };

  await withServer(service, null, verifier, async (base) => {
    const res = await fetch(SAVINGS_WITHDRAW_URL(base), {
      method: "POST",
      headers: { ...auth("savings-key-9", "corr-sav-9"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});
