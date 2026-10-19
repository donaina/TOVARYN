// Audit evidence rules (ticket B12).
//
// These are the decisions that determine what may become evidence: which fields
// are required, which values are refused, and which secrets are stripped before
// anything reaches SQL. They are pure, so they are tested without a database.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import {
  AUDIT_MAX_JSON_BYTES,
  AuditEventInputError,
  REDACTED,
  actorTypeForIdentityKind,
  buildAuditEvent,
  decodeAuditCursor,
  encodeAuditCursor,
  redactAuditValue,
  validateAuditEventInput
} from "../../apps/api/src/domain/audit.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const REQUEST = "22222222-0000-0000-0000-000000000002";
const EVENT_ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-10-19T10:00:00.000Z";

function input(overrides = {}) {
  return {
    scope: "TENANT",
    tenantId: TENANT,
    eventType: "BUSINESS_CONTROL",
    action: "request.approved",
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: "staff-1" },
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: REQUEST,
    sourceModule: "tovaryn-api",
    occurredAt: AT,
    correlationId: "corr-1",
    ...overrides
  };
}

// ── Assembly ─────────────────────────────────────────────────────────────────

test("assembles a draft with the producer's time and the caller's identity (§5, §9)", () => {
  const draft = buildAuditEvent(input(), EVENT_ID);

  assert.deepEqual(draft, {
    id: EVENT_ID,
    scope: "TENANT",
    tenantId: TENANT,
    eventType: "BUSINESS_CONTROL",
    action: "request.approved",
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: "staff-1", effectiveId: null },
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: REQUEST,
    sourceModule: "tovaryn-api",
    occurredAt: AT,
    correlationId: "corr-1",
    requestId: null,
    channel: null,
    reason: null,
    workflowInstanceId: null,
    beforeState: null,
    afterState: null,
    metadata: {}
  });
  // `recordedAt` is absent by design: only the database may stamp when evidence
  // was recorded (§7, §52).
  assert.equal("recordedAt" in draft, false);
});

test("defaults occurredAt to now only when the producer supplies no time", () => {
  const before = Date.now();
  const draft = buildAuditEvent(input({ occurredAt: undefined }), EVENT_ID);
  const occurred = Date.parse(draft.occurredAt);
  assert.ok(occurred >= before && occurred <= Date.now() + 1000);
});

test("collects every validation problem in one failure", () => {
  const errors = validateAuditEventInput(
    input({
      action: "Approved Request",
      outcome: "MAYBE",
      resourceType: "operational_request",
      actor: { type: "ROBOT", id: "" },
      occurredAt: "2026-10-19",
      correlationId: "has spaces"
    })
  );

  const fields = errors.map((error) => error.field);
  assert.ok(fields.includes("action"));
  assert.ok(fields.includes("outcome"));
  assert.ok(fields.includes("resourceType"));
  assert.ok(fields.includes("actor.type"));
  assert.ok(fields.includes("actor.id"));
  assert.ok(fields.includes("occurredAt"));
  assert.ok(fields.includes("correlationId"));
});

test("build refuses an invalid event rather than storing a partial one", () => {
  assert.throws(
    () => buildAuditEvent(input({ action: "not dotted" }), EVENT_ID),
    (error) => error instanceof AuditEventInputError && error.errors.length === 1
  );
});

test("requires a tenant for TENANT scope and forbids one for PLATFORM scope (§16)", () => {
  assert.deepEqual(
    validateAuditEventInput(input({ tenantId: undefined })).map((e) => e.field),
    ["tenantId"]
  );

  const platform = buildAuditEvent(
    input({ scope: "PLATFORM", tenantId: null, eventType: "ADMINISTRATIVE", action: "configuration.changed" }),
    EVENT_ID
  );
  assert.equal(platform.scope, "PLATFORM");
  assert.equal(platform.tenantId, null);

  assert.deepEqual(
    validateAuditEventInput(input({ scope: "PLATFORM", tenantId: TENANT })).map((e) => e.field),
    ["tenantId"]
  );
});

// ── Redaction (§24) ──────────────────────────────────────────────────────────

test("redacts secrets by key name, including nested objects and arrays", () => {
  const result = redactAuditValue({
    password: "hunter2",
    nested: { accessToken: "abc", note: "kept" },
    headers: [{ Authorization: "Bearer x" }, { accept: "application/json" }],
    card: { cvv: "123", pan: "4111111111111111" }
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    password: REDACTED,
    nested: { accessToken: REDACTED, note: "kept" },
    headers: [{ Authorization: REDACTED }, { accept: "application/json" }],
    card: { cvv: REDACTED, pan: REDACTED }
  });
});

test("matches key names regardless of case and punctuation", () => {
  const result = redactAuditValue({
    "access-token": "a",
    ACCESS_TOKEN: "b",
    client_secret: "c",
    privateKey: "d",
    Pin: "1234"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.values(result.value), [REDACTED, REDACTED, REDACTED, REDACTED, REDACTED]);
});

test("redacts before/after state and metadata before they reach the store", () => {
  const draft = buildAuditEvent(
    input({
      beforeState: { phone: "+10000000000", password: "old" },
      afterState: { phone: "+10000000001", password: "new" },
      metadata: { request: { token: "t" }, note: "kept" }
    }),
    EVENT_ID
  );

  assert.deepEqual(draft.beforeState, { phone: "+10000000000", password: REDACTED });
  assert.deepEqual(draft.afterState, { phone: "+10000000001", password: REDACTED });
  assert.deepEqual(draft.metadata, { request: { token: REDACTED }, note: "kept" });
});

test("does not mutate the caller's objects", () => {
  const metadata = { password: "hunter2", nested: { token: "t" } };
  const before = structuredClone(metadata);

  buildAuditEvent(input({ metadata }), EVENT_ID);

  // The same object may still be needed by the business operation whose evidence
  // this is; redaction copies rather than edits.
  assert.deepEqual(metadata, before);
});

test("refuses values that cannot be represented unambiguously as JSON", () => {
  const circular = {};
  circular.self = circular;

  for (const [value, reason] of [
    [circular, /circular reference/],
    [{ when: new Date() }, /ISO strings/],
    [{ amount: Number.POSITIVE_INFINITY }, /finite/],
    [{ fn: () => undefined }, /unsupported/]
  ]) {
    assert.throws(
      () => buildAuditEvent(input({ metadata: value }), EVENT_ID),
      (error) => error instanceof AuditEventInputError && reason.test(error.errors[0].message)
    );
  }
});

test("refuses structured values nested beyond the documented bound", () => {
  let deep = { value: 1 };
  for (let i = 0; i < 12; i += 1) deep = { next: deep };

  assert.throws(
    () => buildAuditEvent(input({ metadata: deep }), EVENT_ID),
    /nested deeper than/
  );
});

test("refuses structured values larger than the documented bound", () => {
  const large = { note: "x".repeat(AUDIT_MAX_JSON_BYTES) };
  const errors = validateAuditEventInput(input({ metadata: large }));

  assert.deepEqual(errors.map((error) => error.field), ["metadata"]);
  assert.match(errors[0].message, /bytes/);
});

// ── Actor mapping (§8) ───────────────────────────────────────────────────────

test("maps each authenticated identity kind onto the actor vocabulary", () => {
  assert.equal(actorTypeForIdentityKind("staff"), "USER");
  assert.equal(actorTypeForIdentityKind("service"), "SERVICE");
  assert.equal(actorTypeForIdentityKind("partner"), "PARTNER_APPLICATION");
  assert.equal(actorTypeForIdentityKind("customer"), "CUSTOMER");
});

// ── Cursors (§5-§11) ─────────────────────────────────────────────────────────

test("a cursor round-trips the sort key and is opaque to the client", () => {
  const cursor = { occurredAt: AT, id: EVENT_ID };
  const encoded = encodeAuditCursor(cursor);

  assert.doesNotMatch(encoded, /occurred_at|2026-10-19|33333333/);
  assert.deepEqual(decodeAuditCursor(encoded), cursor);
});

test("a tampered or malformed cursor is refused, not silently ignored", () => {
  const encoded = encodeAuditCursor({ occurredAt: AT, id: EVENT_ID });
  const tampered = `${encoded.slice(0, -1)}${encoded.endsWith("A") ? "B" : "A"}`;

  assert.equal(decodeAuditCursor(tampered), null);
  assert.equal(decodeAuditCursor("not base64!"), null);
  assert.equal(decodeAuditCursor(Buffer.from("{}").toString("base64url")), null);

  const wrongTime = Buffer.from(JSON.stringify({ t: "yesterday", i: EVENT_ID })).toString("base64url");
  assert.equal(decodeAuditCursor(wrongTime), null);

  const wrongId = Buffer.from(JSON.stringify({ t: AT, i: "not-a-uuid" })).toString("base64url");
  assert.equal(decodeAuditCursor(wrongId), null);
});
