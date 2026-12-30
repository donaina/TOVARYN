// Durable notification store and dispatcher (ticket B27a).
//
// Proves what the route and pure rules cannot:
//   * the request, outbox intent and audit event commit together;
//   * the recipient and variable values do not leak into the event or audit;
//   * the provisional customer gate and the sandbox recipient policy are real;
//   * keyed POSTs replay once and leave no claim when the effect fails;
//   * the dispatcher records an immutable attempt and never calls acceptance
//     delivery;
//   * retries are bounded, permanent failures are terminal, and expiry wins;
//   * a duplicate event cannot send twice;
//   * PostgreSQL rejects mutation of delivery, receipt and template history.
//
// Requires DATABASE_URL:
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";
import { dispatchNotificationBatch } from "../../apps/api/src/persistence/notification-dispatcher.ts";
import { createNotificationService } from "../../apps/api/src/persistence/notification-store.ts";
import { claimOutboxEvents } from "../../apps/api/src/persistence/outbox-publisher.ts";
import { enqueueEvent } from "../../apps/api/src/persistence/outbox-store.ts";
import { SandboxEmailProvider } from "../../apps/api/src/notifications/sandbox-email-provider.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_notification_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const BUSINESS_ID = "33333333-3333-3333-3333-333333333333";
const APPROVED_TEMPLATE = "a1000000-0000-4000-8000-000000000001";
const APPROVED_VERSION_1 = "b1000000-0000-4000-8000-000000000001";
// A fixed wall-clock date would be compared against the database's `now()` when
// the outbox row is inserted. Use a near-future base so every event is already
// eligible when the test supplies its dispatch time, without sleeping.
const BASE = Date.now() + 300_000;
const AT = new Date(BASE).toISOString();
const DISPATCH_AT = new Date(BASE + 5_000).toISOString();
const SECOND_DISPATCH_AT = new Date(BASE + 7_000).toISOString();
const RECEIPT_AT = new Date(BASE + 9_000).toISOString();
const EXPIRES_AT = new Date(BASE + 1_000).toISOString();
const EXPIRY_DISPATCH_AT = new Date(BASE + 2_000).toISOString();

const STAFF = {
  author: "22222222-0000-0000-0000-000000000001"
};

let keyCounter = 0;

function principal(overrides = {}) {
  return {
    subject: "user:author",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["notification.send", "notification.view"],
    expiresAt: 9_999_999_999,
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

function idemFor(key, payload, at = AT) {
  return {
    key,
    operation: "notification.send",
    fingerprint: requestFingerprint(payload),
    at
  };
}

function nextKey(prefix = "key") {
  keyCounter += 1;
  return `${prefix}-${keyCounter}`;
}

function publisher(overrides = {}) {
  return {
    workerId: "worker-notification-1",
    leaseMs: 60_000,
    maxAttempts: 3,
    retryDelayMs: () => 0,
    ...overrides
  };
}

function dispatcherOptions(overrides = {}) {
  return {
    publisher: publisher(overrides.publisher),
    limit: overrides.limit ?? 10,
    staleSendingMs: overrides.staleSendingMs ?? 60_000
  };
}

function accepted(at, reference = "fake-ref-1") {
  return {
    accepted: true,
    provider: "fake-provider",
    providerReference: reference,
    acceptedAt: at
  };
}

class SequenceProvider {
  constructor(results) {
    this.name = "fake-provider";
    this.results = [...results];
    this.calls = [];
  }

  async send(message, at) {
    this.calls.push({ message, at });
    const next = this.results.shift();
    if (next === undefined) throw new Error("no scripted provider result");
    return next;
  }
}

async function counts(pool) {
  const { rows } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM notification_request) AS requests,
       (SELECT count(*)::int FROM notification_delivery) AS deliveries,
       (SELECT count(*)::int FROM notification_receipt) AS receipts,
       (SELECT count(*)::int FROM outbox_event) AS outbox,
       (SELECT count(*)::int FROM audit_event) AS audit,
       (SELECT count(*)::int FROM idempotency_record) AS idempotency`
  );
  return rows[0];
}

async function outboxRows(pool) {
  const { rows } = await pool.query(
    `SELECT id, aggregate_type, aggregate_id, event_type, status, payload
       FROM outbox_event ORDER BY created_at, id`
  );
  return rows;
}

describe("notification store and dispatcher (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createNotificationService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(pool, "notification_request, staff_user, tenant");
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
       VALUES ($1, $2, 'user:author', 'Author')`,
      [STAFF.author, TENANT]
    );
  });

  it("lists an institution's notifications newest first, page by page", async () => {
    const ids = [];
    for (const n of [1, 2, 3]) {
      const made = await service.create(principal(), TENANT, request(), idemFor(nextKey("list"), { n }));
      ids.push(made.view.notificationId);
    }
    // Two share a moment, so the id has to break the tie.
    await pool.query("UPDATE notification_request SET created_at = '2026-10-20T10:00:00Z' WHERE id = ANY($1)", [ids.slice(0, 2)]);
    await pool.query("UPDATE notification_request SET status = 'FAILED' WHERE id = $1", [ids[0]]);
    await pool.query(
      `INSERT INTO notification_delivery (id, notification_id, attempt_number, provider, status, error_code, failed_at)
       VALUES (gen_random_uuid(), $1, 1, 'fake-provider', 'FAILED', 'mailbox_full', now())`,
      [ids[0]]
    );

    const first = await service.list({ tenantId: TENANT, limit: 2 });
    const second = await service.list({ tenantId: TENANT, limit: 2, cursor: first.nextCursor });
    const older = ids.slice(0, 2).sort().reverse();
    assert.deepEqual([...first.views, ...second.views].map((v) => v.notificationId), [ids[2], ...older]);
    assert.equal(second.nextCursor, null);

    const failed = await service.list({ tenantId: TENANT, limit: 10, status: "FAILED" });
    assert.deepEqual(failed.views.map((v) => [v.notificationId, v.deliveries.map((d) => d.errorCode)]), [[ids[0], ["mailbox_full"]]]);
    assert.equal((await service.list({ tenantId: TENANT, limit: 10, businessReferenceId: BUSINESS_ID })).views.length, 3);
    assert.equal((await service.list({ tenantId: TENANT, limit: 10, businessReferenceId: TENANT })).views.length, 0);
    assert.equal((await service.list({ tenantId: OTHER_TENANT, limit: 10 })).views.length, 0);
  });

  // ── Create and atomic coupling ────────────────────────────────────────────

  it("writes the request, outbox intent and audit event in one transaction", async () => {
    const result = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-atomic", request())
    );

    assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
    assert.equal(result.view.status, "QUEUED");
    assert.equal(result.view.templateKey, "request.decision.approved");
    assert.equal(result.view.templateVersion, 1);
    assert.equal(result.view.recipientMasked, "s***@example.test");
    assert.deepEqual(result.view.deliveries, []);
    assert.equal(result.view.receipt, null);

    const state = await counts(pool);
    assert.deepEqual(state, {
      requests: 1,
      deliveries: 0,
      receipts: 0,
      outbox: 1,
      audit: 1,
      idempotency: 1
    });

    const { rows } = await pool.query(
      `SELECT tenant_id, status, recipient_reference, template_version_id, variables
         FROM notification_request`
    );
    assert.equal(rows[0].tenant_id, TENANT);
    assert.equal(rows[0].status, "QUEUED");
    assert.equal(rows[0].recipient_reference, "synthetic.customer@example.test");
    assert.equal(rows[0].template_version_id, APPROVED_VERSION_1);
    assert.deepEqual(rows[0].variables, {
      request_reference: "REQ-1001",
      customer_reference: "CUST-1001"
    });

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregate_type, "NOTIFICATION");
    assert.equal(events[0].event_type, "notification.request.created");
    assert.equal(events[0].status, "PENDING");
    assert.equal(events[0].aggregate_id, result.view.notificationId);

    // The event is an intent, not a second copy of contact data.
    const payload = JSON.stringify(events[0].payload);
    assert.doesNotMatch(payload, /synthetic\.customer@example\.test/);
    assert.doesNotMatch(payload, /REQ-1001/);
    assert.doesNotMatch(payload, /CUST-1001/);

    const { rows: audit } = await pool.query(
      `SELECT action, resource_type, resource_id, actor_id, metadata
         FROM audit_event`
    );
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, "notification.requested");
    assert.equal(audit[0].resource_type, "NOTIFICATION");
    assert.equal(audit[0].resource_id, result.view.notificationId);
    assert.equal(audit[0].actor_id, "user:author");
    assert.equal(audit[0].metadata.template_key, "request.decision.approved");
    assert.equal(audit[0].metadata.template_version, 1);
    const metadata = JSON.stringify(audit[0].metadata);
    assert.doesNotMatch(metadata, /synthetic\.customer@example\.test/);
    assert.doesNotMatch(metadata, /REQ-1001/);
  });

  it("refuses a provisional customer contact but accepts the staff operational message", async () => {
    const refused = await service.create(
      principal(),
      TENANT,
      request({
        templateKey: "operation.result.unknown",
        outcomeBasis: "PROVISIONAL"
      }),
      idemFor("key-provisional-customer", request())
    );

    assert.equal(refused.ok, false);
    assert.equal(refused.error.code, "provisional_contact_refused");
    assert.deepEqual(await counts(pool), {
      requests: 0,
      deliveries: 0,
      receipts: 0,
      outbox: 0,
      audit: 0,
      idempotency: 0
    });

    const staff = await service.create(
      principal(),
      TENANT,
      request({
        templateKey: "operation.result.unknown",
        outcomeBasis: "PROVISIONAL",
        audience: "STAFF",
        recipientReference: "ops@example.test",
        variables: { operation_reference: "OPS-1001", customer_reference: "CUST-1001" }
      }),
      idemFor("key-provisional-staff", request())
    );
    assert.equal(staff.ok, true, staff.ok ? undefined : staff.error.message);
    assert.equal(staff.view.audience, "STAFF");
    assert.equal(staff.view.status, "QUEUED");
  });

  it("refuses a non-sandbox recipient before writing anything", async () => {
    const result = await service.create(
      principal(),
      TENANT,
      request({ recipientReference: "customer@real-bank.example" }),
      idemFor("key-real-recipient", request())
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "recipient_blocked");
    assert.deepEqual(await counts(pool), {
      requests: 0,
      deliveries: 0,
      receipts: 0,
      outbox: 0,
      audit: 0,
      idempotency: 0
    });
  });

  it("refuses missing and unknown variables before writing anything", async () => {
    const missing = await service.create(
      principal(),
      TENANT,
      request({ variables: { request_reference: "REQ-1001" } }),
      idemFor("key-missing-variable", request())
    );
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, "variable_missing");

    const unknown = await service.create(
      principal(),
      TENANT,
      request({
        variables: { request_reference: "REQ-1001", customer_reference: "CUST-1001", amount: "10" }
      }),
      idemFor("key-unknown-variable", request())
    );
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error.code, "variable_unknown");
    assert.equal((await counts(pool)).requests, 0);
  });

  it("replays a keyed request once and conflicts on a changed payload", async () => {
    const payload = request();
    const key = nextKey("key-replay");
    const first = await service.create(principal(), TENANT, payload, idemFor(key, payload));
    assert.equal(first.ok, true);

    const replay = await service.create(principal(), TENANT, payload, idemFor(key, payload, RECEIPT_AT));
    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.view.notificationId, first.view.notificationId);

    assert.deepEqual(await counts(pool), {
      requests: 1,
      deliveries: 0,
      receipts: 0,
      outbox: 1,
      audit: 1,
      idempotency: 1
    });

    const conflict = await service.create(
      principal(),
      TENANT,
      request({ recipientReference: "another.customer@example.test" }),
      idemFor(key, request({ recipientReference: "another.customer@example.test" }))
    );
    assert.equal(conflict.ok, false);
    assert.equal(conflict.error.code, "idempotency_conflict");
    assert.equal((await counts(pool)).requests, 1);
  });

  it("rolls back the idempotency claim when the effect is refused", async () => {
    const unknownActor = await service.create(
      principal({ subject: "user:missing" }),
      TENANT,
      request(),
      idemFor("key-no-actor", request())
    );
    assert.equal(unknownActor.ok, false);
    assert.equal(unknownActor.error.code, "unknown_actor");
    assert.deepEqual(await counts(pool), {
      requests: 0,
      deliveries: 0,
      receipts: 0,
      outbox: 0,
      audit: 0,
      idempotency: 0
    });
  });

  it("re-checks the capability and tenant in the store, not only at the route", async () => {
    const denied = await service.create(
      principal({ permissions: ["notification.view"] }),
      TENANT,
      request(),
      idemFor("key-no-permission", request())
    );
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, "missing_permission");

    const otherTenant = await service.create(
      principal({ tenantId: OTHER_TENANT }),
      TENANT,
      request(),
      idemFor("key-other-tenant", request())
    );
    assert.equal(otherTenant.ok, false);
    assert.equal(otherTenant.error.code, "tenant_mismatch");
    assert.equal((await counts(pool)).requests, 0);
  });

  it("keeps reads tenant-scoped", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-tenant-read", request())
    );
    assert.equal(created.ok, true);

    assert.equal(await service.get(OTHER_TENANT, created.view.notificationId), null);
    const own = await service.get(TENANT, created.view.notificationId);
    assert.notEqual(own, null);
    assert.equal(own.notificationId, created.view.notificationId);
  });

  it("pins the template version a request was created with", async () => {
    const first = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-template-v1", request())
    );
    assert.equal(first.ok, true);
    assert.equal(first.view.templateVersion, 1);

    try {
      await pool.query(
        `INSERT INTO notification_template_version
           (id, template_id, version, subject, body, variables, status, created_at, published_at)
         VALUES ($1, $2, 2,
                 'Version two for {{request_reference}} and {{customer_reference}}',
                 'Version two body for {{request_reference}} and {{customer_reference}}.',
                 '["request_reference","customer_reference"]'::jsonb,
                 'PUBLISHED', $3, $3)`,
        ["b1000000-0000-4000-8000-000000000006", APPROVED_TEMPLATE, new Date(AT)]
      );
      await pool.query(
        `UPDATE notification_template SET current_version = 2 WHERE id = $1`,
        [APPROVED_TEMPLATE]
      );

      const second = await service.create(
        principal(),
        TENANT,
        request(),
        idemFor("key-template-v2", request())
      );
      assert.equal(second.ok, true);
      assert.equal(second.view.templateVersion, 2);

      const reread = await service.get(TENANT, first.view.notificationId);
      assert.equal(reread.templateVersion, 1);
    } finally {
      await pool.query(
        `UPDATE notification_template SET current_version = 1 WHERE id = $1`,
        [APPROVED_TEMPLATE]
      );
    }
  });

  // ── Dispatch and delivery ─────────────────────────────────────────────────

  it("dispatches through the sandbox, records acceptance, and only a receipt delivers", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-dispatch", request())
    );
    assert.equal(created.ok, true);

    const provider = new SandboxEmailProvider();
    const summary = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions(),
      DISPATCH_AT
    );
    assert.equal(summary.claimed, 1);
    assert.equal(summary.delivered, 1);
    assert.equal(summary.accepted, 1);
    assert.equal(summary.failed, 0);

    const acceptedView = await service.get(TENANT, created.view.notificationId);
    assert.equal(acceptedView.status, "PROVIDER_ACCEPTED");
    assert.equal(acceptedView.attemptCount, 1);
    assert.equal(acceptedView.acceptedAt, DISPATCH_AT);
    assert.equal(acceptedView.deliveredAt, null);
    assert.equal(acceptedView.deliveries.length, 1);
    assert.equal(acceptedView.deliveries[0].status, "ACCEPTED");
    assert.equal(acceptedView.deliveries[0].attemptNumber, 1);
    assert.match(acceptedView.deliveries[0].providerReference, /^sandbox-[a-f0-9]{24}$/);
    assert.equal(acceptedView.receipt, null);

    const providerReference = acceptedView.deliveries[0].providerReference;
    assert.notEqual(providerReference, null);

    const receipt = await service.recordReceipt(TENANT, created.view.notificationId, {
      providerReference,
      status: "DELIVERED",
      receivedAt: RECEIPT_AT
    });
    assert.equal(receipt.ok, true, receipt.ok ? undefined : receipt.error.message);
    assert.equal(receipt.view.status, "DELIVERED");
    assert.equal(receipt.view.deliveredAt, RECEIPT_AT);
    assert.equal(receipt.view.receipt.status, "DELIVERED");
    assert.equal(receipt.view.receipt.providerReference, providerReference);

    const replay = await service.recordReceipt(TENANT, created.view.notificationId, {
      providerReference,
      status: "DELIVERED",
      receivedAt: RECEIPT_AT
    });
    assert.equal(replay.ok, true);
    assert.equal((await counts(pool)).receipts, 1);

    const afterDelivery = await service.recordReceipt(TENANT, created.view.notificationId, {
      providerReference: "sandbox-another-reference",
      status: "FAILED",
      receivedAt: RECEIPT_AT
    });
    assert.equal(afterDelivery.ok, false);
    assert.equal(afterDelivery.error.code, "invalid_state");
  });

  it("treats a retryable failure as QUEUED and sends again on the next claim", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-retry", request())
    );
    assert.equal(created.ok, true);

    const provider = new SequenceProvider([
      {
        accepted: false,
        provider: "fake-provider",
        retryable: true,
        errorCode: "provider_unavailable",
        errorMessage: "try later"
      },
      accepted(SECOND_DISPATCH_AT, "fake-ref-2")
    ]);

    const first = await dispatchNotificationBatch(pool, provider, dispatcherOptions(), DISPATCH_AT);
    assert.equal(first.retried, 1);
    assert.equal(first.failed, 0);

    const queued = await service.get(TENANT, created.view.notificationId);
    assert.equal(queued.status, "QUEUED");
    assert.equal(queued.attemptCount, 1);
    assert.equal(queued.lastError, "try later");
    assert.equal(queued.deliveries.length, 1);
    assert.equal(queued.deliveries[0].status, "FAILED");

    const second = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions(),
      SECOND_DISPATCH_AT
    );
    assert.equal(second.delivered, 1);
    assert.equal(second.accepted, 1);

    const acceptedView = await service.get(TENANT, created.view.notificationId);
    assert.equal(acceptedView.status, "PROVIDER_ACCEPTED");
    assert.equal(acceptedView.attemptCount, 2);
    assert.equal(acceptedView.deliveries.length, 2);
    assert.deepEqual(
      acceptedView.deliveries.map((delivery) => delivery.status),
      ["FAILED", "ACCEPTED"]
    );
    assert.equal(provider.calls.length, 2);
  });

  it("makes a non-retryable failure terminal and leaves no retry available", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-permanent", request())
    );
    assert.equal(created.ok, true);

    const provider = new SequenceProvider([
      {
        accepted: false,
        provider: "fake-provider",
        retryable: false,
        errorCode: "permanent_rejection",
        errorMessage: "recipient rejected"
      }
    ]);

    const summary = await dispatchNotificationBatch(pool, provider, dispatcherOptions(), DISPATCH_AT);
    assert.equal(summary.failed, 1);

    const view = await service.get(TENANT, created.view.notificationId);
    assert.equal(view.status, "FAILED");
    assert.equal(view.failedAt, DISPATCH_AT);
    assert.equal(view.lastError, "recipient rejected");
    assert.equal(view.deliveries[0].status, "FAILED");

    const events = await outboxRows(pool);
    assert.equal(events[0].status, "FAILED");

    const again = await dispatchNotificationBatch(pool, provider, dispatcherOptions(), RECEIPT_AT);
    assert.equal(again.claimed, 0);
    assert.equal(provider.calls.length, 1);
  });

  it("bounds retries and marks the notification FAILED on the last attempt", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-bounded", request())
    );
    assert.equal(created.ok, true);

    const provider = new SequenceProvider([
      {
        accepted: false,
        provider: "fake-provider",
        retryable: true,
        errorCode: "provider_unavailable",
        errorMessage: "still down"
      },
      {
        accepted: false,
        provider: "fake-provider",
        retryable: true,
        errorCode: "provider_unavailable",
        errorMessage: "still down"
      }
    ]);

    const first = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions({ publisher: { maxAttempts: 2 } }),
      DISPATCH_AT
    );
    assert.equal(first.retried, 1);

    const second = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions({ publisher: { maxAttempts: 2 } }),
      SECOND_DISPATCH_AT
    );
    assert.equal(second.failed, 1);

    const view = await service.get(TENANT, created.view.notificationId);
    assert.equal(view.status, "FAILED");
    assert.equal(view.attemptCount, 2);
    assert.equal(view.deliveries.length, 2);
    assert.equal(provider.calls.length, 2);
  });

  it("expires before a provider attempt when the deadline has passed", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request({ expiresAt: EXPIRES_AT }),
      idemFor("key-expired", request(), AT)
    );
    assert.equal(created.ok, true);

    const provider = new SandboxEmailProvider();
    const summary = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions(),
      EXPIRY_DISPATCH_AT
    );
    assert.equal(summary.expired, 1);
    assert.equal(summary.accepted, 0);

    const view = await service.get(TENANT, created.view.notificationId);
    assert.equal(view.status, "EXPIRED");
    assert.equal(view.expiredAt, EXPIRY_DISPATCH_AT);
    assert.equal(view.deliveries.length, 0);
    assert.equal((await outboxRows(pool))[0].status, "PUBLISHED");
  });

  it("does not send twice when the same event is replayed", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-duplicate", request())
    );
    assert.equal(created.ok, true);

    const provider = new SequenceProvider([
      accepted(DISPATCH_AT, "fake-ref-1"),
      accepted(DISPATCH_AT, "fake-ref-2")
    ]);
    const first = await dispatchNotificationBatch(pool, provider, dispatcherOptions(), DISPATCH_AT);
    assert.equal(first.delivered, 1);

    // Simulate a publisher that recorded delivery and then lost its claim: the
    // event is eligible again, but the notification is already accepted.
    await pool.query(
      `UPDATE outbox_event
          SET status = 'PENDING', published_at = NULL, claimed_by = NULL,
              claimed_at = NULL, available_at = $1
        WHERE aggregate_id = $2`,
      [new Date(DISPATCH_AT), created.view.notificationId]
    );

    const second = await dispatchNotificationBatch(
      pool,
      provider,
      dispatcherOptions(),
      SECOND_DISPATCH_AT
    );
    assert.equal(second.delivered, 1);
    assert.equal(provider.calls.length, 1);

    const view = await service.get(TENANT, created.view.notificationId);
    assert.equal(view.status, "PROVIDER_ACCEPTED");
    assert.equal(view.deliveries.length, 1);
  });

  // ── PostgreSQL history guards ─────────────────────────────────────────────

  it("rejects UPDATE, DELETE and TRUNCATE on delivery and receipt history", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      idemFor("key-history", request())
    );
    assert.equal(created.ok, true);

    const provider = new SandboxEmailProvider();
    await dispatchNotificationBatch(pool, provider, dispatcherOptions(), DISPATCH_AT);
    const view = await service.get(TENANT, created.view.notificationId);
    const providerReference = view.deliveries[0].providerReference;

    await service.recordReceipt(TENANT, created.view.notificationId, {
      providerReference,
      status: "DELIVERED",
      receivedAt: RECEIPT_AT
    });

    await assert.rejects(
      pool.query(`UPDATE notification_delivery SET status = 'FAILED'`),
      /append-only/
    );
    await assert.rejects(pool.query(`DELETE FROM notification_delivery`), /append-only/);
    await assert.rejects(pool.query(`TRUNCATE notification_delivery`), /append-only/);

    await assert.rejects(
      pool.query(`UPDATE notification_receipt SET status = 'FAILED'`),
      /append-only/
    );
    await assert.rejects(pool.query(`DELETE FROM notification_receipt`), /append-only/);
    await assert.rejects(pool.query(`TRUNCATE notification_receipt`), /append-only/);
  });

  it("rejects changing a template version's content but allows a status release", async () => {
    await assert.rejects(
      pool.query(`UPDATE notification_template_version SET body = 'tampered' WHERE id = $1`, [
        APPROVED_VERSION_1
      ]),
      /immutable/
    );
    await assert.rejects(
      pool.query(`DELETE FROM notification_template_version WHERE id = $1`, [APPROVED_VERSION_1]),
      /append-only/
    );

    // A draft may be released; the content is what is frozen.
    const draftId = "b1000000-0000-4000-8000-000000000007";
    await pool.query(
      `INSERT INTO notification_template_version
         (id, template_id, version, subject, body, variables, status, created_at)
       VALUES ($1, $2, 3,
               'Draft {{request_reference}} {{customer_reference}}',
               'Draft body {{request_reference}} {{customer_reference}}.',
               '["request_reference","customer_reference"]'::jsonb,
               'DRAFT', $3)`,
      [draftId, APPROVED_TEMPLATE, new Date(AT)]
    );
    await pool.query(
      `UPDATE notification_template_version
          SET status = 'PUBLISHED', published_at = $2
        WHERE id = $1`,
      [draftId, new Date(AT)]
    );

    const { rows } = await pool.query(
      `SELECT status, published_at FROM notification_template_version WHERE id = $1`,
      [draftId]
    );
    assert.equal(rows[0].status, "PUBLISHED");
    assert.equal(rows[0].published_at.toISOString(), AT);
  });

  // ── Outbox event-type filter (B27's small B14b extension) ─────────────────

  it("claims only notification events when the dispatcher supplies an event-type filter", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await enqueueEvent(client, {
        tenantId: TENANT,
        aggregateType: "NOTIFICATION",
        aggregateId: "77777777-7777-7777-7777-777777777777",
        eventType: "notification.request.created",
        eventVersion: "1.0",
        producer: "test",
        occurredAt: AT,
        correlationId: "corr-filter-1",
        payload: { notification_id: "77777777-7777-7777-7777-777777777777" }
      });
      await enqueueEvent(client, {
        tenantId: TENANT,
        aggregateType: "AUDIT",
        aggregateId: "88888888-8888-8888-8888-888888888888",
        eventType: "audit.event.recorded",
        eventVersion: "1.0",
        producer: "test",
        occurredAt: AT,
        correlationId: "corr-filter-2",
        payload: { audit_event_id: "88888888-8888-8888-8888-888888888888" }
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const batch = await claimOutboxEvents(
      pool,
      publisher({ eventTypes: ["notification.request.created"] }),
      DISPATCH_AT,
      10
    );
    assert.equal(batch.events.length, 1);
    assert.equal(batch.events[0].eventType, "notification.request.created");

    const { rows } = await pool.query(
      `SELECT event_type, status FROM outbox_event ORDER BY event_type`
    );
    assert.deepEqual(rows, [
      { event_type: "audit.event.recorded", status: "PENDING" },
      { event_type: "notification.request.created", status: "CLAIMED" }
    ]);
  });
});
