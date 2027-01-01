#!/usr/bin/env node
// Bounded load probe for the capacity gate (issue #146).
//
// Drives the deployed stack through Caddy with real Keycloak tokens for the
// synthetic users, in steps of increasing concurrency. Each step runs for
// STEP_SECONDS with N closed-loop workers over a fixed mix:
//   reads:  customer search (CBA read), customer accounts (CBA read),
//           request queue, case list, dashboard counts (TOVARYN database);
//   writes: case create (TOVARYN only; ~5% of calls). No CBA write.
//
// The host is shared, so the probe stops before the next step when the last
// one exceeded any limit: host load1 > MAX_LOAD, error rate > 5%, or
// p95 > MAX_P95_MS. Reads secrets from infra/compose/.env; prints none.
//
//   node scripts/ci/load-probe.mjs [--steps=1,2,4,8] [--seconds=30]
//
// Prints one JSON line per step, then a summary table.

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const envText = readFileSync(process.env.TOVARYN_ENV_FILE ?? join(ROOT, "infra/compose/.env"), "utf8");
const val = (name) => envText.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() ?? "";
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;

const BASE = `https://127.0.0.1:${val("TOVARYN_HTTPS_PORT") || "443"}`;
const TENANT = val("TOVARYN_TENANT_ID");
const STEPS = arg("steps", "1,2,4,8").split(",").map(Number);
const STEP_SECONDS = Number(arg("seconds", "30"));
const MAX_LOAD = Number(arg("max-load", "8"));
const MAX_P95_MS = Number(arg("max-p95-ms", "5000"));
const MAX_ERROR_RATE = 0.05;
const RUN = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // loopback ingress, self-signed

async function token(username) {
  const res = await fetch(`${BASE}/auth/realms/tovaryn/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "tovaryn-e2e",
      client_secret: val("TOVARYN_E2E_CLIENT_SECRET"),
      username,
      password: val("TOVARYN_SYNTHETIC_USER_PASSWORD")
    })
  });
  const body = await res.json();
  if (!body.access_token) throw new Error(`no token for ${username}`);
  return body.access_token;
}

const load1 = () => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0]);

// [name, weight, user, method, path, body?]
const MIX = [
  ["customer_search", 25, "maker", "GET", "/api/v1/customers?q=Synthetic"],
  ["customer_accounts", 15, "maker", "GET", "/api/v1/customers/1/accounts"],
  ["request_queue", 20, "checker", "GET", `/api/v1/tenants/${TENANT}/operational-requests?limit=50`],
  ["case_list", 20, "checker", "GET", `/api/v1/tenants/${TENANT}/cases?limit=50`],
  ["dashboard_counts", 15, "checker", "GET", `/api/v1/tenants/${TENANT}/dashboard/counts`],
  ["case_create", 5, "maker", "POST", `/api/v1/tenants/${TENANT}/cases`, () => ({ case_type: "ACCOUNT_QUERY", summary: `Synthetic load probe ${RUN}` })]
];
const TOTAL_WEIGHT = MIX.reduce((n, m) => n + m[1], 0);
function pick() {
  let r = Math.random() * TOTAL_WEIGHT;
  for (const m of MIX) if ((r -= m[1]) < 0) return m;
  return MIX[0];
}

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

async function runStep(concurrency, tokens) {
  const until = Date.now() + STEP_SECONDS * 1000;
  const samples = [];
  let maxLoad = load1();
  const loadTimer = setInterval(() => (maxLoad = Math.max(maxLoad, load1())), 1000);
  async function worker() {
    while (Date.now() < until) {
      const [name, , user, method, path, body] = pick();
      const headers = { Authorization: `Bearer ${tokens[user]}`, Accept: "application/json" };
      if (body) Object.assign(headers, { "Content-Type": "application/json", "Idempotency-Key": `load-${RUN}-${randomUUID()}` });
      const started = performance.now();
      let ok = false;
      try {
        const res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body()) : undefined, signal: AbortSignal.timeout(30_000) });
        await res.arrayBuffer();
        ok = res.status < 400;
      } catch {
        ok = false;
      }
      samples.push({ name, ok, ms: performance.now() - started });
    }
  }
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  clearInterval(loadTimer);
  const seconds = (performance.now() - t0) / 1000;
  const all = samples.map((s) => s.ms).sort((a, b) => a - b);
  const byName = {};
  for (const [name] of MIX) {
    const xs = samples.filter((s) => s.name === name).map((s) => s.ms).sort((a, b) => a - b);
    byName[name] = { n: xs.length, p50: Math.round(pct(xs, 50)), p95: Math.round(pct(xs, 95)) };
  }
  const errors = samples.filter((s) => !s.ok).length;
  return {
    concurrency,
    seconds: Math.round(seconds),
    requests: samples.length,
    rps: Number((samples.length / seconds).toFixed(1)),
    p50_ms: Math.round(pct(all, 50)),
    p95_ms: Math.round(pct(all, 95)),
    p99_ms: Math.round(pct(all, 99)),
    error_rate: Number((errors / Math.max(1, samples.length)).toFixed(4)),
    max_load1: maxLoad,
    by_endpoint: byName
  };
}

const tokens = { maker: await token("synthetic.maker"), checker: await token("synthetic.checker") };
const results = [];
let stopped = null;
for (const c of STEPS) {
  const before = load1();
  if (before > MAX_LOAD) {
    stopped = `host load ${before} above ${MAX_LOAD} before step ${c}`;
    break;
  }
  // Refresh tokens each step (300 s lifetime).
  tokens.maker = await token("synthetic.maker");
  tokens.checker = await token("synthetic.checker");
  const r = await runStep(c, tokens);
  results.push(r);
  console.log(JSON.stringify(r));
  if (r.error_rate > MAX_ERROR_RATE) { stopped = `error rate ${r.error_rate} at concurrency ${c}`; break; }
  if (r.p95_ms > MAX_P95_MS) { stopped = `p95 ${r.p95_ms} ms at concurrency ${c}`; break; }
  if (r.max_load1 > MAX_LOAD) { stopped = `host load ${r.max_load1} at concurrency ${c}`; break; }
  await new Promise((r2) => setTimeout(r2, 10_000)); // let the host settle between steps
}

console.log("\nconcurrency  req/s   p50 ms  p95 ms  p99 ms  errors  max load1");
for (const r of results) {
  console.log(
    `${String(r.concurrency).padStart(11)}  ${String(r.rps).padStart(5)}  ${String(r.p50_ms).padStart(7)}  ${String(r.p95_ms).padStart(6)}  ${String(r.p99_ms).padStart(6)}  ${(r.error_rate * 100).toFixed(1).padStart(5)}%  ${String(r.max_load1).padStart(9)}`
  );
}
console.log(stopped ? `STOPPED: ${stopped}` : "Completed all steps within limits.");
