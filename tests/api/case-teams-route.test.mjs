// The HTTP side of teams, taking, priority, escalating and list filters (W5.2).
import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { decodeCaseCursor, encodeCaseCursor } from "../../apps/api/src/domain/case.ts";
import { SESSION, verifierFor } from "../web/support/page-harness.mjs";

const ID = "33333333-0000-0000-0000-000000000003";
const TEAM = "44444444-0000-0000-0000-00000000000a";
const AT = "2026-12-31T10:00:00.000Z";
const quiet = { info() {}, warn() {}, error() {} };
const EVERYTHING = ["case.view", "case.assign", "case.take", "case.update"];

async function serve({ permissions = EVERYTHING, ...service }, run) {
  const verifier = verifierFor(permissions);
  const store = { teams: async (who) => [{ id: TEAM, label: `Cards for ${who.subject}`, mine: true }] };
  const server = createApp({ logger: quiet, cases: { verifier, service }, caseLists: { verifier, store } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const call = async (path, body, headers = { "idempotency-key": "key-12345678" }) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/tenants/${SESSION.tenantId}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: res.status, body: await res.json() };
  };
  try { await run(call); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const v = { expected_version: 2 };
const NEW_COMMANDS = [
  ["assign", { team_id: TEAM.toUpperCase(), ...v }, { type: "assign_team", teamId: TEAM }, "case.assign"],
  ["take", v, { type: "take" }, "case.take"],
  ["priority", { priority: "LOW", ...v }, { type: "priority", priority: "LOW" }, "case.update"],
  ["escalate", { reason: " No answer ", ...v }, { type: "escalate", reason: "No answer" }, "case.update"]
];

test("each command is passed on as the signed-in person, and needs its own permission and a key", async () => {
  for (const [path, body, expected, permission] of NEW_COMMANDS) {
    const asked = [];
    const command = async (_who, _tenant, _id, { at, ...cmd }, idem) => { assert.ok(at); asked.push([cmd, idem.operation]); return { ok: true, view: null, receipt: { caseId: ID } }; };
    await serve({ command }, async (call) => {
      assert.deepEqual(await call(`/cases/${ID}/${path}`, body), { status: 200, body: { id: ID } });
      assert.equal((await call(`/cases/${ID}/${path}`, body, {})).body.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
    });
    assert.deepEqual(asked, [[{ ...expected, actor: SESSION.subject, expectedVersion: 2 }, `case.${path}`]]);
    await serve({ command, permissions: EVERYTHING.filter((p) => p !== permission) }, async (call) => {
      assert.equal((await call(`/cases/${ID}/${path}`, body)).status, 403, path);
    });
  }
});

test("bad bodies are refused before anything happens", async () => {
  await serve({}, async (call) => {
    for (const [path, body] of [
      ["assign", v], ["assign", { assignee_subject: "a", team_id: TEAM, ...v }], ["assign", { team_id: "cards", ...v }],
      ["take", {}], ["take", { assignee_subject: "someone", ...v }],
      ["priority", v], ["priority", { priority: "URGENT", ...v }],
      ["escalate", v], ["escalate", { reason: "  ", ...v }], ["escalate", { reason: "x".repeat(1001), ...v }], ["escalate", { reason: "x", team_id: TEAM, ...v }]
    ]) {
      assert.equal((await call(`/cases/${ID}/${path}`, body)).status, 400, `${path} ${JSON.stringify(body).slice(0, 80)}`);
    }
  });
});

test("each refusal has its own answer", async () => {
  let code;
  await serve({ command: async () => ({ ok: false, error: { code, message: "m" } }) }, async (call) => {
    for (const [refusal, status, wire] of [
      ["already_taken", 409, "BANKOS_CASE_ALREADY_TAKEN"], ["not_your_team", 403, "BANKOS_CASE_NOT_YOUR_TEAM"],
      ["team_unknown", 400, "BANKOS_VALIDATION_ERROR"], ["priority_unchanged", 400, "BANKOS_VALIDATION_ERROR"]
    ]) {
      code = refusal;
      const res = await call(`/cases/${ID}/take`, v);
      assert.deepEqual([res.status, res.body.error.code], [status, wire]);
    }
  });
});

test("every filter reaches the list and is repeated in the answer", async () => {
  const asked = [];
  const list = async (_who, query) => { asked.push(query); return { cases: [], nextCursor: { dueAt: null, id: ID } }; };
  await serve({ list }, async (call) => {
    const filters = {
      team_id: "mine", unassigned: "true", priority: "HIGH", kind: "COMPLAINT", late: "true", escalated: "true",
      opened_from: "2026-01-01T00:00:00Z", opened_to: "2026-02-01T00:00:00Z", order: "deadline"
    };
    const { body } = await call(`/cases?${new URLSearchParams(filters)}`);
    assert.deepEqual(body.page.filters, filters);
    const { tenantId, limit, cursor, ...rest } = asked[0];
    assert.deepEqual([tenantId, limit, cursor], [SESSION.tenantId, 50, null]);
    assert.deepEqual(rest, {
      teamId: "mine", unassigned: true, priority: "HIGH", kind: "COMPLAINT", late: true, escalated: true,
      openedFrom: filters.opened_from, openedTo: filters.opened_to, order: "deadline"
    });
    const next = encodeURIComponent(body.page.next_cursor);
    assert.equal((await call(`/cases?order=deadline&cursor=${next}`)).status, 200);
    assert.deepEqual(asked[1].cursor, { dueAt: null, id: ID });

    for (const bad of [
      "team_id=cards", "unassigned=false", "unassigned=true&assignee_subject=a", "priority=URGENT", "kind=OTHER", "late=1", "escalated=yes",
      "opened_from=yesterday", "opened_from=2026-02-01T00:00:00Z&opened_to=2026-01-01T00:00:00Z", "order=oldest",
      "order=deadline&status=CLOSED", `cursor=${next}`, `order=deadline&cursor=${encodeCaseCursor({ openedAt: AT, id: ID })}`
    ]) {
      assert.equal((await call(`/cases?${bad}`)).status, 400, bad);
    }
  });
  assert.equal(asked.length, 2);
});

test("a cursor survives the trip and a forged one does not", () => {
  for (const cursor of [{ openedAt: AT, id: ID }, { dueAt: AT, id: ID }, { dueAt: null, id: ID }]) {
    assert.deepEqual(decodeCaseCursor(encodeCaseCursor(cursor)), cursor);
  }
  for (const forged of [{ d: "infinity", i: ID }, { d: 5, i: ID }, { d: null, i: "x" }, { d: null, t: AT, i: ID }, { t: null, i: ID }]) {
    assert.equal(decodeCaseCursor(Buffer.from(JSON.stringify(forged)).toString("base64url")), null, JSON.stringify(forged));
  }
});

test("the team list needs case.view", async () => {
  await serve({}, async (call) => assert.equal((await call("/teams")).body.items[0].label, `Cards for ${SESSION.subject}`));
  await serve({ permissions: ["case.take"] }, async (call) => assert.equal((await call("/teams")).status, 403));
});
