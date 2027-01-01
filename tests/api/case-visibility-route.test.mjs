// The HTTP side of who can see a case: receipts, moving branch, lists and errors (W5.1).
import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { SESSION, verifierFor } from "../web/support/page-harness.mjs";

const ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-12-31T10:00:00.000Z";
const quiet = { info() {}, warn() {}, error() {} };

async function serve({ permissions = ["case.view", "case.create", "case.assign"], ...service }, run) {
  const verifier = verifierFor(permissions);
  const store = {
    codes: async () => ({ CHANNEL: [{ code: "PHONE", label: "Phone" }] }),
    caseTypes: async () => [{ code: "FRAUD", label: "Fraud", kind: "STANDARD", restricted: true }],
    branches: async (who) => [{ code: "north", label: `North for ${who.subject}`, mine: true }]
  };
  const server = createApp({ logger: quiet, cases: { verifier, service }, caseLists: { verifier, store } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/tenants/`;
  const call = async (path, body, tenant = SESSION.tenantId) => {
    const res = await fetch(`${base}${tenant}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json", "idempotency-key": "key-12345678" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: res.status, body: await res.json() };
  };
  try { await run(call); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const newCase = { case_type: "FRAUD", summary: "x" };
const receipt = { caseId: ID, caseType: "FRAUD", openedAt: AT };

test("a restricted case answers its opener with a receipt and nothing else", async () => {
  let replayed;
  await serve({ create: async () => ({ ok: true, view: null, receipt, replayed }) }, async (call) => {
    const wire = { id: ID, case_type: "FRAUD", opened_at: AT };
    assert.deepEqual(await call("/cases", newCase), { status: 201, body: wire });
    replayed = true;
    assert.deepEqual(await call("/cases", newCase), { status: 200, body: wire });
  });
});

test("moving a case checks the body, and needs case.assign", async () => {
  const asked = [];
  const command = async (_who, _tenant, _id, cmd) => { asked.push(cmd); return { ok: true, view: null, receipt: { caseId: ID } }; };
  const good = { branch_code: "south", reason: " Moved house ", expected_version: 2 };
  await serve({ command }, async (call) => {
    assert.deepEqual(await call(`/cases/${ID}/branch`, good), { status: 200, body: { id: ID } });
    const { at, ...rest } = asked[0];
    assert.ok(at);
    assert.deepEqual(rest, { type: "move_branch", actor: SESSION.subject, branchCode: "south", reason: "Moved house", expectedVersion: 2 });
    for (const bad of [{ branch_code: undefined }, { reason: undefined }, { reason: "  " }, { reason: "x".repeat(1001) }, { expected_version: -1 }, { team: "x" }]) {
      assert.equal((await call(`/cases/${ID}/branch`, { ...good, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal(asked.length, 1);
  });
  await serve({ command, permissions: ["case.view", "case.update"] }, async (call) => {
    assert.equal((await call(`/cases/${ID}/branch`, good)).status, 403);
  });
});

test("each refusal has its own answer, and a hidden case looks missing", async () => {
  let error;
  await serve({ create: async () => ({ ok: false, error: { code: error, message: "m" } }), get: async () => null }, async (call) => {
    for (const [code, status, wire] of [
      ["case_type_unknown", 400, "BANKOS_CASE_TYPE_UNKNOWN"], ["branch_required", 400, "BANKOS_CASE_BRANCH_REQUIRED"],
      ["branch_not_allowed", 403, "BANKOS_CASE_BRANCH_NOT_ALLOWED"], ["branch_unknown", 400, "BANKOS_VALIDATION_ERROR"]
    ]) {
      error = code;
      const res = await call("/cases", newCase);
      assert.deepEqual([res.status, res.body.error.code], [status, wire]);
    }
    assert.equal((await call(`/cases/${ID}`)).body.error.code, "BANKOS_CASE_NOT_FOUND");
  });
});

test("reads are asked for as the signed-in person, and can be narrowed to a branch", async () => {
  const asked = [];
  const list = async (who, query) => { asked.push([who.subject, query.branchCode]); return { cases: [], nextCursor: null }; };
  await serve({ list }, async (call) => {
    assert.deepEqual((await call("/cases?branch_code=north")).body.page.filters, { branch_code: "north" });
    assert.equal((await call("/cases?branch_code=")).status, 400);
  });
  assert.deepEqual(asked, [[SESSION.subject, "north"]]);
});

test("the lists need case.view in the same institution", async () => {
  await serve({}, async (call) => {
    const { body } = await call("/case-types");
    assert.deepEqual([body.items[0].restricted, body.codes.CHANNEL[0].label], [true, "Phone"]);
    assert.equal((await call("/branches")).body.items[0].label, `North for ${SESSION.subject}`);
    assert.equal((await call("/branches", undefined, "99999999-9999-9999-9999-999999999999")).status, 403);
  });
  await serve({ permissions: ["case.create"] }, async (call) => {
    for (const path of ["/case-types", "/branches"]) assert.equal((await call(path)).status, 403);
  });
});
