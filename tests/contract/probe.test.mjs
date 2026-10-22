import test from "node:test";
import assert from "node:assert/strict";

import {
  createProbe,
  probeConfig,
  probePaths,
  runFineractProbe
} from "../../packages/adapter-fineract/src/probe.ts";
import {
  loadAdapterProbe,
  parseProbeArgs,
  runProbe,
  validateProbeResults
} from "../../scripts/cba-probe.mjs";

const env = {
  FINERACT_BASE_URL: "http://127.0.0.1:8080/fineract-provider/api/v1/",
  FINERACT_TENANT: "default",
  FINERACT_CLIENT_ID: "42",
  FINERACT_AUTH_HEADER: "Basic test"
};
const metadata = [{ name: "client", status: 200, ok: true, durationMs: 1 }];

test("adapter probe accepts a synthetic local target and safe read paths", () => {
  assert.equal(probeConfig(env).clientId, "42");
  assert.deepEqual(probePaths("42").map(([name]) => name), [
    "client",
    "client-accounts",
    "savings-products"
  ]);
  assert.throws(() => probePaths("42/transactions"));
});

test("adapter probe rejects an insecure remote target and header injection", () => {
  assert.throws(
    () => probeConfig({ ...env, FINERACT_BASE_URL: "http://bank.example/api/v1/" }),
    /HTTPS/
  );
  assert.throws(() => probeConfig({ ...env, FINERACT_TENANT: "x\nInjected: yes" }), /invalid/);
});

test("adapter probe uses GET and reports only status metadata", async () => {
  const calls = [];
  const results = await runFineractProbe(probeConfig(env), async (url, init) => {
    calls.push({ url: url.href, init });
    return { status: 200, ok: true, body: { cancel: async () => {} } };
  });
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.init.method === "GET" && call.url.startsWith(env.FINERACT_BASE_URL)));
  assert.ok(!JSON.stringify(results).includes("Basic test"));
});

test("the adapter exposes its own probe identity", () => {
  const probe = createProbe(env, async () => {
    throw new Error("not called");
  });
  assert.equal(probe.adapterId, "fineract");
});

test("neutral parser requires exactly one valid adapter id", () => {
  assert.deepEqual(parseProbeArgs(["--adapter=fineract"]), { adapterId: "fineract" });
  assert.throws(() => parseProbeArgs([]), /Usage/);
  assert.throws(() => parseProbeArgs(["--adapter=fineract", "--adapter=other"]), /Usage/);
  assert.throws(() => parseProbeArgs(["--adapter=Not Valid"]), /Invalid adapter id/);
});

test("neutral loader resolves the adapter probe and passes the environment", async () => {
  let specifierSeen;
  let environmentSeen;
  const probe = await loadAdapterProbe("fineract", {
    env: { SENTINEL: "value" },
    importModule: async (specifier) => {
      specifierSeen = specifier;
      return {
        createProbe: (received) => {
          environmentSeen = received;
          return { adapterId: "fineract", run: async () => metadata };
        }
      };
    }
  });

  assert.equal(specifierSeen, "@tovaryn/adapter-fineract/probe");
  assert.equal(environmentSeen.SENTINEL, "value");
  assert.deepEqual(await probe.run(), metadata);
});

test("neutral loader rejects a mismatched id or a missing factory", async () => {
  await assert.rejects(
    loadAdapterProbe("fineract", {
      importModule: async () => ({
        createProbe: () => ({ adapterId: "other", run: async () => [] })
      })
    }),
    /does not match/
  );
  await assert.rejects(
    loadAdapterProbe("fineract", { importModule: async () => ({}) }),
    /createProbe/
  );
  await assert.rejects(loadAdapterProbe("Bad Id"), /Invalid adapter id/);
});

test("neutral results cannot carry bodies or malformed metadata", () => {
  assert.doesNotThrow(() => validateProbeResults(metadata));
  assert.throws(
    () => validateProbeResults([{ ...metadata[0], body: { secret: "x" } }]),
    /forbidden field/
  );
  assert.throws(() => validateProbeResults([{ ...metadata[0], status: 99 }]), /invalid status/);
  assert.throws(() => validateProbeResults([{ ...metadata[0], ok: "yes" }]), /boolean/);
  assert.throws(() => validateProbeResults([{ ...metadata[0], durationMs: -1 }]), /durationMs/);
  assert.throws(() => validateProbeResults([{ ...metadata[0], errorType: "" }]), /errorType/);
  assert.throws(() => validateProbeResults("not an array"), /array/);
});

test("neutral runner returns validated adapter results", async () => {
  const results = await runProbe("fineract", {
    importModule: async () => ({
      createProbe: () => ({ adapterId: "fineract", run: async () => metadata })
    })
  });
  assert.deepEqual(results, metadata);
});
