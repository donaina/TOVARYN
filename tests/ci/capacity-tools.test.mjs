// Guards on the capacity tools (issue #146): the load probe never writes to
// the CBA, stops on its limits, and the sampler only reads.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PROBE = readFileSync(new URL("../../scripts/ci/load-probe.mjs", import.meta.url), "utf8");
const SAMPLER = readFileSync(new URL("../../scripts/ci/capacity-sample.sh", import.meta.url), "utf8");
const RUN = readFileSync(new URL("../../scripts/ci/capacity-run.sh", import.meta.url), "utf8");

test("the load probe makes no CBA write", () => {
  for (const route of ["onboarding/clients", "savings-applications", "phone-change-requests", "/approve", "/reject"]) {
    assert.ok(!PROBE.includes(route), `no ${route}`);
  }
  const posts = [...PROBE.matchAll(/"POST", `([^`]+)`/g)].map((m) => m[1]);
  assert.deepEqual(posts, ["/api/v1/tenants/${TENANT}/cases"], "the only write is a TOVARYN case");
});

test("the load probe stops on host load, errors and latency, and only on loopback", () => {
  for (const limit of ["MAX_LOAD", "MAX_ERROR_RATE", "MAX_P95_MS"]) assert.ok(PROBE.includes(`> ${limit}`), limit);
  assert.ok(PROBE.includes("const BASE = `https://127.0.0.1:"));
});

test("the sampler only reads, and parses under mawk", () => {
  assert.ok(!/docker (rm|stop|restart|kill|exec)|compose /.test(SAMPLER));
  assert.ok(SAMPLER.includes("(t > 0) ?"), "a bare `t > 0` inside printf is a redirect in mawk");
  // Restarts happen only in the run driver, one TOVARYN service at a time.
  assert.ok(RUN.includes("for svc in keycloak fineract tovaryn-api; do"));
  for (const f of ["capacity-sample.sh", "capacity-run.sh"]) {
    execFileSync("bash", ["-n", new URL(`../../scripts/ci/${f}`, import.meta.url).pathname]);
  }
});
