// The HTTP side of deadlines, tasks, linked records, history and search (W5.3),
// and the clock rules, which need no database.
import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { applyCaseCommand, createCase as buildCase, caseSlaState, completedLate } from "../../apps/api/src/domain/case.ts";
import { looksLikeCardNumber, referenceError } from "../../apps/api/src/domain/case-work.ts";
import { SESSION, verifierFor } from "../web/support/page-harness.mjs";

const ID = "33333333-0000-0000-0000-000000000003";
const PART = "55555555-0000-0000-0000-00000000000b";
const EVERYTHING = ["case.view", "case.update", "case.deadline"];

// ── The clock ────────────────────────────────────────────────────────────────

const HOUR = 3_600_000;
const START = Date.parse("2027-01-01T00:00:00.000Z");
const at = (hours, ms = 0) => new Date(START + hours * HOUR + ms).toISOString();
const opened = (more = {}) => buildCase({
  caseId: ID, tenantId: SESSION.tenantId, caseType: "ACCOUNT_QUERY", summary: "s", openedBySubject: "o", at: at(0),
  slaDueAt: at(24), warningHours: 4, pauseAllowed: true, ...more
});
const apply = (state, command, hours) => {
  const done = applyCaseCommand(state, { actor: "m", expectedVersion: state.version, at: at(hours), ...command });
  return done.ok ? done.state : done.error.code;
};
const move = (state, targetStatus, hours) => apply(state, { type: "transition", targetStatus, ...(targetStatus === "RESOLVED" ? { note: "Done" } : {}), ...(["RESOLVED", "CLOSED"].includes(state.status) && targetStatus === "IN_PROGRESS" ? { reason: "Again" } : {}) }, hours);
const extend = (state, due, hours, reason = "Customer agreed") => apply(state, { type: "deadline", dueAt: at(due), reason }, hours);

test("a deadline changes state exactly at its warning time and at the deadline", () => {
  const state = opened();
  assert.equal(caseSlaState(state, at(20, -1)), "ON_TRACK");
  assert.equal(caseSlaState(state, at(20)), "WARNING");
  assert.equal(caseSlaState(state, at(24, -1)), "WARNING");
  assert.equal(caseSlaState(state, at(24)), "BREACHED");
  assert.equal(caseSlaState(opened({ warningHours: null }), at(24, -1)), "ON_TRACK", "no warning unless the type asks");
  assert.equal(caseSlaState(opened({ slaDueAt: null }), at(99)), null);
});

test("waiting for outside input stops the clock, and the deadline moves by the time waited", () => {
  const waiting = move(move(opened(), "IN_PROGRESS", 1), "PENDING_EXTERNAL_INPUT", 10);
  assert.equal(waiting.pausedAt, at(10));
  assert.equal(caseSlaState(waiting, at(500)), "PAUSED");
  const back = move(waiting, "IN_PROGRESS", 40);
  assert.deepEqual([back.slaDueAt, back.firstDueAt, back.pausedAt], [at(54), at(24), null]);
  assert.equal(caseSlaState(back, at(54, -1)), "WARNING");
  assert.equal(caseSlaState(back, at(54)), "BREACHED");

  // Waiting twice counts both waits, and resolving ends one too.
  const again = move(move(back, "PENDING_EXTERNAL_INPUT", 44), "RESOLVED", 60);
  assert.deepEqual([again.slaDueAt, again.pausedAt, completedLate(again)], [at(70), null, false]);
});

test("a late case, or a type that does not allow it, does not pause", () => {
  const working = move(opened(), "IN_PROGRESS", 1);
  const justInTime = applyCaseCommand(working, { type: "transition", targetStatus: "PENDING_EXTERNAL_INPUT", actor: "m", expectedVersion: 1, at: at(24, -1) }).state;
  assert.notEqual(justInTime.pausedAt, null);
  const late = move(working, "PENDING_EXTERNAL_INPUT", 24);
  assert.equal(late.pausedAt, null);
  assert.equal(caseSlaState(late, at(25)), "BREACHED");
  assert.equal(move(late, "IN_PROGRESS", 90).slaDueAt, at(24));
  const never = move(move(opened({ pauseAllowed: false }), "IN_PROGRESS", 1), "PENDING_EXTERNAL_INPUT", 2);
  assert.equal(never.pausedAt, null);
  assert.equal(caseSlaState(never, at(24)), "BREACHED");
});

test("moving a deadline keeps the first, and is refused when it is fixed", () => {
  const moved = extend(opened(), 48, 30);
  assert.deepEqual([moved.slaDueAt, moved.firstDueAt, moved.version], [at(48), at(24), 1]);
  assert.equal(extend(moved, 72, 31).firstDueAt, at(24));
  assert.equal(extend(opened({ slaDueAt: null }), 48, 1).firstDueAt, at(48), "the first one given is the first");
  assert.equal(extend(opened(), 48, 1, "  "), "reason_required");
  assert.equal(extend(opened(), 1, 1), "deadline_in_past");
  assert.equal(extend(opened(), 24, 1), "deadline_unchanged");
  const waiting = move(move(opened(), "IN_PROGRESS", 1), "PENDING_EXTERNAL_INPUT", 2);
  const resolved = move(opened(), "RESOLVED", 1);
  for (const state of [waiting, resolved, move(resolved, "CLOSED", 2)]) assert.equal(extend(state, 48, 3), "deadline_fixed");
});

test("a case resolved at its deadline was late, and reopening keeps the old deadline", () => {
  const late = move(opened(), "RESOLVED", 24);
  assert.equal(completedLate(late), true);
  assert.equal(caseSlaState(late, at(99)), "COMPLETED");
  assert.equal(completedLate(opened()), null);
  const reopened = move(move(late, "CLOSED", 25), "IN_PROGRESS", 26);
  assert.deepEqual([reopened.slaDueAt, completedLate(reopened), caseSlaState(reopened, at(26))], [at(24), null, "BREACHED"]);
});

// ── References ───────────────────────────────────────────────────────────────

test("card numbers are recognised however they are written; other references are not", () => {
  // Published test numbers of the card schemes.
  for (const card of ["4111111111111111", "4111 1111 1111 1111", "5555-5555-5555-4444", "378282246310005", "6011.1111.1111.1117", "4222222222222"]) {
    assert.equal(looksLikeCardNumber(card), true, card);
    assert.doesNotMatch(referenceError(card).message, /\d{4}/, "never repeats it");
  }
  for (const other of ["4111111111111112", "000000123", "0123456789", "TXN-4111111111111111", "1111111111111117", "GB29NWBK60161331926819"]) {
    assert.equal(looksLikeCardNumber(other), false, other);
  }
  for (const bad of ["", " A1", "A1 ", "x".repeat(101)]) assert.notEqual(referenceError(bad), null);
});

// ── HTTP ─────────────────────────────────────────────────────────────────────

async function serve({ permissions = EVERYTHING, ...service }, run) {
  const lines = [];
  const note = (...args) => lines.push(JSON.stringify(args));
  const server = createApp({ logger: { info: note, warn: note, error: note }, cases: { verifier: verifierFor(permissions), service } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const call = async (path, body, headers = { "idempotency-key": "key-12345678" }) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/tenants/${SESSION.tenantId}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: res.status, body: await res.json() };
  };
  try { await run(call, lines); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const DUE = "2027-02-01T09:00:00.000Z";
const TASK = {
  taskId: PART, caseId: ID, title: "Check the fee", assigneeSubject: null, dueAt: null, required: true, status: "OPEN",
  createdBySubject: "o", createdAt: DUE, finishedBySubject: null, finishedAt: null, cancelReason: null
};
const LINK = { linkId: PART, linkedType: "ACCOUNT", reference: "0123", linkedCase: null, addedBySubject: "o", addedAt: DUE };

const CHANGES = [
  ["addTask", `/cases/${ID.toUpperCase()}/tasks`, { title: "Check the fee", required: true }, [ID, { title: "Check the fee", assigneeSubject: null, dueAt: null, required: true }], TASK, 201, "case.update"],
  ["finishTask", `/cases/${ID}/tasks/${PART}/finish`, { outcome: "DONE" }, [ID, PART, { outcome: "DONE" }], TASK, 200, "case.view"],
  ["addLink", `/cases/${ID}/links`, { linked_type: "ACCOUNT", reference: "0123" }, [ID, { linkedType: "ACCOUNT", reference: "0123" }], LINK, 201, "case.update"],
  ["removeLink", `/cases/${ID}/links/${PART}/remove`, {}, [ID, PART], { linkId: PART }, 200, "case.update"]
];

test("each change is passed on for the signed-in person, needs its permission and a key, and a repeat is 200", async () => {
  for (const [method, path, body, expected, value, status, permission] of CHANGES) {
    const asked = [];
    let replayed = false;
    const service = { [method]: async (who, tenant, ...rest) => { asked.push([who.subject, tenant, ...rest.slice(0, -1)]); return { ok: true, value, replayed }; } };
    await serve(service, async (call) => {
      const first = await call(path, body);
      assert.equal(first.status, status, method);
      assert.equal(first.body.id, PART);
      replayed = true;
      assert.equal((await call(path, body)).status, 200);
      assert.equal((await call(path, body, {})).body.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
    });
    assert.deepEqual(asked, [[SESSION.subject, SESSION.tenantId, ...expected], [SESSION.subject, SESSION.tenantId, ...expected]]);
    await serve({ ...service, permissions: EVERYTHING.filter((p) => p !== permission) }, async (call) => {
      assert.equal((await call(path, body)).status, 403, method);
    });
  }
});

test("moving a deadline needs its own permission", async () => {
  const asked = [];
  const command = async (_who, _tenant, _id, { at: now, ...cmd }) => { assert.ok(now); asked.push(cmd); return { ok: true, view: null, receipt: { caseId: ID } }; };
  const body = { due_at: DUE, reason: " Agreed ", expected_version: 2 };
  await serve({ command }, async (call) => { assert.equal((await call(`/cases/${ID}/deadline`, body)).status, 200); });
  assert.deepEqual(asked, [{ type: "deadline", dueAt: DUE, reason: "Agreed", expectedVersion: 2, actor: SESSION.subject }]);
  await serve({ command, permissions: ["case.view", "case.update"] }, async (call) => {
    assert.equal((await call(`/cases/${ID}/deadline`, body)).status, 403);
  });
});

test("bad bodies are refused before anything happens", async () => {
  await serve({ permissions: [...EVERYTHING, "case.create"] }, async (call) => {
    for (const [path, body] of [
      ["deadline", { reason: "x", expected_version: 1 }], ["deadline", { due_at: "tomorrow", reason: "x", expected_version: 1 }],
      ["deadline", { due_at: "2027-13-40T00:00:00Z", reason: "x", expected_version: 1 }], ["deadline", { due_at: DUE, expected_version: 1 }],
      ["tasks", { title: "x" }], ["tasks", { required: true }], ["tasks", { title: "x".repeat(201), required: true }], ["tasks", { title: "x", required: "yes" }],
      ["tasks", { title: "x", required: true, due_at: "soon" }], ["tasks", { title: "x", required: true, status: "DONE" }],
      [`tasks/${PART}/finish`, {}], [`tasks/${PART}/finish`, { outcome: "OPEN" }], ["tasks/nope/finish", { outcome: "DONE" }],
      ["links", { linked_type: "CUSTOMER", reference: "1" }], ["links", { linked_type: "ACCOUNT" }], ["links", { linked_type: "ACCOUNT", reference: "x".repeat(101) }],
      [`links/${PART}/remove`, { reason: "x" }], ["links/nope/remove", {}]
    ]) {
      assert.equal((await call(`/cases/${ID}/${path}`, body)).status, 400, `${path} ${JSON.stringify(body).slice(0, 80)}`);
    }
    assert.equal((await call("/cases", { case_type: "ACCOUNT_QUERY", summary: "s", sla_due_at: "2027-13-40T00:00:00Z" })).status, 400);
  });
});

test("each refusal has its own answer", async () => {
  let code;
  const refuse = async () => ({ ok: false, error: { code, message: "m" } });
  await serve({ command: refuse, addTask: refuse }, async (call) => {
    for (const [refusal, status, wire] of [
      ["deadline_fixed", 409, "BANKOS_CASE_DEADLINE_FIXED"], ["deadline_in_past", 400, "BANKOS_VALIDATION_ERROR"],
      ["deadline_set_by_policy", 400, "BANKOS_VALIDATION_ERROR"], ["case_resolved", 409, "BANKOS_INVALID_STATE"],
      ["task_finished", 409, "BANKOS_INVALID_STATE"], ["task_not_found", 404, "BANKOS_CASE_TASK_NOT_FOUND"],
      ["task_assignee_not_on_case", 400, "BANKOS_VALIDATION_ERROR"], ["link_reference_invalid", 400, "BANKOS_VALIDATION_ERROR"],
      ["link_case_not_found", 404, "BANKOS_CASE_NOT_FOUND"], ["link_not_found", 404, "BANKOS_CASE_LINK_NOT_FOUND"],
      ["link_exists", 409, "BANKOS_INVALID_STATE"], ["link_limit", 409, "BANKOS_INVALID_STATE"], ["request_already_linked", 409, "BANKOS_INVALID_STATE"]
    ]) {
      code = refusal;
      const res = await call(`/cases/${ID}/tasks`, { title: "x", required: false });
      assert.deepEqual([res.status, res.body.error.code], [status, wire], refusal);
    }
  });
});

test("tasks, links and history are paged, and a hidden case is a missing one", async () => {
  const entry = { entryId: PART, action: "case.task_added", at: DUE, actorSubject: "o", before: {}, after: {}, text: null, about: "Check the fee" };
  const asked = [];
  const read = (item) => async (_who, query) => { asked.push(query.cursor); return { items: [item], nextCursor: query.cursor === null ? { at: DUE, id: PART } : null }; };
  const missing = async () => null;
  await serve({ listTasks: read(TASK), listLinks: read(LINK), listHistory: read(entry) }, async (call) => {
    for (const path of ["tasks", "links", "timeline"]) {
      const first = await call(`/cases/${ID}/${path}?limit=1`);
      assert.deepEqual([first.status, first.body.data[0].id, first.body.page.has_more], [200, PART, true], path);
      const next = await call(`/cases/${ID}/${path}?limit=1&cursor=${first.body.page.next_cursor}`);
      assert.deepEqual([next.body.page.has_more, asked.pop()], [false, { at: DUE, id: PART }]);
      assert.equal((await call(`/cases/${ID}/${path}?limit=0`)).status, 400);
    }
  });
  await serve({ listTasks: missing, listLinks: missing, listHistory: missing }, async (call) => {
    for (const path of ["tasks", "links", "timeline"]) assert.equal((await call(`/cases/${ID}/${path}`)).body.error.code, "BANKOS_CASE_NOT_FOUND");
  });
});

test("a search asks for one exact reference and never writes it down", async () => {
  const asked = [];
  const list = async (_who, query) => { asked.push(query); return { cases: [], nextCursor: null }; };
  await serve({ list }, async (call, lines) => {
    const found = await call("/case-search", { linked_type: "ACCOUNT", reference: "SECRET-0123" }, {});
    assert.deepEqual([found.status, found.body.data], [200, []]);
    assert.deepEqual(asked, [{ tenantId: SESSION.tenantId, limit: 50, cursor: null, linkedTo: { type: "ACCOUNT", reference: "SECRET-0123" } }]);
    for (const body of [
      { linked_type: "CASE", reference: ID }, { linked_type: "ACCOUNT", reference: "4111111111111111" }, { linked_type: "ACCOUNT", reference: " " },
      { linked_type: "ACCOUNT", reference: "1", cursor: "nope" }, { reference: "1" }
    ]) {
      const res = await call("/case-search", body);
      assert.equal(res.status, 400);
      assert.doesNotMatch(JSON.stringify(res.body), /4111/);
    }
    assert.doesNotMatch(lines.join("\n"), /SECRET-0123|4111/);
    assert.ok(lines.length > 0, "something was logged, so the check above means something");
  });
  await serve({ list, permissions: ["customer.view"] }, async (call) => {
    assert.equal((await call("/case-search", { linked_type: "ACCOUNT", reference: "1" })).status, 403);
  });
});
