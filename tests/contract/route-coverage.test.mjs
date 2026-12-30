// Every operation the OpenAPI contract declares must be served (issue #141).
//
// The savings product routes were declared but never mounted, so the API
// answered 404 for a documented route. This builds the app the way production
// does (bootstrap.ts) with stub dependencies and calls every declared
// operation without a token: a mounted route refuses with 401, an unmounted
// one falls through to BANKOS_ROUTE_NOT_FOUND.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../../apps/api/src/app.ts";
import { buildAppOptions } from "../../apps/api/src/bootstrap.ts";

const spec = JSON.parse(readFileSync(new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url), "utf8"));
const METHODS = ["get", "post", "put", "patch", "delete"];

test("every declared operation is mounted in the production app", async () => {
  const fail = async () => { throw new Error("not used: the request carries no token"); };
  const app = createApp({
    logger: { info() {}, warn() {}, error() {} },
    ...buildAppOptions({
      verifier: { verify: fail },
      pool: { query: fail, connect: fail },
      documents: { store: {}, keys: { current: "k", keys: new Map() } },
      cbaAdapter: { descriptor: { adapterId: "stub", displayName: "Stub", capabilities: [] }, health: async () => ({ status: "up" }) }
    })
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const unmounted = [];
  let checked = 0;
  try {
    for (const [path, ops] of Object.entries(spec.paths)) {
      for (const method of Object.keys(ops).filter((m) => METHODS.includes(m))) {
        checked += 1;
        const res = await fetch(base + path.replace(/\{[^}]+\}/g, "1"), {
          method: method.toUpperCase(),
          headers: { "Content-Type": "application/json" },
          body: method === "get" ? undefined : "{}"
        });
        const body = await res.json().catch(() => ({}));
        if (body?.error?.code === "BANKOS_ROUTE_NOT_FOUND") unmounted.push(`${method.toUpperCase()} ${path}`);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.ok(checked > 30, `checked ${checked} operations`);
  assert.deepEqual(unmounted, [], "declared in OpenAPI but not mounted");
});
