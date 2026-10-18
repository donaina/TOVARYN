import test from "node:test";
import assert from "node:assert/strict";
import { probeConfig, probePaths, runProbe } from "../../scripts/fineract-probe.mjs";
const env = { FINERACT_BASE_URL: "http://127.0.0.1:8080/fineract-provider/api/v1/", FINERACT_TENANT: "default", FINERACT_CLIENT_ID: "42", FINERACT_AUTH_HEADER: "Basic test" };
test("probe accepts synthetic local target and safe read paths", () => {
  assert.equal(probeConfig(env).clientId, "42");
  assert.deepEqual(probePaths("42").map(([name]) => name), ["client", "client-accounts", "savings-products"]);
  assert.throws(() => probePaths("42/transactions"));
});
test("probe rejects insecure remote target and header injection", () => {
  assert.throws(() => probeConfig({ ...env, FINERACT_BASE_URL: "http://bank.example/api/v1/" }), /HTTPS/);
  assert.throws(() => probeConfig({ ...env, FINERACT_TENANT: "x\nInjected: yes" }), /invalid/);
});
test("probe uses GET and reports only status metadata", async () => {
  const calls = [];
  const results = await runProbe(probeConfig(env), async (url, init) => {
    calls.push({ url: url.href, init });
    return { status: 200, ok: true, body: { cancel: async () => {} } };
  });
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.init.method === "GET" && call.url.startsWith(env.FINERACT_BASE_URL)));
  assert.ok(!JSON.stringify(results).includes("Basic test"));
});
