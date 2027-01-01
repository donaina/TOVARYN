// The HTTP side of complaints, closing rules and the summary (W5.4).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { applyCaseCommand, createCase as buildCase } from "../../apps/api/src/domain/case.ts";
import { SESSION, verifierFor } from "../web/support/page-harness.mjs";

const ID = "33333333-0000-0000-0000-000000000003";
const AT = "2027-01-01T00:00:00.000Z";
const COMPLAINT = { category: "FEES", channel: "PHONE", received_at: AT, statement: " They charged me twice " };
const CONTACT = { kind: "FINAL_ANSWER", method: "LETTER", contacted_at: AT, note: "Refunded" };
const state = (more = {}) => ({
  ...buildCase({ caseId: ID, tenantId: SESSION.tenantId, caseType: "GRIEVANCE", summary: "s", openedBySubject: "o", kind: "COMPLAINT", secondPersonCloses: true, at: AT }), ...more
});

async function serve({ permissions = ["case.view", "case.create", "case.update", "case.close"], ...service }, run) {
  const quiet = () => {};
  const server = createApp({ logger: { info: quiet, warn: quiet, error: quiet }, cases: { verifier: verifierFor(permissions), service } }).listen(0, "127.0.0.1");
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

test("text that does not belong to a move is refused, not ignored", () => {
  const tried = (from, targetStatus, more) => {
    const done = applyCaseCommand(state(from), { type: "transition", actor: "a", expectedVersion: 0, at: AT, targetStatus, ...more });
    return done.ok ? "ok" : done.error.field ?? done.error.code;
  };
  const resolved = { status: "RESOLVED", resolvedAt: AT };
  const note = "Done";
  assert.equal(tried({}, "IN_PROGRESS", { reason: "x" }), "reason");
  assert.equal(tried(resolved, "CLOSED", { reason: "x" }), "reason");
  assert.equal(tried({}, "IN_PROGRESS", { resolutionCategory: "X" }), "resolution_category");
  assert.equal(tried({ kind: "STANDARD" }, "RESOLVED", { note, resolutionCategory: "X" }), "resolution_category");
  assert.equal(tried({}, "RESOLVED", { note, resolutionCategory: "X", noAnswerReason: "x" }), "no_answer_reason");
  assert.equal(tried({ ...resolved, kind: "STANDARD" }, "CLOSED", { noAnswerReason: "x" }), "no_answer_reason");
  assert.equal(tried(resolved, "CLOSED", { noAnswerReason: " " }), "no_answer_reason");
  assert.equal(tried({ ...resolved, status: "CLOSED", closedAt: AT }, "IN_PROGRESS", {}), "reason_required");
  assert.equal(tried(resolved, "IN_PROGRESS", { reason: "x" }), "ok");
});

test("a complaint is passed on as written, and comes back with what stops it closing", async () => {
  let asked;
  const view = {
    state: state(), linkedRequestIds: [], closingBlockers: [{ code: "NOT_RESOLVED", message: "Resolve it first." }],
    complaint: { category: "FEES", channel: "PHONE", receivedAt: AT, statement: "x", acknowledgeDueAt: null, resolutionCategory: null, noAnswerReason: null }
  };
  await serve({ create: async (_who, _tenant, request) => { asked = request; return { ok: true, view }; } }, async (call) => {
    const made = await call("/cases", { case_type: "GRIEVANCE", summary: "s", complaint: COMPLAINT });
    assert.equal(made.status, 201);
    assert.deepEqual(asked.complaint, { category: "FEES", channel: "PHONE", receivedAt: AT, statement: COMPLAINT.statement });
    assert.deepEqual([made.body.closure_blockers, made.body.complaint.received_at, made.body.second_person_closes], [view.closingBlockers, AT, true]);
    const { schemas } = JSON.parse(readFileSync(new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url), "utf8")).components;
    assert.deepEqual(Object.keys(made.body).sort(), Object.keys(schemas.Case.properties).sort(), "exactly what the contract says");
    assert.deepEqual(Object.keys(made.body.complaint).sort(), Object.keys(schemas.CaseComplaint.properties).sort());
    for (const wrong of [
      null, "x", [], {}, { ...COMPLAINT, extra: 1 }, { ...COMPLAINT, category: "fees" }, { ...COMPLAINT, channel: 5 },
      { ...COMPLAINT, received_at: "yesterday" }, { ...COMPLAINT, received_at: "2027-13-40T00:00:00Z" }, { ...COMPLAINT, statement: "x".repeat(4001) }
    ]) {
      const res = await call("/cases", { case_type: "GRIEVANCE", summary: "s", complaint: wrong });
      assert.equal(res.status, 400, JSON.stringify(wrong)?.slice(0, 80));
      assert.match(res.body.error.details[0].field, /^complaint/);
    }
  });
});

test("a refused closing names each rule, with its own code when only the second person is missing", async () => {
  let blockers;
  await serve({ command: async () => ({ ok: false, error: { code: "close_blocked", message: "m", blockers } }) }, async (call) => {
    for (const [codes, wire] of [
      [["REQUIRED_TASK_OPEN", "SECOND_PERSON_NEEDED"], "BANKOS_CASE_CLOSE_BLOCKED"], [["SECOND_PERSON_NEEDED"], "BANKOS_CASE_SECOND_PERSON"]
    ]) {
      blockers = codes.map((code) => ({ code, message: code }));
      const res = await call(`/cases/${ID}/close`, { expected_version: 1 });
      assert.deepEqual([res.status, res.body.error.code, res.body.error.details.map((d) => d.code)], [409, wire, codes]);
    }
  });
});

test("closing and reopening pass their text on, and reopening needs one", async () => {
  const asked = [];
  const command = async (_who, _tenant, _id, cmd) => { asked.push([cmd.targetStatus, cmd.reason ?? cmd.noAnswerReason ?? cmd.resolutionCategory]); return { ok: true, view: null, receipt: { caseId: ID } }; };
  await serve({ command }, async (call) => {
    await call(`/cases/${ID}/close`, { expected_version: 1, no_answer_reason: " Gone " });
    await call(`/cases/${ID}/reopen`, { expected_version: 1, reason: " Unhappy " });
    await call(`/cases/${ID}/status`, { expected_version: 1, status: "RESOLVED", note: "n", resolution_category: "UPHELD" });
    for (const [path, body] of [
      ["reopen", {}], ["reopen", { reason: "x".repeat(1001) }], ["close", { reason: "x" }], ["status", { status: "RESOLVED", resolution_category: "upheld" }],
      ["status", { status: "CLOSED", no_answer_reason: "x" }]
    ]) assert.equal((await call(`/cases/${ID}/${path}`, { expected_version: 1, ...body })).status, 400, path);
  });
  assert.deepEqual(asked, [["CLOSED", "Gone"], ["IN_PROGRESS", "Unhappy"], ["RESOLVED", "UPHELD"]]);
});

test("recording contact needs its permission, a key and a whole entry", async () => {
  const value = { contactId: ID, caseId: ID, kind: "FINAL_ANSWER", method: "LETTER", contactedAt: AT, note: "Refunded", recordedBySubject: "o", recordedAt: AT };
  const asked = [];
  const service = {
    recordContact: async (who, _tenant, id, request) => { asked.push([who.subject, id, request]); return { ok: true, value }; },
    listContacts: async () => ({ items: [value], nextCursor: null })
  };
  const path = `/cases/${ID}/contacts`;
  await serve(service, async (call) => {
    const made = await call(path, CONTACT);
    assert.deepEqual([made.status, made.body.recorded_by_subject], [201, "o"]);
    assert.deepEqual(asked, [[SESSION.subject, ID, { kind: "FINAL_ANSWER", method: "LETTER", contactedAt: AT, note: "Refunded" }]]);
    assert.equal((await call(path, CONTACT, {})).status, 400);
    for (const more of [{ kind: "OTHER" }, { method: "by post" }, { contacted_at: "today" }, { note: undefined }, { sent: true }]) {
      assert.equal((await call(path, { ...CONTACT, ...more })).status, 400, JSON.stringify(more));
    }
    assert.equal((await call(path)).body.data[0].note, "Refunded");
  });
  await serve({ ...service, permissions: ["case.view"] }, async (call) => { assert.equal((await call(path, CONTACT)).status, 403); });
  await serve({ ...service, listContacts: async () => null }, async (call) => { assert.equal((await call(path)).status, 404); });
});

test("the summary needs a period of at most 366 days", async () => {
  const asked = [];
  const summary = async (who, query) => { asked.push([who.subject, query]); return { computed_at: AT }; };
  const path = (from, to) => `/case-summary?from=${from}&to=${to}`;
  await serve({ summary }, async (call) => {
    const res = await call(path(AT, "2028-01-02T00:00:00.000Z"));
    assert.deepEqual([res.status, res.body], [200, { from: AT, to: "2028-01-02T00:00:00.000Z", computed_at: AT }]);
    for (const wrong of ["/case-summary", path(AT, AT), path(AT, "2028-01-02T00:00:00.001Z"), path("2027-02-01T00:00:00Z", AT), path("x", AT), `${path(AT, "2027-01-02T00:00:00Z")}&who=me`]) {
      assert.equal((await call(wrong)).status, 400, wrong);
    }
  });
  assert.equal(asked.length, 1);
  await serve({ summary, permissions: ["case.create"] }, async (call) => { assert.equal((await call(path(AT, "2027-01-02T00:00:00Z"))).status, 403); });
});
