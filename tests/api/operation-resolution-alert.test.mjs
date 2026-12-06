// Operator alert batch for unresolved operations (ticket B17).
//
// Pure unit test: a fake pool stands in for PostgreSQL. No database, no network.
// Proves the worker raises one alert per unresolved operation, dedups within a
// process run, and records a durable outbox alert event.

import test from "node:test";
import assert from "node:assert/strict";

import { alertUnresolvedOperations } from "../../apps/api/src/persistence/operation-resolution-alert.js";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OP_ID_1 = "dddddddd-0000-0000-0000-000000000001";
const OP_ID_2 = "dddddddd-0000-0000-0000-000000000002";
const REQ_ID = "cccccccc-0000-0000-0000-000000000001";
const AT = "2026-10-21T12:00:00.000Z";

function operationRow(operationId, requestId, makerSubject, initiatedBySubject, createdAt) {
  return {
    id: operationId,
    tenant_id: TENANT,
    request_id: requestId,
    operation_type: "CHANGE_PHONE",
    status: "UNKNOWN",
    external_reference: null,
    attempt_count: 1,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
    resolution_evidence_reference: null,
    created_at: new Date(createdAt),
    updated_at: new Date(createdAt),
    maker_subject: makerSubject,
    initiated_by_subject: initiatedBySubject
  };
}

class FakeQueryError extends Error {
  constructor(message) {
    super(message);
    this.name = "FakeQueryError";
  }
}

/** A fake pool whose client records every query and returns seeded SELECT rows. */
function fakePool(selectRows = [], shouldThrow = false) {
  const queries = [];
  const enqueued = [];

  const client = {
    async query(sql, values = []) {
      queries.push({ sql: String(sql), values });
      if (shouldThrow) throw new FakeQueryError("database is gone");
      const normalized = String(sql).trim();
      if (normalized === "BEGIN" || normalized === "COMMIT" || normalized === "ROLLBACK") {
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith("SELECT")) {
        return { rows: [...selectRows], rowCount: selectRows.length };
      }
      // The real enqueueEvent writes INSERT INTO outbox_event ... ; capture it.
      if (normalized.startsWith("INSERT INTO outbox_event")) {
        enqueued.push(values);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {}
  };

  return {
    client,
    queries,
    enqueued,
    async connect() {
      return client;
    }
  };
}

function principalFields(values) {
  // Extract the outbox event payload from an enqueueEvent INSERT call's values.
  return JSON.parse(String(values[6]));
}

// ── dedup within a run ─────────────────────────────────────────────────────

test("alert batch raises one alert per unresolved operation and dedups within a run", async () => {
  const rows = [operationRow(OP_ID_1, REQ_ID, "user:maker", "user:checker", AT), operationRow(OP_ID_2, REQ_ID, "user:maker", "user:checker", AT)];
  const pool = fakePool(rows);
  const alreadyAlerted = new Set();

  const summary = await alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted);

  assert.equal(summary.scanned, 2);
  assert.equal(summary.alerted, 2);
  assert.equal(summary.skippedAlreadyAlerted, 0);
  assert.equal(pool.enqueued.length, 2);

  const payloads = pool.enqueued.map(principalFields);
  assert.equal(payloads[0].operation_id, OP_ID_1);
  assert.equal(payloads[0].evidence_required, true);
  assert.equal(payloads[0].resolved, false);
  assert.equal(payloads[1].operation_id, OP_ID_2);
  assert.equal(alreadyAlerted.has(OP_ID_1), true);
  assert.equal(alreadyAlerted.has(OP_ID_2), true);

  // Second pass: same operations already alerted → skipped, no new outbox events.
  const summary2 = await alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted);
  assert.equal(summary2.scanned, 2);
  assert.equal(summary2.alerted, 0);
  assert.equal(summary2.skippedAlreadyAlerted, 2);
  assert.equal(pool.enqueued.length, 2);
});

// ── already-resolved operations are not alerted ────────────────────────

test("alert batch skips operations that are not UNKNOWN or already resolved", async () => {
  const resolvedRow = operationRow(OP_ID_1, REQ_ID, "user:maker", "user:checker", AT);
  resolvedRow.status = "SUCCEEDED";
  resolvedRow.resolved_at = new Date(AT);
  resolvedRow.resolved_by = "resolver";

  const pendingRow = operationRow(OP_ID_2, REQ_ID, "user:maker", "user:checker", AT);
  pendingRow.status = "UNKNOWN";
  pendingRow.resolved_at = null;

  const pool = fakePool([resolvedRow, pendingRow]);
  const alreadyAlerted = new Set();

  const summary = await alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted);

  assert.equal(summary.scanned, 2);
  assert.equal(summary.alerted, 1);
  assert.equal(summary.skippedAlreadyAlerted, 0);
  assert.equal(pool.enqueued.length, 1);
  assert.equal(JSON.parse(String(pool.enqueued[0][6])).operation_id, OP_ID_2);
});

// ── empty result ───────────────────────────────────────────────────────

test("alert batch with no unresolved operations reports zero", async () => {
  const pool = fakePool([]);
  const alreadyAlerted = new Set();

  const summary = await alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted);

  assert.equal(summary.scanned, 0);
  assert.equal(summary.alerted, 0);
  assert.equal(summary.skippedAlreadyAlerted, 0);
  assert.equal(pool.enqueued.length, 0);
});

// ── failure propagates and does not swallow ────────────────────────────

test("alert batch propagates database errors", async () => {
  const pool = fakePool([], true);
  const alreadyAlerted = new Set();

  await assert.rejects(
    alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted),
    (error) => error.name === "FakeQueryError"
  );
});

// ── outbox event carries the operation evidence ────────────────────────

test("alert outbox event names the operation and marks evidence required", async () => {
  const pool = fakePool([operationRow(OP_ID_1, REQ_ID, "user:maker", "user:checker", AT)]);
  const alreadyAlerted = new Set();

  await alertUnresolvedOperations(pool, TENANT, 10, alreadyAlerted);

  assert.equal(pool.enqueued.length, 1);
  const [, tenantId, aggregateType, aggregateId, eventType, eventVersion, , producer, occurredAt, correlationId] = pool.enqueued[0];
  assert.equal(tenantId, TENANT);
  assert.equal(aggregateType, "OPERATION");
  assert.equal(aggregateId, OP_ID_1);
  assert.equal(eventType, "operation.resolution.alerted");
  assert.equal(eventVersion, "1.0");
  assert.equal(producer, "tovaryn-operation-resolution-worker");
  assert.ok(occurredAt instanceof Date, "occurredAt is recorded as a timestamp");
  assert.equal(correlationId, OP_ID_1);
  const payload = JSON.parse(String(pool.enqueued[0][6]));
  assert.equal(payload.operation_id, OP_ID_1);
  assert.equal(payload.request_id, REQ_ID);
  assert.equal(payload.status, "UNKNOWN");
  assert.equal(payload.evidence_required, true);
  assert.equal(payload.resolved, false);
});
