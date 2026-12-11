#!/usr/bin/env node
// J1–J6 against a deployed stack (issue #140).
//
// Real Keycloak tokens for the synthetic users, the real API through Caddy,
// the real (synthetic) core-banking system behind it. Needs the synthetic CBA
// seed (scripts/seed-synthetic-fineract.mjs) and identities
// (scripts/seed-synthetic-identities.sh). Reads secrets from
// infra/compose/.env; prints none.
//
//   node scripts/ci/journeys-smoke.mjs            # no CBA writes
//   node scripts/ci/journeys-smoke.mjs --writes   # also executes J2/J3/J4
//
// Without --writes, J2/J3/J4 requests are created, checked for maker-checker
// rules and then rejected, so no operation is queued for the CBA. With
// --writes, the checker approves them and the script waits for the execution
// worker (`cba-writes` profile) to reach SUCCEEDED, then reads the result
// back from the CBA through the API. Use --writes only on the synthetic VPS.
//
// Exit 0 only if every check passes.

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = process.env.TOVARYN_ENV_FILE ?? join(ROOT, "infra/compose/.env");
const envText = readFileSync(ENV_FILE, "utf8");
const val = (name) => envText.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() ?? "";

const WRITES = process.argv.includes("--writes");
const BASE = process.env.TOVARYN_BASE_URL ?? `https://127.0.0.1:${val("TOVARYN_HTTPS_PORT") || "443"}`;
const REALM = val("KEYCLOAK_REALM") || "tovaryn";
const TENANT = val("TOVARYN_TENANT_ID");
const RUN = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
// Seeded by scripts/seed-synthetic-fineract.mjs.
const SEED = { productId: 1, productShortName: "TVSY", search: "Synthetic", onboardingOffice: 1, savingsClient: 2, phoneClient: 3 };

if (new URL(BASE).hostname !== "127.0.0.1" && new URL(BASE).hostname !== "localhost") {
  throw new Error("journeys-smoke runs against this host's loopback ingress only.");
}
// The reference ingress uses a self-signed certificate on loopback.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

let fails = 0;
let passes = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passes += 1;
    console.log(`  PASS: ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    fails += 1;
    console.log(`  FAIL: ${name}${detail ? ` (${detail})` : ""}`);
  }
  return ok;
}

async function token(username) {
  const res = await fetch(`${BASE}/auth/realms/${REALM}/protocol/openid-connect/token`, {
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
  if (!body.access_token) throw new Error(`no token for ${username} (${res.status})`);
  return body.access_token;
}

const subjectOf = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()).sub;

async function api(tok, method, path, body, key) {
  const headers = { Accept: "application/json" };
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = key ?? `journeys-${RUN}-${randomUUID()}`;
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, body: json };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The request detail carries no version (OpenAPI OperationalRequest); the
// queue does, which is also how the web checker page reads it.
async function requestVersion(tok, id) {
  const queue = await api(tok, "GET", `/api/v1/tenants/${TENANT}/operational-requests?status=PENDING_APPROVAL&limit=100`);
  return (queue.body?.items ?? []).find((r) => r.id === id)?.version;
}

async function waitForOperation(tok, operationId, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < until) {
    last = (await api(tok, "GET", `/api/v1/operations/${operationId}`)).body;
    if (last && !["PENDING", "RUNNING"].includes(last.status)) return last;
    await sleep(3_000);
  }
  return last;
}

/**
 * Shared maker-checker path for J2/J3/J4: the maker creates, an idempotent
 * replay returns the same request, the maker cannot decide their own request,
 * then the checker approves (with --writes) or rejects.
 */
async function makerChecker(label, { maker, checker, createPath, decidePath, body }) {
  const key = `journeys-${RUN}-${label}`;
  const created = await api(maker, "POST", createPath, body, key);
  if (!check(`${label}: maker creates the request`, created.status === 201, String(created.status))) return null;
  const id = created.body.request_id;
  const replay = await api(maker, "POST", createPath, body, key);
  check(`${label}: idempotent replay returns the same request`, replay.body?.request_id === id, String(replay.status));

  const version = await requestVersion(checker, id);
  const self = await api(maker, "POST", `${decidePath(id)}/approve`, { expected_version: version, decision_note: "self-approval attempt" });
  check(`${label}: maker cannot approve their own request`, self.status === 403 || self.status === 409, String(self.status));

  if (!WRITES) {
    const rejected = await api(checker, "POST", `${decidePath(id)}/reject`, {
      expected_version: version,
      decision_note: "Synthetic journey run without CBA writes"
    });
    check(`${label}: checker rejects`, rejected.status === 200, String(rejected.status));
    const after = (await api(checker, "GET", `/api/v1/operational-requests/${id}`)).body;
    check(`${label}: rejected request queues no CBA operation`, after?.status === "REJECTED" && !after?.operation_id, after?.status);
    return { id };
  }

  const stale = await api(checker, "POST", `${decidePath(id)}/approve`, { expected_version: version + 5, decision_note: "stale" });
  check(`${label}: stale version refused`, stale.status === 409, String(stale.status));
  const approved = await api(checker, "POST", `${decidePath(id)}/approve`, {
    expected_version: version,
    decision_note: "Synthetic journey run with CBA writes"
  });
  // 202: approval is accepted and the CBA write runs asynchronously (OpenAPI).
  if (!check(`${label}: checker approves`, approved.status === 202 && approved.body?.operation_id, String(approved.status))) return { id };
  const again = await api(checker, "POST", `${decidePath(id)}/approve`, { expected_version: version, decision_note: "second approval" });
  check(`${label}: second approval refused`, again.status === 409, String(again.status));
  const operation = await waitForOperation(checker, approved.body.operation_id);
  check(`${label}: CBA operation SUCCEEDED`, operation?.status === "SUCCEEDED", operation?.status ?? "no operation");
  return { id, operation };
}

async function main() {
  console.log(`J1–J6 against ${BASE} (${WRITES ? "with" : "without"} CBA writes)`);
  const maker = await token("synthetic.maker");
  const checker = await token("synthetic.checker");
  const compliance = await token("synthetic.compliance");
  const makerSubject = subjectOf(maker);

  // J1 customer and account discovery (CBA reads through the adapter).
  console.log("J1 customer and account discovery");
  const search = await api(maker, "GET", `/api/v1/customers?q=${SEED.search}`);
  const items = search.body?.items ?? [];
  check("J1: search finds the synthetic customers", search.status === 200 && items.length >= 3, `${items.length}`);
  // A search must narrow: a CBA that ignores the filter returns every client.
  const narrow = (await api(maker, "GET", "/api/v1/customers?q=Bayo")).body?.items ?? [];
  check("J1: search returns only matching customers", narrow.length === 1 && narrow[0].display_name === "Bayo Synthetic", `${narrow.length}`);
  const none = (await api(maker, "GET", `/api/v1/customers?q=NoSuchName${RUN}`)).body?.items ?? [];
  check("J1: search with no match is empty", none.length === 0, `${none.length}`);
  check("J1: every result names its source and freshness", items.every((c) => c.source?.system && c.source?.as_of));
  check("J1: identifiers are masked", items.every((c) => (c.identifiers ?? []).every((i) => /^\*+/.test(i.masked_value))));
  const profile = await api(maker, "GET", `/api/v1/customers/${SEED.savingsClient}`);
  check("J1: customer profile", profile.status === 200 && profile.body?.status === "Active", profile.body?.status);
  const accounts = await api(maker, "GET", `/api/v1/customers/1/accounts`);
  check("J1: linked accounts with status", accounts.status === 200 && (accounts.body?.items ?? []).some((a) => a.status), `${accounts.body?.items?.length}`);
  check("J1: unknown customer is 404", (await api(maker, "GET", "/api/v1/customers/999999")).status === 404);
  check("J1: anonymous search refused", (await api(null, "GET", `/api/v1/customers?q=${SEED.search}`)).status === 401);
  check("J1: role without customer.read refused", (await api(compliance, "GET", `/api/v1/customers?q=${SEED.search}`)).status === 403);

  // J2 onboarding.
  console.log("J2 new customer onboarding");
  const lastname = `Journey${RUN}`;
  const today = new Date().toISOString().slice(0, 10);
  const j2 = await makerChecker("J2", {
    maker,
    checker,
    createPath: "/api/v1/onboarding/clients",
    decidePath: (id) => `/api/v1/onboarding/clients/${id}`,
    body: {
      firstname: "Dayo",
      lastname,
      active: true,
      officeId: SEED.onboardingOffice,
      legalFormId: 1,
      dateFormat: "yyyy-MM-dd",
      activationDate: today,
      locale: "en",
      evidence_reference: `SYNTH-KYC-${RUN}`,
      reason_code: "NEW_CUSTOMER"
    }
  });
  if (WRITES && j2?.operation?.status === "SUCCEEDED") {
    const found = (await api(maker, "GET", `/api/v1/customers?q=${lastname}`)).body?.items ?? [];
    check("J2: exactly one new client in the CBA", found.length === 1, `${found.length}`);
  }

  // J3 savings application.
  console.log("J3 savings account application");
  const before = (await api(maker, "GET", `/api/v1/customers/${SEED.savingsClient}/accounts`)).body?.items?.length ?? 0;
  // The maker chooses an offered product and checks eligibility first (#141).
  const catalogue = await api(maker, "GET", `/api/v1/savings-products?officeId=${SEED.onboardingOffice}`);
  const offered = catalogue.body?.items ?? [];
  const chosen = offered.find((p) => p.shortName === SEED.productShortName);
  check("J3: product catalogue lists the seeded product", catalogue.status === 200 && Boolean(chosen), `${catalogue.status}, ${offered.length} products`);
  check("J3: product carries source and freshness", Boolean(chosen?.source?.system && chosen?.source?.as_of));
  const productId = chosen?.id ?? SEED.productId;
  const eligibility = await api(maker, "GET", `/api/v1/savings-products/${productId}/eligibility?clientId=${SEED.savingsClient}`);
  check("J3: seeded client is eligible", eligibility.body?.eligible === true, eligibility.body?.reason);
  const j3 = await makerChecker("J3", {
    maker,
    checker,
    createPath: "/api/v1/savings-applications",
    decidePath: (id) => `/api/v1/savings-applications/${id}`,
    body: {
      clientId: SEED.savingsClient,
      productId,
      dateFormat: "yyyy-MM-dd",
      locale: "en",
      submittedOnDate: today,
      evidence_reference: `SYNTH-APP-${RUN}`,
      reason_code: "NEW_ACCOUNT"
    }
  });
  if (WRITES && j3?.operation?.status === "SUCCEEDED") {
    const after = (await api(maker, "GET", `/api/v1/customers/${SEED.savingsClient}/accounts`)).body?.items ?? [];
    check("J3: exactly one new application in the CBA", after.length === before + 1, `${before} -> ${after.length}`);
    const newest = after.at(-1);
    check("J3: application not activated automatically", /pending|submitted/i.test(newest?.status ?? ""), newest?.status);
  }

  // J4 phone change.
  console.log("J4 existing customer service (phone change)");
  const phone = `+234800${RUN.slice(-7)}`;
  const j4 = await makerChecker("J4", {
    maker,
    checker,
    createPath: `/api/v1/customers/${SEED.phoneClient}/phone-change-requests`,
    decidePath: (id) => `/api/v1/phone-change-requests/${id}`,
    body: { new_phone: phone, reason_code: "CUSTOMER_REQUEST", evidence_reference: `SYNTH-PH-${RUN}` }
  });
  if (WRITES && j4?.operation) {
    check("J4: operation carries a CBA reference", Boolean(j4.operation.external_reference), j4.operation.external_reference ? "set" : "missing");
  }

  // J5 case operations (TOVARYN-owned; no CBA write).
  console.log("J5 exception and case operations");
  const cases = `/api/v1/tenants/${TENANT}/cases`;
  const kase = await api(maker, "POST", cases, {
    case_type: "CUSTOMER_COMPLAINT",
    summary: `Synthetic journey case ${RUN}`,
    customer_reference: String(SEED.phoneClient),
    ...(j4?.id ? { request_id: j4.id } : {})
  });
  if (check("J5: maker opens a case", kase.status === 201, String(kase.status))) {
    const caseId = kase.body.id;
    const ver = async () => (await api(checker, "GET", `${cases}/${caseId}`)).body?.version;
    check("J5: maker cannot assign", (await api(maker, "POST", `${cases}/${caseId}/assign`, { assignee_subject: makerSubject, expected_version: await ver() })).status === 403);
    const assigned = await api(checker, "POST", `${cases}/${caseId}/assign`, { assignee_subject: makerSubject, expected_version: await ver() });
    check("J5: manager assigns an owner", assigned.status === 200, String(assigned.status));
    const progress = await api(maker, "POST", `${cases}/${caseId}/status`, { status: "IN_PROGRESS", expected_version: await ver(), note: "Working on it" });
    check("J5: owner moves it in progress", progress.status === 200, String(progress.status));
    check("J5: note added", (await api(maker, "POST", `${cases}/${caseId}/comments`, { body: "Synthetic note." })).status === 201);
    const evidence = await api(maker, "POST", `${cases}/${caseId}/evidence`, { document_reference: `SYNTH-DOC-${RUN}`, title: "Synthetic evidence" });
    check("J5: evidence reference added", evidence.status === 201, String(evidence.status));
    const resolved = await api(maker, "POST", `${cases}/${caseId}/status`, { status: "RESOLVED", expected_version: await ver(), note: "Resolved with evidence" });
    check("J5: resolved", resolved.status === 200, String(resolved.status));
    check("J5: maker cannot close", (await api(maker, "POST", `${cases}/${caseId}/close`, { expected_version: await ver() })).status === 403);
    const closed = await api(checker, "POST", `${cases}/${caseId}/close`, { expected_version: await ver() });
    check("J5: manager closes", closed.status === 200, String(closed.status));
    const history = (await api(checker, "GET", `${cases}/${caseId}`)).body;
    check("J5: owner and state visible", history?.status === "CLOSED" && history?.assignee_subject === makerSubject, history?.status);
    if (j4?.id) {
      const request = (await api(checker, "GET", `/api/v1/operational-requests/${j4.id}`)).body;
      check("J5: closing the case does not change the request outcome", request?.outcome_status !== "SUCCEEDED" || WRITES, request?.outcome_status);
    }
  }

  // J6 daily oversight.
  console.log("J6 daily oversight");
  const counts = await api(checker, "GET", `/api/v1/tenants/${TENANT}/dashboard/counts`);
  check("J6: dashboard counts", counts.status === 200, String(counts.status));
  const metrics = await api(checker, "GET", `/api/v1/tenants/${TENANT}/metrics`);
  check("J6: metrics view", metrics.status === 200, String(metrics.status));
  const queue = await api(checker, "GET", `/api/v1/tenants/${TENANT}/operational-requests?limit=100`);
  const queued = (queue.body?.items ?? []).map((r) => r.id);
  check("J6: request queue lists this run's requests", [j2, j3, j4].every((j) => !j || queued.includes(j.id)), `${queued.length} listed`);
  const audit = await api(compliance, "GET", `/api/v1/tenants/${TENANT}/audit-events?limit=100`);
  const events = audit.body?.data ?? [];
  check("J6: compliance reads the audit trail", audit.status === 200 && events.length > 0, `${events.length} events`);
  check("J6: audit names the actors", events.every((e) => e.actor?.id), "actor on every event");
  check("J6: maker cannot read the audit trail", (await api(maker, "GET", `/api/v1/tenants/${TENANT}/audit-events`)).status === 403);
  check("J6: other tenant refused", (await api(checker, "GET", "/api/v1/tenants/22222222-2222-2222-2222-222222222222/dashboard/counts")).status === 403);

  console.log(`${passes} passed, ${fails} failed`);
  if (fails > 0) {
    console.error(`ERROR: ${fails} journey check(s) failed.`);
    process.exit(1);
  }
  console.log("OK: J1–J6 passed.");
}

await main();
