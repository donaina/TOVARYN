// Deadlines, tasks, linked records and history of a case (W5.3), against a real
// PostgreSQL. Rules: docs/11-Build-Packs/case-management/r1/
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const HOUR = 3_600_000;
const soon = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

const staff = (subject, role, branchIds = [], overrides = {}) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`]), ...overrides
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const colleague = (...branches) => staff("colleague", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const compliance = () => staff("compliance", "compliance_officer");
const stranger = () => ({ ...manager(), tenantId: OTHER });

describe("deadlines, tasks, linked records and history (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_case_work_test";
  let pool, cases;
  let n = 0;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "outbox_event, audit_event, idempotency_record, case_evidence, operational_request, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const person of ["officer", "colleague", "manager", "compliance"]) await person_(person);
    await person_("leaver", T, "DISABLED");
    await person_("foreigner", OTHER);
    cases = createCaseService(pool);
  });

  const person_ = (name, tenant = T, status = "ACTIVE") =>
    pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name, status) VALUES ($1, $2, $3, $3, $4)`, [randomUUID(), tenant, name, status]);
  const branches = () => pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, 'north', 'North'), ($1, 'south', 'South')`, [T]);
  const type = (code, columns = {}) => {
    const row = { tenant_id: T, code, label: code, kind: "STANDARD", restricted: false, ...columns };
    const names = Object.keys(row);
    return pool.query(`INSERT INTO case_type (${names.join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
  };
  async function given(columns = {}) {
    const row = { id: randomUUID(), tenant_id: T, case_type: "ACCOUNT_QUERY", summary: "Secret words", status: "NEW", ...columns };
    if (row.status === "RESOLVED" || row.status === "CLOSED") row.resolved_at ??= new Date();
    if (row.status === "CLOSED") row.closed_at ??= new Date();
    if (row.sla_due_at) row.first_due_at ??= row.sla_due_at;
    const names = Object.keys(row);
    await pool.query(
      `INSERT INTO case_record (${names.join(", ")}, opened_by)
       VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")}, (SELECT id FROM staff_user WHERE external_subject = 'manager'))`,
      Object.values(row)
    );
    return row.id;
  }
  const key = (operation = "case.any") => { const id = `key-${n++}-abcdefgh`; return { key: id, operation, fingerprint: id, at: new Date().toISOString(), correlationId: "corr-1" }; };
  const run = (who, id, command, version) => cases.command(who, T, id, { actor: who.subject, at: new Date().toISOString(), expectedVersion: version, ...command }, key());
  const task = (who, id, more = {}, k = key()) => cases.addTask(who, T, id, { title: "Secret task", required: false, ...more }, k);
  const finish = (who, id, taskId, request = { outcome: "DONE" }, k = key()) => cases.finishTask(who, T, id, taskId, request, k);
  const link = (who, id, linkedType, reference, k = key()) => cases.addLink(who, T, id, { linkedType, reference }, k);
  const unlink = (who, id, linkId, k = key()) => cases.removeLink(who, T, id, linkId, k);
  const part = (caseId, limit = 50, cursor = null) => ({ tenantId: T, caseId, limit, cursor });
  const history = async (who, id) => (await cases.listHistory(who, part(id))).items;
  const links = async (who, id) => (await cases.listLinks(who, part(id))).items;
  const search = async (who, reference, linkedType = "ACCOUNT") =>
    (await cases.list(who, { tenantId: T, limit: 50, cursor: null, linkedTo: { type: linkedType, reference } })).cases.map((c) => c.state.caseId);
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

  // ── Deadlines ──────────────────────────────────────────────────────────────

  it("works the deadline out from the type once, and refuses a typed one", async () => {
    await type("FEE", { due_hours: 24, warning_hours: 4, pause_allowed: true });
    await type("OPEN_ENDED");
    const open = (caseType, more = {}) => cases.create(officer(), T, { caseType, summary: "s", ...more }, key());
    const { view: { state } } = await open("FEE");
    assert.equal(Date.parse(state.slaDueAt) - Date.parse(state.openedAt), 24 * HOUR);
    assert.deepEqual([state.firstDueAt, state.warningHours, state.pauseAllowed], [state.slaDueAt, 4, true]);
    assert.equal(code(await open("FEE", { slaDueAt: soon(90) })), "deadline_set_by_policy");
    const typed = soon(90);
    assert.equal((await open("OPEN_ENDED", { slaDueAt: typed })).view.state.firstDueAt, typed);
    assert.equal((await open("OPEN_ENDED")).view.state.slaDueAt, null);

    // A later policy does not move an open case.
    await pool.query(`UPDATE case_type SET due_hours = 1, warning_hours = NULL, pause_allowed = false WHERE code = 'FEE'`);
    const now = (await cases.get(officer(), T, state.caseId)).state;
    assert.deepEqual([now.slaDueAt, now.warningHours, now.pauseAllowed], [state.slaDueAt, 4, true]);
    for (const bad of [{ due_hours: 0 }, { warning_hours: 3 }, { due_hours: 4, warning_hours: 4 }]) {
      await assert.rejects(type("BAD", bad), /case_type_/);
    }
  });

  it("stores a pause, leaves paused cases out of the late list, and restarts the clock", async () => {
    const id = await given({ status: "IN_PROGRESS", sla_due_at: soon(1), pause_allowed: true });
    const late = await given({ status: "PENDING_EXTERNAL_INPUT", sla_due_at: soon(-1), pause_allowed: true });
    assert.equal(code(await run(officer(), id, { type: "transition", targetStatus: "PENDING_EXTERNAL_INPUT" }, 0)), "ok");
    // As if it had waited three hours, past the stored deadline.
    await pool.query(`UPDATE case_record SET paused_at = now() - interval '3 hours', sla_due_at = now() - interval '2 hours' WHERE id = $1`, [id]);
    const lateNow = async () => (await cases.list(officer(), { tenantId: T, limit: 50, cursor: null, late: true })).cases.map((c) => c.state.caseId);
    assert.deepEqual(await lateNow(), [late]);
    const back = (await run(officer(), id, { type: "transition", targetStatus: "IN_PROGRESS" }, 1)).view.state;
    assert.equal(back.pausedAt, null);
    assert.ok(Math.abs(Date.parse(back.slaDueAt) - Date.parse(soon(1))) < 60_000);
    assert.deepEqual(await lateNow(), [late]);
    const [entry] = await history(officer(), id);
    assert.equal(entry.after.sla_due_at, back.slaDueAt, "the history says the deadline moved");
    await assert.rejects(pool.query(`UPDATE case_record SET paused_at = now() WHERE id = $1`, [id]), /case_record_paused_check/);
  });

  it("lets only a manager move a deadline, keeps the first, and keeps the reason in the case", async () => {
    const first = soon(5);
    const id = await given({ sla_due_at: first });
    const move = (who, version, reason = "Private reason") => run(who, id, { type: "deadline", dueAt: soon(50), reason }, version);
    for (const who of [officer(), compliance()]) assert.equal(code(await move(who, 0)), "missing_permission");
    const { state } = (await move(manager(), 0)).view;
    assert.equal(state.firstDueAt, first);
    assert.equal(code(await move(manager(), 0)), "version_conflict");
    const [audit] = await audits("case.deadline_moved");
    assert.deepEqual([audit.before_state.sla_due_at, audit.after_state.sla_due_at, audit.metadata.reason_given], [first, state.slaDueAt, true]);
    assert.doesNotMatch(JSON.stringify(audit), /Private/);
    assert.deepEqual((await history(officer(), id)).map((e) => [e.action, e.text]), [["case.deadline_moved", "Private reason"]]);
    await assert.rejects(pool.query(`UPDATE case_record SET first_due_at = now() WHERE id = $1`, [id]), /first deadline/);
    // The previous release does not know the column.
    const { rows } = await pool.query(
      `INSERT INTO case_record (id, tenant_id, case_type, summary, status, sla_due_at, opened_by)
       SELECT gen_random_uuid(), tenant_id, 'T', 's', 'NEW', $1, id FROM staff_user WHERE external_subject = 'officer' RETURNING first_due_at`, [first]);
    assert.equal(rows[0].first_due_at.toISOString(), first);
  });

  // ── Tasks ──────────────────────────────────────────────────────────────────

  it("adds a task, and only its person or someone who may change the case finishes it", async () => {
    const id = await given();
    assert.equal(code(await task(compliance(), id)), "missing_permission");
    const mine = (await task(officer(), id, { assigneeSubject: "compliance", dueAt: soon(2) })).value;
    assert.deepEqual([mine.assigneeSubject, mine.status, mine.createdBySubject], ["compliance", "OPEN", "officer"]);
    const other = (await task(officer(), id)).value;
    assert.equal(code(await finish(compliance(), id, other.taskId)), "missing_permission");
    const done = (await finish(compliance(), id, mine.taskId)).value;
    assert.deepEqual([done.status, done.finishedBySubject, done.cancelReason], ["DONE", "compliance", null]);
    assert.equal(code(await finish(manager(), id, mine.taskId)), "task_finished");
    assert.equal(code(await finish(manager(), id, randomUUID())), "task_not_found");
    assert.equal(code(await finish(manager(), await given(), other.taskId)), "task_not_found", "a task of another case");
    for (const [more, expected] of [
      [{ title: "  " }, "task_title_invalid"], [{ dueAt: soon(-1) }, "task_due_in_past"], [{ assigneeSubject: "leaver" }, "unknown_assignee"],
      [{ assigneeSubject: "foreigner" }, "unknown_assignee"], [{ assigneeSubject: "nobody" }, "unknown_assignee"]
    ]) assert.equal(code(await task(officer(), id, more)), expected);
    assert.doesNotMatch(JSON.stringify([...(await audits("case.task_added")), ...(await audits("case.task_done"))]), /Secret/);
  });

  it("cancels with a reason, and a required task only for someone who may close the case", async () => {
    const id = await given();
    const needed = (await task(officer(), id, { required: true, assigneeSubject: "officer" })).value;
    const optional = (await task(officer(), id)).value;
    const cancel = (who, t, reason = "Not needed") => finish(who, id, t.taskId, { outcome: "CANCELLED", ...(reason === null ? {} : { reason }) });
    assert.equal(code(await cancel(officer(), needed)), "missing_permission", "not even its own person");
    assert.equal(code(await cancel(officer(), optional, null)), "reason_required");
    assert.equal(code(await cancel(officer(), optional, " ")), "reason_required");
    assert.equal(code(await finish(officer(), id, optional.taskId, { outcome: "DONE", reason: "x" })), "task_reason_not_used");
    assert.equal((await cancel(officer(), optional)).value.cancelReason, "Not needed");
    assert.equal(code(await cancel(manager(), needed)), "ok");
    assert.deepEqual((await history(officer(), id)).map((e) => [e.action, e.about, e.text]), [
      ["case.task_cancelled", "Secret task", "Not needed"], ["case.task_cancelled", "Secret task", "Not needed"],
      ["case.task_added", "Secret task", null], ["case.task_added", "Secret task", null]
    ]);
  });

  it("adds no task to finished work, and changes nothing on a closed case", async () => {
    const id = await given();
    const left = (await task(officer(), id)).value;
    await pool.query(`UPDATE case_record SET status = 'RESOLVED', resolved_at = now() WHERE id = $1`, [id]);
    assert.equal(code(await task(officer(), id)), "case_resolved");
    const second = (await finish(officer(), id, left.taskId)).value;
    assert.equal(second.status, "DONE", "a resolved case may still finish its tasks");
    await pool.query(`UPDATE case_record SET status = 'CLOSED', closed_at = now() WHERE id = $1`, [id]);
    assert.equal(code(await task(officer(), id)), "case_resolved");
    assert.equal(code(await link(officer(), id, "ACCOUNT", "1")), "case_closed");
    assert.equal(code(await unlink(officer(), id, randomUUID())), "case_closed");
  });

  it("gives a restricted case's tasks only to people on the case", async () => {
    const { rows: [team] } = await pool.query(`INSERT INTO staff_team (tenant_id, code, label) VALUES ($1, 'FRAUD', 'Fraud') RETURNING id`, [T]);
    const join = (who) => pool.query(`INSERT INTO staff_team_member (tenant_id, team_id, staff_user_id) SELECT $1, $2, id FROM staff_user WHERE external_subject = $3`, [T, team.id, who]);
    await join("colleague");
    const id = await given({ restricted: true, assignee_subject: "officer", team_id: team.id, status: "ASSIGNED" });
    const give = (assigneeSubject) => task(manager(), id, { assigneeSubject });
    assert.deepEqual([code(await give("officer")), code(await give("colleague")), code(await give("compliance"))], ["ok", "ok", "task_assignee_not_on_case"]);
    await pool.query(`UPDATE staff_team_member SET removed_at = now()`);
    assert.equal(code(await give("colleague")), "task_assignee_not_on_case");
  });

  it("stops at 50 open tasks and 50 links, also for changes at the same moment", async () => {
    const id = await given();
    await pool.query(
      `INSERT INTO case_task (id, tenant_id, case_id, title, required, created_by, created_at)
       SELECT gen_random_uuid(), $1, $2, 't', false, (SELECT id FROM staff_user WHERE external_subject = 'officer'), now() FROM generate_series(1, 49)`, [T, id]);
    await pool.query(
      `INSERT INTO case_link (id, tenant_id, case_id, linked_type, reference, added_by, added_at)
       SELECT gen_random_uuid(), $1, $2, 'ACCOUNT', 'A' || g, (SELECT id FROM staff_user WHERE external_subject = 'officer'), now() FROM generate_series(1, 49) g`, [T, id]);
    const tasks = await Promise.all([1, 2, 3].map(() => task(officer(), id)));
    assert.deepEqual(tasks.map(code).sort(), ["ok", "task_limit", "task_limit"]);
    const linked = await Promise.all([1, 2, 3].map((i) => link(officer(), id, "ACCOUNT", `B${i}`)));
    assert.deepEqual(linked.map(code).sort(), ["link_limit", "link_limit", "ok"]);
    assert.equal(code(await link(officer(), await given(), "CASE", id)), "link_limit", "a full case cannot be linked from the other side either");
  });

  it("gives one result when two people finish a task at once, and one effect for a repeated key", async () => {
    const id = await given();
    const k = key();
    const [a, b] = [await task(officer(), id, {}, k), await task(officer(), id, {}, k)];
    assert.deepEqual([b.replayed, b.value.taskId, await count("case_task")], [true, a.value.taskId, 1]);
    const both = await Promise.all([finish(officer(), id, a.value.taskId), finish(manager(), id, a.value.taskId, { outcome: "CANCELLED", reason: "x" })]);
    assert.deepEqual(both.map(code).sort(), ["ok", "task_finished"]);
    assert.equal((await audits("case.task_done")).length + (await audits("case.task_cancelled")).length, 1);
    assert.equal(code(await task(officer(), id, { title: "Another" }, { ...k, fingerprint: "different" })), "idempotency_conflict");
  });

  it("does not let a task slip in as the case is resolved", async () => {
    const id = await given({ status: "IN_PROGRESS" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE case_record SET status = 'RESOLVED', resolved_at = now() WHERE id = $1`, [id]);
      const waiting = task(officer(), id);
      await new Promise((resolve) => setTimeout(resolve, 150));
      await client.query("COMMIT");
      assert.equal(code(await waiting), "case_resolved");
    } finally { client.release(); }
  });

  // ── Links ──────────────────────────────────────────────────────────────────

  it("links two cases once, shows it on both, and removes it from both", async () => {
    const [a, b] = [await given({ summary: "First" }), await given({ summary: "Second", status: "CLOSED" })];
    const made = (await link(officer(), a, "CASE", b.toUpperCase())).value;
    assert.deepEqual([made.reference, made.linkedCase.summary], [b, "Second"]);
    assert.deepEqual((await links(officer(), b)).map((l) => [l.linkId, l.reference, l.linkedCase.summary]), [[made.linkId, a, "First"]]);
    for (const [from, to, expected] of [[a, b, "link_exists"], [a, a, "link_to_itself"], [a, "nope", "link_reference_invalid"], [a, randomUUID(), "link_case_not_found"]]) {
      assert.equal(code(await link(officer(), from, "CASE", to)), expected);
    }
    assert.deepEqual((await history(officer(), b)).map((e) => [e.action, e.about]), [["case.link_added", "First"]]);
    assert.equal(code(await unlink(compliance(), a, made.linkId)), "missing_permission");
    const k = key();
    assert.equal(code(await unlink(officer(), a, made.linkId, k)), "ok");
    assert.equal((await unlink(officer(), a, made.linkId, k)).replayed, true);
    assert.equal(code(await unlink(officer(), a, made.linkId)), "link_not_found");
    assert.deepEqual([await links(officer(), a), await links(officer(), b)], [[], []]);
    assert.equal(await count("case_link"), 1, "the row is kept");
    assert.deepEqual((await history(officer(), b)).map((e) => e.action), ["case.link_removed", "case.link_added"]);
    assert.equal(code(await link(officer(), a, "CASE", b)), "ok", "it can be linked again");
  });

  it("links from both sides at once without blocking, and makes one link", async () => {
    for (let i = 0; i < 5; i += 1) {
      const [a, b] = [await given(), await given()];
      const both = await Promise.all([link(officer(), a, "CASE", b), link(manager(), b, "CASE", a)]);
      assert.deepEqual(both.map(code).sort(), ["link_exists", "ok"]);
    }
  });

  it("never names a hidden case: not when linking, listing, removing, searching, or in the history", async () => {
    await branches();
    const north = officer("north");
    const here = await given({ branch_code: "north" });
    const hidden = await given({ branch_code: "south" });
    const secret = await given({ branch_code: "north", restricted: true });
    for (const target of [hidden, secret]) assert.equal(code(await link(north, here, "CASE", target)), "link_case_not_found");
    const refused = await audits("case.restricted_access");
    assert.deepEqual(refused.map((r) => [r.resource_id, r.outcome, r.metadata.part]), [[secret, "DENIED", "add_link"]]);

    const boss = manager("north", "south");
    const made = [await link(boss, here, "CASE", hidden), await link(boss, here, "CASE", secret)].map((r) => r.value.linkId);
    assert.equal((await links(boss, here)).length, 2);
    assert.deepEqual(await links(north, here), []);
    assert.deepEqual(await history(north, here), [], "not even that something was linked");
    assert.equal((await history(boss, here)).length, 2);
    for (const id of made) assert.equal(code(await unlink(north, here, id)), "link_not_found");

    await link(boss, hidden, "ACCOUNT", "0123");
    await link(boss, secret, "ACCOUNT", "0123");
    await link(boss, here, "ACCOUNT", "0123");
    assert.deepEqual(await search(north, "0123"), [here]);
    assert.equal((await search(boss, "0123")).length, 3);
  });

  it("finds cases by the exact reference and kind, and forgets a removed one", async () => {
    const id = await given();
    const added = (await link(officer(), id, "ACCOUNT", " Ab-1 ")).value;
    assert.equal(added.reference, "Ab-1");
    assert.equal(code(await link(officer(), id, "ACCOUNT", "Ab-1")), "link_exists");
    assert.equal(code(await link(officer(), id, "TRANSACTION", "4111 1111 1111 1111")), "link_reference_invalid");
    assert.deepEqual([await search(officer(), "Ab-1"), await search(officer(), "ab-1"), await search(officer(), "Ab"), await search(officer(), "Ab-1", "TRANSACTION")], [[id], [], [], []]);
    assert.deepEqual(await search(stranger(), "Ab-1"), []);
    await unlink(officer(), id, added.linkId);
    assert.deepEqual(await search(officer(), "Ab-1"), []);
    assert.doesNotMatch(JSON.stringify(await audits("case.link_added")), /Ab-1/);
  });

  // ── Who may see any of it ──────────────────────────────────────────────────

  it("answers a hidden case as a missing one everywhere, and a repeat after access has gone", async () => {
    await branches();
    const id = await given({ branch_code: "north" });
    const k = key();
    const made = (await task(manager("north"), id, {}, k)).value;
    const linked = (await link(manager("north"), id, "ACCOUNT", "1")).value;
    for (const who of [manager("south"), manager(), stranger()]) {
      for (const attempt of [
        task(who, id), finish(who, id, made.taskId), link(who, id, "ACCOUNT", "2"), unlink(who, id, linked.linkId),
        run(who, id, { type: "deadline", dueAt: soon(9), reason: "x" }, 0)
      ]) assert.equal(code(await attempt), "not_found");
      for (const read of ["listTasks", "listLinks", "listHistory"]) assert.equal(await cases[read](who, part(id)), null);
    }
    assert.equal(code(await task(manager("south"), id, {}, k)), "not_found");
    assert.deepEqual([await count("case_task"), await count("case_link")], [1, 1]);
  });

  it("records each opening of a restricted case's tasks, links and history", async () => {
    const id = await given({ restricted: true });
    for (const read of ["listTasks", "listLinks", "listHistory"]) {
      assert.notEqual(await cases[read](compliance(), part(id)), null);
      assert.equal(await cases[read](officer(), part(id)), null);
    }
    assert.deepEqual((await audits("case.restricted_access")).map((r) => `${r.metadata.part} ${r.outcome}`), [
      "tasks SUCCEEDED", "tasks DENIED", "links SUCCEEDED", "links DENIED", "history SUCCEEDED", "history DENIED"
    ]);
    assert.deepEqual(await history(compliance(), id), [], "openings are for the audit trail, not the history");
  });

  // ── History ────────────────────────────────────────────────────────────────

  it("tells the whole story newest first, page by page, and keeps how it was resolved after reopening", async () => {
    const { view: { state: { caseId: id } } } = await cases.create(officer(), T, { caseType: "ACCOUNT_QUERY", summary: "s" }, key());
    await cases.addComment(officer(), T, id, { body: "Called them" }, key());
    await cases.addEvidence(officer(), T, id, { documentReference: "D-1", title: "Letter" }, key());
    await run(officer(), id, { type: "priority", priority: "HIGH" }, 0);
    await run(officer(), id, { type: "transition", targetStatus: "RESOLVED", note: "Refunded" }, 1);
    await run(manager(), id, { type: "transition", targetStatus: "CLOSED" }, 2);
    await run(manager(), id, { type: "transition", targetStatus: "IN_PROGRESS", reason: "Not refunded" }, 3);
    const story = await history(officer(), id);
    assert.deepEqual(story.map((e) => [e.action, e.actorSubject, e.text ?? e.about]), [
      ["case.reopened", "manager", "Not refunded"], ["case.closed", "manager", null], ["case.resolved", "officer", "Refunded"],
      ["case.priority_changed", "officer", null], ["case.evidence_added", "officer", "Letter"], ["case.comment_added", "officer", "Called them"],
      ["case.created", "officer", null]
    ]);
    assert.deepEqual([story[3].before.priority, story[3].after.priority], ["NORMAL", "HIGH"]);

    // Everything at one moment still pages without gaps or repeats.
    const paged = [];
    for (let cursor = null; ;) {
      const page = await cases.listHistory(officer(), part(id, 2, cursor));
      paged.push(...page.items.map((e) => e.entryId));
      if ((cursor = page.nextCursor) === null) break;
    }
    assert.deepEqual(paged, story.map((e) => e.entryId));
  });

  it("pages tasks and links without gaps or repeats when many were added at one moment", async () => {
    const id = await given();
    const by = `(SELECT id FROM staff_user WHERE external_subject = 'officer')`;
    await pool.query(`INSERT INTO case_task (id, tenant_id, case_id, title, required, created_by, created_at)
      SELECT gen_random_uuid(), $1, $2, 't', false, ${by}, '2027-01-01' FROM generate_series(1, 7)`, [T, id]);
    await pool.query(`INSERT INTO case_link (id, tenant_id, case_id, linked_type, reference, added_by, added_at)
      SELECT gen_random_uuid(), $1, $2, 'ACCOUNT', g::text, ${by}, '2027-01-01' FROM generate_series(1, 7) g`, [T, id]);
    for (const read of ["listTasks", "listLinks"]) {
      const seen = new Set();
      let pages = 0;
      for (let cursor = null; ; pages += 1) {
        const page = await cases[read](officer(), part(id, 3, cursor));
        page.items.forEach((item) => seen.add(item.taskId ?? item.linkId));
        if ((cursor = page.nextCursor) === null) break;
      }
      assert.deepEqual([seen.size, pages], [7, 2]);
    }
  });

  // ── Requests, and what the database refuses ────────────────────────────────

  it("opens a case about a request only when it is free and the person can see it", async () => {
    const request = async (branch = null) => {
      const id = randomUUID();
      await pool.query(
        `INSERT INTO operational_request (id, tenant_id, request_type, status, created_by, branch_reference)
         VALUES ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', (SELECT id FROM staff_user WHERE external_subject = 'officer'), $3)`, [id, T, branch]);
      return id;
    };
    const about = (who, requestId) => cases.create(who, T, { caseType: "ACCOUNT_QUERY", summary: "s", requestId }, key());
    const free = await request();
    const first = await about(officer(), free);
    assert.deepEqual(first.view.linkedRequestIds, [free]);
    assert.equal(code(await about(officer(), free)), "request_already_linked");
    const { rows } = await pool.query(`SELECT case_id FROM operational_request WHERE id = $1`, [free]);
    assert.equal(rows[0].case_id, first.view.state.caseId, "the first case keeps it");
    const south = await request("south");
    assert.equal(code(await about(officer("north"), south)), "link_target_not_found");
    const wanted = await request();
    const both = await Promise.all([about(officer(), wanted), about(colleague(), wanted)]);
    assert.deepEqual(both.map(code).sort(), ["ok", "request_already_linked"]);
    assert.equal(await count("case_record"), 2, "a refused one leaves no case");
  });

  it("keeps tasks and links: no deleting, rewriting, or crossing institutions", async () => {
    const id = await given();
    const made = (await task(officer(), id)).value;
    const linked = (await link(officer(), id, "ACCOUNT", "1")).value;
    for (const table of ["case_task", "case_link"]) {
      await assert.rejects(pool.query(`DELETE FROM ${table}`), /cannot be changed this way/);
      await assert.rejects(pool.query(`TRUNCATE ${table}`), /cannot be changed this way/);
    }
    await assert.rejects(pool.query(`UPDATE case_task SET title = 'x'`), /only be finished, once/);
    await assert.rejects(pool.query(`UPDATE case_link SET reference = 'x'`), /only be removed, once/);
    await finish(officer(), id, made.taskId);
    await unlink(officer(), id, linked.linkId);
    await assert.rejects(pool.query(`UPDATE case_task SET status = 'OPEN', finished_at = NULL, finished_by = NULL`), /only be finished, once/);
    await assert.rejects(pool.query(`UPDATE case_link SET removed_at = NULL, removed_by = NULL`), /only be removed, once/);
    await assert.rejects(pool.query(
      `INSERT INTO case_task (id, tenant_id, case_id, title, required, created_by, created_at)
       VALUES (gen_random_uuid(), $1, $2, 't', false, (SELECT id FROM staff_user WHERE external_subject = 'foreigner'), now())`, [OTHER, id]), /foreign key/);
  });
});
