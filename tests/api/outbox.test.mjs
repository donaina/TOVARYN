// Outbox events, pure part (ticket B14b).
// Source of truth: docs/05-Engineering/06-Event_Engineering_Standards.md
// §4 (naming), §5/§6 (envelope and required metadata), §8 (occurred_at),
// §13 (payload), §31 (backoff), §53 (large payloads).
//
// Nothing here touches a database, so this file runs in `npm test`. The parts
// that only a real PostgreSQL can prove — the claim, the lease, the atomicity —
// are in tests/db/outbox-publisher.test.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildEventEnvelope,
  exponentialBackoff,
  isValidEventType,
  OUTBOX_STATUSES,
  validateOutboxEventInput
} from "../../apps/api/src/domain/outbox.ts";

const RECORD = {
  id: "0f0f0f0f-0000-0000-0000-000000000001",
  tenantId: "11111111-1111-1111-1111-111111111111",
  aggregateType: "operational_request",
  aggregateId: "22222222-0000-0000-0000-000000000002",
  eventType: "workflow.instance.approved",
  eventVersion: "1.0",
  occurredAt: "2026-10-19T10:00:00.000Z",
  producer: "workflow-service",
  correlationId: "corr-1",
  causationId: null,
  payload: { request_id: "22222222-0000-0000-0000-000000000002" }
};

function input(overrides = {}) {
  return {
    tenantId: RECORD.tenantId,
    aggregateType: RECORD.aggregateType,
    aggregateId: RECORD.aggregateId,
    eventType: RECORD.eventType,
    eventVersion: RECORD.eventVersion,
    producer: RECORD.producer,
    occurredAt: RECORD.occurredAt,
    correlationId: "corr-1",
    payload: RECORD.payload,
    ...overrides
  };
}

// ── §4 event naming ───────────────────────────────────────────────────────────

test("accepts the documented <domain>.<entity>.<past-tense-action> names (§4)", () => {
  for (const name of [
    "workflow.instance.approved",
    "workflow.task.assigned",
    "document.file.verified",
    "partner.application.suspended",
    // Segments may be deeper than three. §4 gives a pattern, not a maximum, and
    // refusing a well-formed longer name would be inventing a rule.
    "workflow.instance.approval.granted"
  ]) {
    assert.equal(isValidEventType(name), true, `${name} should be accepted`);
  }
});

test("rejects event names that do not match the documented pattern (§4)", () => {
  const rejected = [
    ["", "empty"],
    ["workflow", "one segment"],
    ["workflow.approved", "two segments"],
    ["Workflow.Instance.Approved", "upper case"],
    ["workflow.instance.Approved", "upper case last segment"],
    ["workflow..approved", "empty segment"],
    ["workflow.instance.", "trailing separator"],
    [".workflow.instance", "leading separator"],
    ["workflow.instance.approved.", "trailing dot"],
    ["workflow_instance.approved", "underscore"],
    ["workflow-instance.approved", "dash"],
    ["1workflow.instance.approved", "digit-leading segment"],
    ["workflow.1instance.approved", "digit-leading segment"]
  ];
  for (const [name, why] of rejected) {
    assert.equal(isValidEventType(name), false, `${name} (${why}) should be rejected`);
  }
});

// ── §5/§6/§8 the envelope ─────────────────────────────────────────────────────

test("assembles the standard envelope and keeps `data` as the payload (§5)", () => {
  assert.deepEqual(buildEventEnvelope(RECORD), {
    event_id: RECORD.id,
    event_type: "workflow.instance.approved",
    event_version: "1.0",
    occurred_at: "2026-10-19T10:00:00.000Z",
    producer: "workflow-service",
    correlation_id: "corr-1",
    causation_id: null,
    tenant_id: RECORD.tenantId,
    aggregate_type: "operational_request",
    aggregate_id: "22222222-0000-0000-0000-000000000002",
    data: { request_id: "22222222-0000-0000-0000-000000000002" }
  });
});

test("carries no field the standards and the reviewed extension do not describe (§5)", () => {
  // A drift guard: adding to the envelope is a contract change that a consumer in
  // another service would have to be told about, so it must not happen by someone
  // casually extending a mapper.
  //
  // The reviewed set is §5 plus `aggregate_type`/`aggregate_id`, which were added
  // deliberately on 2026-10-19 for §37 ordering and §12 aggregate-version dedup.
  // `institution_id` is the one documented field that is deliberately absent — see
  // the open item in the domain module.
  assert.deepEqual(Object.keys(buildEventEnvelope(RECORD)).sort(), [
    "aggregate_id",
    "aggregate_type",
    "causation_id",
    "correlation_id",
    "data",
    "event_id",
    "event_type",
    "event_version",
    "occurred_at",
    "producer",
    "tenant_id"
  ]);
});

test("carries the aggregate a consumer needs to order by (§37)", () => {
  // Without this a consumer in another service sees only `data`, and cannot tell
  // which entity the event belongs to, so it cannot order events for one entity or
  // use an aggregate version as a deduplication key (§12).
  const envelope = buildEventEnvelope({
    ...RECORD,
    aggregateType: "case",
    aggregateId: "44444444-0000-0000-0000-000000000004"
  });
  assert.equal(envelope.aggregate_type, "case");
  assert.equal(envelope.aggregate_id, "44444444-0000-0000-0000-000000000004");
});

test("keeps `occurred_at` separate from publication time (§8)", () => {
  // §8: occurred_at is when the business fact happened. The publisher must not be
  // able to substitute a dispatch time, because a consumer uses this field to
  // reason about when things actually happened.
  const envelope = buildEventEnvelope({ ...RECORD, occurredAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(envelope.occurred_at, "2026-01-01T00:00:00.000Z");
});

// ── §13/§53 payload validation at enqueue ─────────────────────────────────────

test("accepts a well-formed event input", () => {
  assert.deepEqual(validateOutboxEventInput(input()), { ok: true });
});

test("requires every §6 metadata field", () => {
  const required = [
    "tenantId",
    "aggregateType",
    "aggregateId",
    "eventType",
    "eventVersion",
    "producer",
    "occurredAt",
    "correlationId"
  ];

  for (const field of required) {
    const result = validateOutboxEventInput(input({ [field]: "" }));
    assert.equal(result.ok, false, `${field} empty should fail`);
    if (!result.ok) {
      assert.ok(
        result.errors.some((error) => error.field === field),
        `${field}: expected an error on that field, got ${JSON.stringify(result.errors)}`
      );
    }
  }
});

test("requires a correlation id, which is what §10 exists for", () => {
  const result = validateOutboxEventInput(input({ correlationId: undefined }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.some((error) => error.field === "correlationId"));
});

test("leaves causation optional (§11 says `may`)", () => {
  assert.deepEqual(validateOutboxEventInput(input({ causationId: null })), { ok: true });
  assert.deepEqual(validateOutboxEventInput(input({ causationId: "evt-1" })), { ok: true });
});

test("rejects a non-UTC or unparseable occurredAt (§8)", () => {
  for (const bad of ["2026-10-19T10:00:00+01:00", "2026-10-19 10:00:00", "yesterday", ""]) {
    const result = validateOutboxEventInput(input({ occurredAt: bad }));
    assert.equal(result.ok, false, `${bad} should be rejected`);
    if (!result.ok) assert.ok(result.errors.some((error) => error.code === "invalid_timestamp"));
  }
});

test("rejects a malformed event type with the naming rule in the message (§4)", () => {
  const result = validateOutboxEventInput(input({ eventType: "Workflow.Approved" }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const error = result.errors.find((e) => e.code === "invalid_event_type");
    assert.ok(error, "expected an invalid_event_type error");
    assert.match(error.message, /<domain>\.<entity>\.<past-tense-action>/);
  }
});

test("refuses a payload that has no unambiguous JSON form (§13, §53)", () => {
  // The same failure mode `requestFingerprint` refuses in B14a, for the same
  // reason: `JSON.stringify` would silently drop these on the way into jsonb, and
  // a consumer would receive an event describing less than the producer sent.
  const cases = [
    ["top-level undefined", undefined],
    ["nested undefined", { request_id: "r1", note: undefined }],
    ["non-finite number", { amount: Number.POSITIVE_INFINITY }],
    ["NaN", { amount: Number.NaN }],
    ["bigint", { amount: 10n }],
    ["Date instance", { occurred: new Date("2026-10-19T10:00:00.000Z") }],
    ["Map", new Map([["a", 1]])]
  ];

  for (const [why, payload] of cases) {
    const result = validateOutboxEventInput(input({ payload }));
    assert.equal(result.ok, false, `${why} should be rejected`);
    if (!result.ok) assert.ok(result.errors.some((error) => error.code === "invalid_payload"), why);
  }
});

test("accepts a top-level array payload", () => {
  // node-postgres treats a top-level array as a Postgres array literal, which a
  // jsonb column rejects. The store serialises explicitly for this reason; this
  // pins the domain rule so the two cannot drift apart.
  assert.deepEqual(validateOutboxEventInput(input({ payload: [1, "two", { three: 3 }] })), {
    ok: true
  });
});

test("accepts a null payload but not an absent one", () => {
  assert.deepEqual(validateOutboxEventInput(input({ payload: null })), { ok: true });
  const missing = validateOutboxEventInput(input({ payload: undefined }));
  assert.equal(missing.ok, false);
});

// ── §31 backoff ───────────────────────────────────────────────────────────────

test("starts the backoff at baseMs and grows by the factor (§31)", () => {
  const delay = exponentialBackoff({ baseMs: 1000, factor: 3, maxMs: 60_000 });
  assert.equal(delay(1), 1000);
  assert.equal(delay(2), 3000);
  assert.equal(delay(3), 9000);
});

test("caps the backoff so arithmetic alone cannot park an event (§31)", () => {
  const delay = exponentialBackoff({ baseMs: 1000, factor: 10, maxMs: 30_000 });
  assert.equal(delay(1), 1000);
  assert.equal(delay(2), 10_000);
  assert.equal(delay(3), 30_000);
  assert.equal(delay(9), 30_000);
});

test("holds the delay constant when the factor is 1", () => {
  const delay = exponentialBackoff({ baseMs: 250, factor: 1, maxMs: 60_000 });
  assert.equal(delay(1), 250);
  assert.equal(delay(5), 250);
});

test("never returns a negative or fractional delay", () => {
  const delay = exponentialBackoff({ baseMs: 100, factor: 2, maxMs: 60_000 });
  // Defensive: a nonsense attempt number must still produce a usable timestamp,
  // because the publisher converts this straight into `available_at`.
  assert.equal(delay(0), 100);
  assert.equal(delay(-5), 100);
  assert.equal(Number.isInteger(delay(4)), true);
});

// ── the code and the database must agree on the vocabulary ────────────────────

test("the status vocabulary is exactly the one 0001 constrains", () => {
  // Mirrors the CHECK in db/migrations/0001_init.sql. The DB test asserts the
  // other direction (that the constraint accepts exactly these).
  assert.deepEqual([...OUTBOX_STATUSES], ["PENDING", "CLAIMED", "PUBLISHED", "FAILED"]);
});
