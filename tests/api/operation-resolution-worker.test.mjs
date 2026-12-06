// Operation resolution worker loop and configuration (ticket B17).
//
// These tests are about orchestration, not dispatch. The batch's database
// behaviour is covered in tests/api/operation-resolution-alert.test.mjs; here a
// fake batch stands in for it. No database, no network.

import test from "node:test";
import assert from "node:assert/strict";

import {
  OperationResolutionWorkerConfigError,
  parseOperationResolutionWorkerConfig
} from "../../apps/api/src/worker/operation-resolution-worker-config.js";
import { startOperationResolutionWorkerLoop } from "../../apps/api/src/worker/operation-resolution-worker-loop.js";

const DATABASE_URL = "postgres://tovaryn@127.0.0.1:5432/tovaryn_test";

function summary(overrides = {}) {
  return { scanned: 0, alerted: 0, skippedAlreadyAlerted: 0, ...overrides };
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

// ── Configuration ────────────────────────────────────────────────────────

test("worker configuration applies documented defaults", () => {
  const config = parseOperationResolutionWorkerConfig(
    { DATABASE_URL },
    { hostname: "worker-host", pid: 4242 }
  );

  assert.equal(config.databaseUrl, DATABASE_URL);
  assert.equal(config.workerId, "operation-resolution-worker-host-4242");
  assert.equal(config.pollIntervalMs, 10_000);
  assert.equal(config.batchLimit, 50);
  assert.equal(config.once, false);
});

test("worker configuration rejects a missing DATABASE_URL", () => {
  assert.throws(
    () => parseOperationResolutionWorkerConfig({}, { hostname: "h", pid: 1 }),
    (error) => error instanceof OperationResolutionWorkerConfigError && error.message === "DATABASE_URL is required."
  );
});

test("worker configuration rejects a non-postgres DATABASE_URL", () => {
  assert.throws(
    () =>
      parseOperationResolutionWorkerConfig({ DATABASE_URL: "http://example.com/db" }, { hostname: "h", pid: 1 }),
    (error) => error instanceof OperationResolutionWorkerConfigError
  );
});

test("worker configuration applies environment overrides", () => {
  const config = parseOperationResolutionWorkerConfig(
    {
      DATABASE_URL,
      OPERATION_RESOLUTION_WORKER_ID: "custom-worker",
      OPERATION_RESOLUTION_WORKER_POLL_MS: "60000",
      OPERATION_RESOLUTION_WORKER_BATCH: "5",
      OPERATION_RESOLUTION_WORKER_ONCE: "true"
    },
    { hostname: "h", pid: 1 }
  );

  assert.equal(config.workerId, "custom-worker");
  assert.equal(config.pollIntervalMs, 60_000);
  assert.equal(config.batchLimit, 5);
  assert.equal(config.once, true);
});

// ── Loop ─────────────────────────────────────────────────────────────────

test("loop runs one batch on start and schedules the next tick", async () => {
  const runs = [];
  const timer = fakeTimer();
  const logger = fakeLogger();

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      runs.push("batch");
      return summary({ scanned: 2, alerted: 1 });
    },
    timer
  });

  assert.equal(timer.count(), 0);
  handle.start();
  await until(() => timer.count() === 1, "first scheduled tick");
  assert.equal(timer.delays()[0], 0);

  // The first tick runs immediately (delay 0).
  timer.runNext();
  await until(() => runs.length === 1, "first batch");
  assert.equal(runs.length, 1);

  // After the batch, the next poll is scheduled at the poll interval.
  await until(() => timer.count() === 1, "next scheduled tick");
  assert.equal(timer.delays()[0], 5_000);

  await handle.stop();
  assert.equal(handle.stopped, true);
});

test("loop does not run two batches concurrently", async () => {
  const runs = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const timer = fakeTimer();
  const logger = fakeLogger();

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      runs.push("batch");
      await held;
      return summary({ scanned: 1, alerted: 1 });
    },
    timer
  });

  handle.start();
  await until(() => timer.count() === 1, "first scheduled tick");
  timer.runNext(); // starts batch 1, held open
  await until(() => runs.length === 1, "first batch");

  // While the first batch is in flight, a concurrent tick shares the same batch.
  const first = handle.tick();
  const concurrent = handle.tick();
  assert.equal(concurrent, first, "concurrent tick returns the in-flight batch");
  assert.equal(runs.length, 1, "only one batch ran");

  release();
  await first;

  // After completion, the next poll is scheduled at the poll interval.
  await until(() => timer.count() === 1, "next scheduled tick after release");
  assert.equal(timer.delays()[0], 5_000);

  await handle.stop();
});

test("loop tick while in flight returns the in-flight promise", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();
  let release;
  const held = new Promise((resolve) => { release = resolve; });

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      await held;
      return summary({ scanned: 1, alerted: 0 });
    },
    timer
  });

  const first = handle.tick(); // starts the batch, held open
  const concurrent = handle.tick(); // shares the same in-flight batch
  assert.equal(concurrent, first);

  release();
  await first;
  await handle.stop();
});

test("loop stop waits for the in-flight batch", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let finished = false;

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      await held;
      finished = true;
      return summary({ scanned: 1, alerted: 1 });
    },
    timer
  });

  handle.start();
  await until(() => timer.count() === 1, "first scheduled tick");
  timer.runNext();

  const stopping = handle.stop();
  assert.equal(finished, false, "stop should wait for the batch");
  release();
  await stopping;
  assert.equal(finished, true);
  assert.equal(handle.stopped, true);
});

test("loop records a failed tick and keeps scheduling", async () => {
  const timer = fakeTimer();
  const logger = fakeLogger();

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      throw new Error("transient database error");
    },
    timer
  });

  handle.start();
  await until(() => timer.count() === 1, "first scheduled tick");
  timer.runNext();

  // The tick failed but the next tick is still scheduled.
  await until(() => handle.lastTickFailed === true, "tick marked failed");
  await until(() => timer.count() === 1, "next tick scheduled after failure");

  assert.equal(logger.entries.error.length, 1);
  assert.equal(logger.entries.error[0].event, "operation_resolution_worker_tick_failed");

  await handle.stop();
});

test("stopped loop does not run or schedule", async () => {
  const runs = [];
  const timer = fakeTimer();
  const logger = fakeLogger();

  const handle = startOperationResolutionWorkerLoop({
    workerId: "worker-1",
    pollIntervalMs: 5_000,
    logger,
    runBatch: async () => {
      runs.push("batch");
      return summary();
    },
    timer
  });

  await handle.stop();
  handle.start(); // a stopped handle does not restart
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(runs.length, 0);
  assert.equal(timer.count(), 0);
});
