import test from "node:test";
import assert from "node:assert/strict";

import {
  loadCbaAdapter,
  validateCbaAdapterDescriptor
} from "../../packages/contracts/src/index.ts";
import {
  FINERACT_DESCRIPTOR,
  createAdapter,
  resolveFineractConfig,
  validateFineractConnection
} from "../../packages/adapter-fineract/src/index.ts";

test("FINERACT_DESCRIPTOR satisfies the neutral descriptor validation", () => {
  assert.equal(FINERACT_DESCRIPTOR.adapterId, "fineract");
  assert.equal(FINERACT_DESCRIPTOR.displayName, "Apache Fineract");
  assert.doesNotThrow(() => validateCbaAdapterDescriptor(FINERACT_DESCRIPTOR));
});

test("validateFineractConnection checks URL, tenant and timeout bounds", () => {
  assert.doesNotThrow(() =>
    validateFineractConnection({
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      timeoutMs: 5000
    })
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "ftp://example.com",
        tenantId: "default",
        timeoutMs: 5000
      }),
    /Invalid Fineract base URL/
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "http://127.0.0.1:8080",
        tenantId: "tenant\ninjection",
        timeoutMs: 5000
      }),
    /Invalid Fineract tenant/
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "http://127.0.0.1:8080",
        tenantId: "default",
        timeoutMs: 10
      }),
    /Invalid timeout/
  );
});

test("resolveFineractConfig identifies unconfigured vs configured states", () => {
  const unconfigured = resolveFineractConfig({}, {});
  assert.equal(unconfigured.configured, false);

  const configured = resolveFineractConfig(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "tenant-a",
      timeoutMs: 3000
    },
    {}
  );
  assert.equal(configured.configured, true);
  assert.equal(configured.connection?.tenantId, "tenant-a");

  const invalid = resolveFineractConfig({ baseUrl: "not-a-url", tenantId: "default" }, {});
  assert.equal(invalid.configured, true);
  assert.ok(invalid.error);
});

test("createAdapter health() returns unconfigured when settings are absent", async () => {
  const adapter = createAdapter({}, {});
  const health = await adapter.health();
  assert.equal(health.status, "unconfigured");
  assert.ok(health.checkedAt);
});

test("createAdapter health() returns down when configuration is invalid", async () => {
  const adapter = createAdapter({ baseUrl: "bad-url", tenantId: "default" }, {});
  const health = await adapter.health();
  assert.equal(health.status, "down");
});

test("createAdapter health() performs health check against configured base URL", async () => {
  const calls = [];
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      authHeader: "Basic test",
      fetchImpl: async (url, init) => {
        calls.push({ url: url.href, init });
        return {
          ok: true,
          status: 200,
          body: { cancel: async () => {} }
        };
      }
    },
    {}
  );

  const health = await adapter.health();
  assert.equal(health.status, "up");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes("actuator/health"));
  assert.equal(calls[0].init.headers["Fineract-Platform-TenantId"], "default");
  assert.equal(calls[0].init.headers.Authorization, "Basic test");
});

test("createAdapter health() returns down on 5xx or network failure", async () => {
  const downAdapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        body: { cancel: async () => {} }
      })
    },
    {}
  );
  assert.equal((await downAdapter.health()).status, "down");

  const networkErrorAdapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      }
    },
    {}
  );
  assert.equal((await networkErrorAdapter.health()).status, "down");
});

test("loadCbaAdapter dynamically loads the built Fineract adapter", async () => {
  const adapter = await loadCbaAdapter("fineract");
  assert.equal(adapter.descriptor.adapterId, "fineract");
  assert.equal(adapter.descriptor.displayName, "Apache Fineract");
  const health = await adapter.health();
  assert.ok(["unconfigured", "up", "down"].includes(health.status));
});
