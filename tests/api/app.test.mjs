import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

async function withServer(run, options = {}) {
  const app = createApp({ logger: silentLogger, ...options });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("GET /health/live is up and sets request ids", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health/live`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "up", component: "tovaryn-api" });
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.match(res.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
    assert.ok(res.headers.get("x-correlation-id"));
  });
});

test("GET /health/ready reports not-ready by default", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health/ready`);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).status, "not-ready");
  });
});

test("GET /health/ready honours an injected readiness source", async () => {
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/health/ready`);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).status, "ready");
    },
    { readiness: () => ({ ready: true }) }
  );
});

test("GET /health/ready evaluates an injected CBA adapter", async () => {
  const healthyAdapter = {
    descriptor: { adapterId: "test-core", displayName: "Test Core", capabilities: [] },
    health: async () => ({ status: "up" })
  };
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/health/ready`);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).status, "ready");
    },
    { readiness: () => ({ ready: true }), cbaAdapter: healthyAdapter }
  );

  const downAdapter = {
    descriptor: { adapterId: "test-core", displayName: "Test Core", capabilities: [] },
    health: async () => ({ status: "down" })
  };
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/health/ready`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.status, "not-ready");
      assert.equal(body.reason, "core banking dependency is down");
    },
    { readiness: () => ({ ready: true }), cbaAdapter: downAdapter }
  );

  const unconfiguredAdapter = {
    descriptor: { adapterId: "test-core", displayName: "Test Core", capabilities: [] },
    health: async () => ({ status: "unconfigured" })
  };
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/health/ready`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.status, "not-ready");
      assert.equal(body.reason, "core banking dependency is unconfigured");
    },
    { readiness: () => ({ ready: true }), cbaAdapter: unconfiguredAdapter }
  );
});

test("injected CBA adapter is exposed on app.locals", () => {
  const mockAdapter = {
    descriptor: { adapterId: "test-core", displayName: "Test Core", capabilities: [] },
    health: async () => ({ status: "up" })
  };
  const app = createApp({ cbaAdapter: mockAdapter, logger: silentLogger });
  assert.equal(app.locals.cbaAdapter, mockAdapter);
});

test("unknown routes use the standard error envelope", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_ROUTE_NOT_FOUND");
    assert.equal(body.error.category, "not_found");
    assert.equal(body.error.correlation_id, res.headers.get("x-correlation-id"));
    assert.deepEqual(body.error.details, []);
  });
});

test("a valid inbound correlation id is echoed; an unsafe one is replaced", async () => {
  await withServer(async (base) => {
    const echoed = await fetch(`${base}/health/live`, { headers: { "x-correlation-id": "corr_abc-123" } });
    assert.equal(echoed.headers.get("x-correlation-id"), "corr_abc-123");

    const replaced = await fetch(`${base}/health/live`, { headers: { "x-correlation-id": "corr id with spaces" } });
    const id = replaced.headers.get("x-correlation-id");
    assert.notEqual(id, "corr id with spaces");
    assert.match(id, /^[A-Za-z0-9_.:-]{1,80}$/);
  });
});

test("malformed JSON is a validation error, not a 500", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health/live`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json"
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_VALIDATION_ERROR");
    assert.equal(body.error.category, "validation");
  });
});
