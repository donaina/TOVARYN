// Guards on the capacity tools (issue #146): the load probe never writes to
// the CBA, stops on its limits, and the sampler only reads.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { judge, p95 } from "../../scripts/ci/document-capacity.mjs";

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

test("the document capacity gate passes only when every measured limit holds", () => {
  const csv = (during) => ["ts,phase,mem_avail_mb,swap_used_mb,other_cpu_pct", "2026-01-01T00:00:00Z,before,5000,3000,90", ...during].join("\n");
  const good = ["2026-01-01T01:00:00Z,documents,4000,3100,85", "2026-01-02T01:00:00Z,documents,2500,3200,95"];
  const uploads = { scanSeconds: Array.from({ length: 20 }, (_v, i) => i + 1), failed: 0 };
  const fine = [{ name: "tovaryn-api", oomKilled: false, restarts: 0 }];
  assert.equal(p95(uploads.scanSeconds), 19);
  assert.equal(judge(csv(good), uploads, fine).pass, true);

  const failed = (...args) => judge(...args).checks.filter((entry) => !entry.pass).map((entry) => entry.check);
  assert.deepEqual(failed(csv([good[0], "2026-01-02T01:00:00Z,documents,2499,3201,95"]), uploads, fine), ["memory left at the lowest point", "growth in swap"]);
  assert.deepEqual(failed(csv([good[0]]), uploads, fine), ["watched for a day"]);
  assert.deepEqual(failed(csv(good), uploads, [{ name: "tovaryn-document-scanner", oomKilled: false, restarts: 1 }]), ["containers stopped or restarted"]);
  assert.deepEqual(failed(csv(good), { scanSeconds: [], failed: 20 }, fine), ["uploads that failed", "time to scan 10 MB, 95th percentile"]);
  assert.throws(() => judge(csv([]), uploads, fine), /before/);
});
