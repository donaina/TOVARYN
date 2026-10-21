// Notification worker loop and configuration (ticket B27b.1).
//
// These tests are about orchestration, not dispatch. The dispatcher's database
// behaviour is covered in tests/db/notification-store.test.mjs and
// tests/db/notification-worker.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import {
  NotificationWorkerConfigError,
  parseNotificationWorkerConfig
} from "../../apps/api/src/worker/notification-worker-config.ts";
import { startNotificationWorkerLoop } from "../../apps/api/src/worker/notification-worker-loop.ts";

const DATABASE_URL = "postgres://tovaryn@127.0.0.1:5432/tovaryn_test";
const AT = "2026-10-21T12:00:00.000Z";

function summary(overrides = {}) {
  return {
    claimed: 1,
    delivered: 1,
    retried: 0,
    failed: 0,
    recovered: 0,
    superseded: 0,
    expired: 0,
    accepted: 1,
    ...overrides
  };
}

function fakeTimer() {
  let nextId = 1;
  const pending = new Map();

  return {
    set(callback, delayMs) {
      const id = nextId++;
      pending.set(id, { callback, delayMs });
      return id;
    },
    clear(handle) {
      pending.delete(handle);
    },
    delays() {
      return [...pending.values()].map((entry) => entry.delayMs);
    },
    count() {
      return pending.size;
    },
    runNext() {
      const first = pending.entries().next();
      assert.equal(first.done, false, "expected a scheduled timer");
      const [id, entry] = first.value;
      pending.delete(id);
      entry.callback();
      return entry.delayMs;
    }
  };
}

function fakeLogger() {
  const entries = { info: [], warn: [], error: [] };
  return {
    entries,
    info: (event, fields) => entries.info.push({ event, fields }),
    warn: (event, fields) => entries.warn.push({ event, fields }),
    error: (event, fields) => entries.error.push({ event, fields })
  };
}

async function until(predicate, description) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`timed out waiting for ${description}`);
}

// ── Configuration ────────────────────────────────────────────────────────────

test("worker configuration applies documented defaults", () => {
  const config = parseNotificationWorkerConfig(
    { DATABASE_URL },
    { hostname: "worker-host", pid: 4242 }
  );

  assert.equal(config.databaseUrl, DATABASE_URL);
  assert.equal(config.workerId, "notification-worker-host-4242");
  assert.equal(config.pollIntervalMs, 5_000);
  assert.equal(config.batchLimit, 50);
  assert.equal(config.leaseMs, 30_000);
  assert.equal(config.maxAttempts, 5);
  assert.equal(config.staleSendingMs, 300_000);
  assert.equal(config.retryBaseMs, 1_000);
  assert.equal(config.retryFactor, 2);
  assert.equal(config.retryMaxMs, 60_000);
  assert.equal(config.dbPoolMax, 4);
  assert.equal(config.once, false);

  const blankId = parseNotificationWorkerConfig(
    { DATABASE_URL, NOTIFICATION_WORKER_ID: "" },
    { hostname: "worker-host", pid: 4242 }
  );
  assert.equal(blankId.workerId, "notification-worker-host-4242");
});

test("worker configuration reads explicit bounds and one-shot mode", () => {
  const config = parseNotificationWorkerConfig({
    DATABASE_URL,
    NOTIFICATION_WORKER_ID: "worker-1",
    NOTIFICATION_WORKER_POLL_MS: "250",
    NOTIFICATION_WORKER_BATCH: "10",
    NOTIFICATION_WORKER_LEASE_MS: "5000",
    NOTIFICATION_WORKER_MAX_ATTEMPTS: "2",
    NOTIFICATION_WORKER_STALE_SENDING_MS: "9000",
    NOTIFICATION_WORKER_RETRY_BASE_MS: "200",
    NOTIFICATION_WORKER_RETRY_FACTOR: "3",
    NOTIFICATION_WORKER_RETRY_MAX_MS: "4000",
    NOTIFICATION_WORKER_DB_POOL_MAX: "2",
    NOTIFICATION_WORKER_ONCE: "1"
  });

  assert.equal(config.workerId, "worker-1");
  assert.equal(config.pollIntervalMs, 250);
  assert.equal(config.batchLimit, 10);
  assert.equal(config.leaseMs, 5_000);
  assert.equal(config.maxAttempts, 2);
  assert.equal(config.staleSendingMs, 9_000);
  assert.equal(config.retryBaseMs, 200);
  assert.equal(config.retryFactor, 3);
  assert.equal(config.retryMaxMs, 4_000);
  assert.equal(config.dbPoolMax, 2);
  assert.equal(config.once, true);
});

test("worker configuration refuses a missing or non-postgres database URL", () => {
  assert.throws(
    () => parseNotificationWorkerConfig({}),
    (error) =>
      error instanceof NotificationWorkerConfigError &&
      /DATABASE_URL is required/.test(error.message)
  );
  assert.throws(
    () => parseNotificationWorkerConfig({ DATABASE_URL: "http://127.0.0.1/db" }),
    (error) =>
      error instanceof NotificationWorkerConfigError &&
      /postgres:\/\/ or postgresql:\/\//.test(error.message)
  );
  assert.throws(
    () => parseNotificationWorkerConfig({ DATABASE_URL: "not a url" }),
    (error) =>
      error instanceof NotificationWorkerConfigError &&
      /valid postgres/.test(error.message)
  );
});

test("worker configuration refuses unsafe or contradictory bounds", () => {
  assert.throws(
    () =>
      parseNotificationWorkerConfig({
        DATABASE_URL,
        NOTIFICATION_WORKER_BATCH: "0"
      }),
    /NOTIFICATION_WORKER_BATCH must be an integer between 1 and 200/
  );
  assert.throws(
    () =>
      parseNotificationWorkerConfig({
        DATABASE_URL,
        NOTIFICATION_WORKER_STALE_SENDING_MS: "1000",
        NOTIFICATION_WORKER_LEASE_MS: "30000"
      }),
    /STALE_SENDING_MS must be at least/
  );
  assert.throws(
    () =>
      parseNotificationWorkerConfig({
        DATABASE_URL,
        NOTIFICATION_WORKER_RETRY_BASE_MS: "5000",
        NOTIFICATION_WORKER_RETRY_MAX_MS: "1000"
      }),
    /RETRY_MAX_MS must be at least/
  );
  assert.throws(
    () =>
      parseNotificationWorkerConfig({
        DATABASE_URL,
        NOTIFICATION_WORKER_ONCE: "yes"
      }),
    /must be true or false/
  );
  assert.throws(
    () =>
      parseNotificationWorkerConfig({
        DATABASE_URL,
        NOTIFICATION_WORKER_ID: "worker with spaces"
      }),
    /NOTIFICATION_WORKER_ID/
  );
});

// ── Loop ─────────────────────────────────────────────────────────────────────

test("start schedules an immediate tick and then the poll interval", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();
  const calls = [];
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    now: () => new Date(AT),
    timer,
    logger,
    runBatch: async (at) => {
      calls.push(at);
      return summary();
    }
  });

  handle.start();
  handle.start(); // idempotent: one timer, not two
  assert.deepEqual(timer.delays(), [0]);

  timer.runNext();
  await until(() => timer.delays().includes(25), "the next poll timer");
  assert.deepEqual(calls, [AT]);

  await handle.stop();
  assert.equal(timer.count(), 0);
  assert.equal(handle.stopped, true);
  assert.equal(logger.entries.info.length, 1);
  assert.equal(logger.entries.info[0].event, "notification_worker_batch");
  assert.equal(logger.entries.info[0].fields.worker_id, "worker-1");
  assert.equal(logger.entries.info[0].fields.claimed, 1);
});

test("a manual tick replaces a pending poll instead of duplicating it", async () => {
  const timer = fakeTimer();
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer,
    logger: fakeLogger(),
    runBatch: async () => summary()
  });

  handle.start();
  assert.deepEqual(timer.delays(), [0]);

  await handle.tick();
  assert.equal(timer.count(), 1);
  assert.deepEqual(timer.delays(), [25]);

  await handle.stop();
  assert.equal(timer.count(), 0);
});

test("concurrent tick callers share one in-flight batch", async () => {
  let resolveBatch;
  const batch = new Promise((resolve) => {
    resolveBatch = resolve;
  });
  const calls = [];
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer: fakeTimer(),
    logger: fakeLogger(),
    runBatch: async () => {
      calls.push("run");
      return batch;
    }
  });

  const first = handle.tick();
  const second = handle.tick();
  assert.equal(calls.length, 1);
  assert.equal(first, second);

  resolveBatch(summary());
  await first;
  assert.equal(calls.length, 1);
  await handle.stop();
});

test("idle polls are not logged as batches", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer,
    logger,
    runBatch: async () => summary({ claimed: 0, delivered: 0, accepted: 0 })
  });

  handle.start();
  timer.runNext();
  await until(() => timer.delays().includes(25), "the next poll timer");
  await handle.stop();

  assert.equal(handle.lastTickFailed, false);
  assert.equal(logger.entries.info.length, 0);
  assert.equal(logger.entries.error.length, 0);
});

test("a failed batch is logged without its message and polling continues", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer,
    logger,
    runBatch: async () => {
      const error = new Error("database password was hunter2 and recipient a@example.test");
      error.name = "DatabaseError";
      error.code = "ECONNREFUSED";
      throw error;
    }
  });

  handle.start();
  timer.runNext();
  await until(() => timer.delays().includes(25), "the retry poll timer");

  assert.equal(logger.entries.error.length, 1);
  const failure = logger.entries.error[0];
  assert.equal(failure.event, "notification_worker_tick_failed");
  assert.equal(failure.fields.error_name, "DatabaseError");
  assert.equal(failure.fields.error_code, "ECONNREFUSED");
  assert.equal(JSON.stringify(failure.fields).includes("hunter2"), false);
  assert.equal(JSON.stringify(failure.fields).includes("a@example.test"), false);
  assert.equal(handle.lastTickFailed, true);

  await handle.stop();
  assert.equal(timer.count(), 0);
});

test("stop waits for an in-flight batch and prevents a reschedule", async () => {
  let resolveBatch;
  const batch = new Promise((resolve) => {
    resolveBatch = resolve;
  });
  const timer = fakeTimer();
  const calls = [];
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer,
    logger: fakeLogger(),
    runBatch: async () => {
      calls.push("run");
      return batch;
    }
  });

  handle.start();
  timer.runNext();
  await until(() => calls.length === 1, "the batch to start");

  let stopped = false;
  const stopping = handle.stop().then(() => {
    stopped = true;
  });
  await Promise.resolve();
  assert.equal(stopped, false);

  resolveBatch(summary());
  await stopping;

  assert.equal(stopped, true);
  assert.equal(timer.count(), 0);
  assert.equal(calls.length, 1);

  handle.start();
  assert.equal(timer.count(), 0);
});

test("stop before start prevents any batch", async () => {
  const timer = fakeTimer();
  const calls = [];
  const handle = startNotificationWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 25,
    timer,
    logger: fakeLogger(),
    runBatch: async () => {
      calls.push("run");
      return summary();
    }
  });

  await handle.stop();
  handle.start();

  assert.equal(timer.count(), 0);
  assert.deepEqual(calls, []);
  assert.equal(await handle.tick(), null);
});
