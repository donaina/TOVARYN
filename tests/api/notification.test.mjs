// Notifications (ticket B27a): pure rules only.
//
// The store and dispatcher have their own database tests. This file proves the
// decisions that must hold before either runs: recipient policy, the provisional
// contact gate, governed-template rendering, and the state vocabulary.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import {
  authorizeNotificationSend,
  authorizeNotificationView,
  canTransitionNotification,
  createNotificationError,
  isNotificationTerminal,
  maskRecipient,
  provisionalContactError,
  renderNotificationTemplate,
  sandboxRecipientError,
  templateDefinitionError
} from "../../apps/api/src/domain/notification.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const BUSINESS_ID = "33333333-3333-3333-3333-333333333333";
const AT = "2026-10-20T10:00:00.000Z";

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["notification.send", "notification.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    clientId: "tovaryn-web",
    ...overrides
  };
}

function request(overrides = {}) {
  return {
    templateKey: "request.decision.approved",
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcomeBasis: "KNOWN",
    locale: "en",
    recipientReference: "synthetic.customer@example.test",
    variables: { request_reference: "REQ-1001", customer_reference: "CUST-1001" },
    businessReferenceType: "OPERATIONAL_REQUEST",
    businessReferenceId: BUSINESS_ID,
    priority: "NORMAL",
    expiresAt: null,
    correlationId: "corr-notification-1",
    ...overrides
  };
}

function template(overrides = {}) {
  return {
    templateKey: "request.decision.approved",
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcomeBasis: "KNOWN",
    locale: "en",
    version: 1,
    subject: "Your request {{request_reference}} was approved",
    body: "Hello. Request {{request_reference}} for customer {{customer_reference}} was approved.",
    variables: ["request_reference", "customer_reference"],
    ...overrides
  };
}

// ── Authorization ────────────────────────────────────────────────────────────

test("sending needs notification.send, not case or request permission", () => {
  assert.equal(authorizeNotificationSend(principal(), TENANT).allowed, true);

  const denied = authorizeNotificationSend(
    principal({ permissions: ["notification.view", "case.comment", "request.create"] }),
    TENANT
  );
  assert.equal(denied.allowed, false);
  assert.equal(denied.reason, "missing_permission");
});

test("reading needs notification.view and the caller's tenant must match", () => {
  assert.equal(authorizeNotificationView(principal(), TENANT).allowed, true);

  const missing = authorizeNotificationView(principal({ permissions: ["notification.send"] }), TENANT);
  assert.equal(missing.allowed, false);
  assert.equal(missing.reason, "missing_permission");

  const otherTenant = authorizeNotificationView(principal({ tenantId: OTHER_TENANT }), TENANT);
  assert.equal(otherTenant.allowed, false);
  assert.equal(otherTenant.reason, "tenant_mismatch");
});

// ── Recipient policy ────────────────────────────────────────────────────────

test("the sandbox accepts only synthetic .test recipients", () => {
  for (const address of [
    "synthetic.customer@example.test",
    "a@example.test",
    "ops+alerts@sub.example.test"
  ]) {
    assert.equal(sandboxRecipientError(address), null, address);
  }

  for (const address of [
    "real.customer@bank.example",
    "real.customer@example.com",
    "real.customer@example.test.evil",
    "no-at-sign",
    "a@b@example.test",
    ""
  ]) {
    const error = sandboxRecipientError(address);
    assert.notEqual(error, null, address);
    assert.equal(error.code, "recipient_blocked");
  }
});

test("a provisional outcome may not contact a customer, but may notify staff", () => {
  const refused = provisionalContactError("CUSTOMER", "PROVISIONAL");
  assert.notEqual(refused, null);
  assert.equal(refused.code, "provisional_contact_refused");
  assert.equal(refused.field, "outcome_basis");

  assert.equal(provisionalContactError("STAFF", "PROVISIONAL"), null);
  assert.equal(provisionalContactError("CUSTOMER", "KNOWN"), null);
  assert.equal(provisionalContactError("STAFF", "KNOWN"), null);
});

// ── Create-request invariants ────────────────────────────────────────────────

test("a valid request passes the shared invariants", () => {
  assert.equal(createNotificationError(request(), AT), null);
});

test("a provisional customer request is refused before any template lookup", () => {
  const error = createNotificationError(
    request({
      templateKey: "operation.result.unknown",
      outcomeBasis: "PROVISIONAL"
    }),
    AT
  );
  assert.notEqual(error, null);
  assert.equal(error.code, "provisional_contact_refused");
});

test("a real-looking recipient is refused by the sandbox policy", () => {
  const error = createNotificationError(
    request({ recipientReference: "customer@real-bank.example" }),
    AT
  );
  assert.notEqual(error, null);
  assert.equal(error.code, "recipient_blocked");
  assert.equal(error.field, "recipient_reference");
});

test("template, business reference, priority and expiry are checked", () => {
  const cases = [
    [request({ templateKey: "NotADottedKey" }), "template_not_found"],
    [request({ businessReferenceType: "lowercase" }), "template_invalid"],
    [request({ businessReferenceId: "not-a-uuid" }), "template_invalid"],
    [request({ priority: "URGENT" }), "template_invalid"],
    [request({ correlationId: "" }), "template_invalid"],
    [request({ expiresAt: "2026-10-19T10:00:00.000Z" }), "expired"],
    [request({ expiresAt: "tomorrow" }), "expired"]
  ];

  for (const [input, code] of cases) {
    const error = createNotificationError(input, AT);
    assert.notEqual(error, null);
    assert.equal(error.code, code);
  }
});

// ── Template governance ─────────────────────────────────────────────────────

test("a template's declared variables must exactly match its placeholders", () => {
  assert.equal(templateDefinitionError(template()), null);

  const missingDeclaration = templateDefinitionError(
    template({ variables: ["request_reference"] })
  );
  assert.equal(missingDeclaration.code, "template_invalid");

  const unusedDeclaration = templateDefinitionError(
    template({ variables: ["request_reference", "customer_reference", "unused"] })
  );
  assert.equal(unusedDeclaration.code, "template_invalid");

  const duplicate = templateDefinitionError(
    template({ variables: ["request_reference", "request_reference", "customer_reference"] })
  );
  assert.equal(duplicate.code, "template_invalid");
});

test("a template cannot contain an unclosed placeholder", () => {
  const error = templateDefinitionError(
    template({ body: "Hello {{customer_reference" })
  );
  assert.equal(error.code, "template_invalid");
});

// ── Rendering ───────────────────────────────────────────────────────────────

test("rendering substitutes the exact declared set", () => {
  const rendered = renderNotificationTemplate(template(), {
    request_reference: "REQ-1001",
    customer_reference: "CUST-1001"
  });

  assert.equal(rendered.ok, true);
  assert.equal(rendered.subject, "Your request REQ-1001 was approved");
  assert.match(rendered.body, /REQ-1001/);
  assert.match(rendered.body, /CUST-1001/);
  assert.doesNotMatch(rendered.body, /\{\{/);
});

test("missing, unknown and unsafe values are refused", () => {
  const missing = renderNotificationTemplate(template(), { request_reference: "REQ-1001" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "variable_missing");

  const unknown = renderNotificationTemplate(template(), {
    request_reference: "REQ-1001",
    customer_reference: "CUST-1001",
    amount: "1000"
  });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, "variable_unknown");

  for (const bad of ["<script>alert(1)</script>", "line\nbreak", "x".repeat(201)]) {
    const invalid = renderNotificationTemplate(template(), {
      request_reference: "REQ-1001",
      customer_reference: bad
    });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.error.code, "variable_invalid");
  }
});

// ── Masking and state ───────────────────────────────────────────────────────

test("the recipient is masked before it leaves the boundary", () => {
  assert.equal(maskRecipient("synthetic.customer@example.test"), "s***@example.test");
  assert.equal(maskRecipient("a@example.test"), "***@example.test");
  assert.equal(maskRecipient("not-an-address"), "***");
});

test("provider acceptance is not terminal, because a receipt can still arrive", () => {
  assert.equal(isNotificationTerminal("PROVIDER_ACCEPTED"), false);
  assert.equal(isNotificationTerminal("DELIVERED"), true);
  assert.equal(isNotificationTerminal("FAILED"), true);

  assert.equal(canTransitionNotification("QUEUED", "SENDING"), true);
  assert.equal(canTransitionNotification("SENDING", "PROVIDER_ACCEPTED"), true);
  assert.equal(canTransitionNotification("PROVIDER_ACCEPTED", "DELIVERED"), true);
  assert.equal(canTransitionNotification("SENDING", "QUEUED"), true);
  assert.equal(canTransitionNotification("DELIVERED", "SENDING"), false);
  assert.equal(canTransitionNotification("FAILED", "QUEUED"), false);
});
