#!/usr/bin/env node
// Capacity gate for documents on the reference server (W4.5).
// Limits: docs/11-Build-Packs/document-management/r1/security-and-operations.md
// Steps:  ops/runbooks/document-storage.md
//
//   node scripts/ci/document-capacity.mjs upload <out.json>
//       20 made-up 10 MB files, one after another, through the API, timing each
//       until its scan is finished; then four at once through the staff website,
//       which holds them in memory. They stay stored: nothing here can delete.
//   node scripts/ci/document-capacity.mjs verdict <samples.csv> <out.json>
//       Compares samples labelled "before" and "documents" with the limits.
//
// Signs in as synthetic.maker. Reads secrets from infra/compose/.env; prints none.

import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const LIMITS = { minAvailableMb: 2500, maxSwapGrowthMb: 200, maxScanP95Seconds: 60, minHours: 24 };
const MB10 = 10 * 1024 * 1024;

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
export const p95 = (values) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

/** Pure, so the rules can be tested without a server. */
export function judge(csv, uploads, containers) {
  const [head, ...lines] = csv.trim().split("\n");
  const names = head.split(",");
  const rows = lines.map((line) => Object.fromEntries(line.split(",").map((value, i) => [names[i], value])));
  const before = rows.filter((row) => row.phase === "before");
  const during = rows.filter((row) => row.phase === "documents");
  if (before.length === 0 || during.length === 0) throw new Error('Samples are needed for both "before" and "documents".');
  const numbers = (list, name) => list.map((row) => Number(row[name]));
  const hours = (Date.parse(during.at(-1).ts) - Date.parse(during[0].ts)) / 3_600_000;
  const lowest = Math.min(...numbers(during, "mem_avail_mb"));
  const swapGrowth = Math.max(...numbers(during, "swap_used_mb")) - average(numbers(before, "swap_used_mb"));
  const scan = uploads.scanSeconds.length > 0 ? p95(uploads.scanSeconds) : NaN;
  const stopped = containers.filter((c) => c.oomKilled || c.restarts > 0).map((c) => c.name);
  const checks = [
    { check: "watched for a day", value: `${hours.toFixed(1)} h`, pass: hours >= LIMITS.minHours },
    { check: "memory left at the lowest point", value: `${lowest} MB`, pass: lowest >= LIMITS.minAvailableMb },
    { check: "growth in swap", value: `${Math.round(swapGrowth)} MB`, pass: swapGrowth <= LIMITS.maxSwapGrowthMb },
    { check: "containers stopped or restarted", value: stopped.join(" ") || "none", pass: stopped.length === 0 },
    { check: "uploads that failed", value: String(uploads.failed), pass: uploads.failed === 0 },
    { check: "time to scan 10 MB, 95th percentile", value: `${scan} s`, pass: scan <= LIMITS.maxScanP95Seconds }
  ];
  return {
    checks,
    pass: checks.every((entry) => entry.pass),
    // For a person to judge: other workloads vary by themselves.
    otherWorkloadsCpu: { before: average(numbers(before, "other_cpu_pct")).toFixed(1), during: average(numbers(during, "other_cpu_pct")).toFixed(1) }
  };
}

async function upload(out) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // loopback ingress, self-signed
  const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const envText = readFileSync(process.env.TOVARYN_ENV_FILE ?? join(root, "infra/compose/.env"), "utf8");
  const val = (name) => envText.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() ?? "";
  const loopback = `https://127.0.0.1:${val("TOVARYN_HTTPS_PORT") || "443"}`;
  const origin = val("TOVARYN_PUBLIC_ORIGIN");
  const tenant = `/v1/tenants/${val("TOVARYN_TENANT_ID")}`;

  let bearer = { value: "", until: 0 };
  async function token() {
    if (Date.now() < bearer.until) return bearer.value;
    const res = await fetch(`${loopback}/auth/realms/tovaryn/protocol/openid-connect/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "password", client_id: "tovaryn-e2e", client_secret: val("TOVARYN_E2E_CLIENT_SECRET"),
        username: "synthetic.maker", password: val("TOVARYN_SYNTHETIC_USER_PASSWORD")
      })
    });
    const body = await res.json();
    if (!body.access_token) throw new Error("could not sign in");
    bearer = { value: body.access_token, until: Date.now() + 60_000 };
    return bearer.value;
  }
  const throughApi = async () => ({ base: `${loopback}/api`, headers: { authorization: `Bearer ${await token()}` } });

  /** The same steps as a browser; every address is this host. */
  async function throughWeb() {
    const cookies = new Map();
    const visit = async (url, init = {}) => {
      const res = await fetch(url, { ...init, redirect: "manual", headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } });
      for (const line of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        cookies.set(name, value);
      }
      const next = res.headers.get("location");
      if (next === null) return res;
      await res.arrayBuffer();
      const onward = new URL(next, url);
      if (onward.origin !== origin) throw new Error("sign-in left this server");
      return visit(onward);
    };
    const page = await (await visit(new URL(`${origin}/web/auth/login?returnTo=/cases`))).text();
    const action = /id="kc-form-login"[^>]*action="([^"]*)"/.exec(page)?.[1]?.replaceAll("&amp;", "&");
    if (!action) throw new Error("the sign-in form was not reached");
    await visit(new URL(action), {
      method: "POST",
      body: new URLSearchParams({ username: "synthetic.maker", password: val("TOVARYN_SYNTHETIC_USER_PASSWORD"), credentialId: "" })
    });
    const headers = { origin, cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") };
    return { base: `${origin}/web/api`, headers };
  }

  const send = async (way, method, path, body, type = "application/json") => {
    const res = await fetch(`${way.base}${tenant}${path}`, {
      method,
      headers: { ...way.headers, ...(body ? { "content-type": type } : {}), "idempotency-key": `capacity-${randomUUID()}` },
      body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(180_000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} answered ${res.status} ${data.error?.code ?? ""}`);
    return data;
  };
  const made = await send(await throughApi(), "POST", "/cases", { case_type: "ACCOUNT_QUERY", summary: "Synthetic document capacity test" });
  const caseId = made.id;

  async function add(way, name) {
    const doc = await send(way, "POST", "/documents", {
      document_type: "synthetic_letter", title: `Made-up file ${name}`,
      link: { linked_type: "CASE", linked_id: caseId }, version: { original_name: `${name}.pdf` }
    });
    const path = `/documents/${doc.id}`;
    const bytes = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(MB10 - 9)]);
    await send(way, "PUT", `${path}/versions/${doc.versions[0].id}/content`, bytes, "application/pdf");
    return path;
  }
  async function scanned(path) {
    const started = performance.now();
    for (;;) {
      const state = (await send(await throughApi(), "GET", path)).versions[0].content_state;
      if (state === "AVAILABLE") return Number(((performance.now() - started) / 1000).toFixed(1));
      if (state !== "SCANNING" || performance.now() - started > 600_000) throw new Error(`the file is ${state}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  const result = { scanSeconds: [], failed: 0 };
  const attempt = async (name, work) => {
    try {
      await work();
    } catch (error) {
      result.failed += 1;
      console.log(`  ${name}: FAILED, ${error.message}`);
    }
  };
  for (let i = 1; i <= 20; i += 1) {
    await attempt(`file ${i}`, async () => {
      const seconds = await scanned(await add(await throughApi(), `api-${i}`));
      result.scanSeconds.push(seconds);
      console.log(`  file ${i}: ready after ${seconds} s`);
    });
  }
  await attempt("website", async () => {
    const way = await throughWeb();
    await Promise.all([1, 2, 3, 4].map((i) => attempt(`website file ${i}`, async () => scanned(await add(way, `web-${i}`)))));
    console.log("  four at once through the website: finished");
  });
  writeFileSync(out, JSON.stringify(result));
  return result.failed === 0;
}

function verdict(csvFile, uploadsFile) {
  const names = execFileSync("docker", ["ps", "-a", "--filter", "name=^tovaryn-", "--format", "{{.Names}}"], { encoding: "utf8" }).trim().split("\n");
  const containers = JSON.parse(execFileSync("docker", ["inspect", ...names], { encoding: "utf8" }))
    .map((c) => ({ name: c.Name.slice(1), oomKilled: c.State.OOMKilled, restarts: c.RestartCount }));
  const result = judge(readFileSync(csvFile, "utf8"), JSON.parse(readFileSync(uploadsFile, "utf8")), containers);
  for (const { check, value, pass } of result.checks) console.log(`  ${pass ? "PASS" : "FAIL"}: ${check}: ${value}`);
  const { before, during } = result.otherWorkloadsCpu;
  console.log(`  LOOK: other workloads used ${before}% of one CPU before and ${during}% during. A person decides if they were slowed.`);
  console.log(result.pass ? "Measured limits: met." : "Measured limits: NOT met. Follow 'If the gate fails' in the runbook.");
  return result.pass;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, first, second] = process.argv.slice(2);
  if (command === "upload" && first) process.exitCode = (await upload(first)) ? 0 : 1;
  else if (command === "verdict" && first && second) process.exitCode = verdict(first, second) ? 0 : 1;
  else {
    console.error("usage: document-capacity.mjs upload <out.json> | verdict <samples.csv> <out.json>");
    process.exitCode = 2;
  }
}
