// Complaints, closing rules and the summary (W5.4), against a real PostgreSQL.
// Rules: docs/11-Build-Packs/case-management/r1/state-machine.md
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { createCaseListStore } from "../../apps/api/src/persistence/case-list-store.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const LISTS = { COMPLAINT_CATEGORY: "FEES", CHANNEL: "PHONE", RESOLUTION_CATEGORY: "UPHELD", CONTACT_METHOD: "LETTER" };

const staff = (subject, role, branchIds = []) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`])
});
const officer = (...b) => staff("officer", "operations_officer", b);
const manager = (...b) => staff("manager", "operations_manager", b);
const second = (...b) => staff("second", "operations_manager", b);
const admin = () => staff("admin", "platform_administrator");
const compliance = () => staff("compliance", "compliance_officer");

describe("complaints, closing rules and summary (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_case_complaints_test";
  let pool, cases;
  let n = 0;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "outbox_event, audit_event, idempotency_record, case_evidence, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const name of ["officer", "manager", "second", "admin", "compliance"]) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, $3, $3)`, [randomUUID(), T, name]);
    }
    for (const [list, code] of Object.entries(LISTS)) {
      await pool.query(`INSERT INTO case_code (tenant_id, list, code, label) VALUES ($1, $2, $3, $3), ($1, $2, 'OLD', 'Old')`, [T, list, code]);
    }
    await pool.query(`UPDATE case_code SET status = 'RETIRED' WHERE code = 'OLD'`);
    cases = createCaseService(pool);
  });

  const type = (code, columns = {}) => {
    const row = { tenant_id: T, code, label: code, kind: "STANDARD", restricted: false, ...columns };
    const names = Object.keys(row);
    return pool.query(`INSERT INTO case_type (${names.join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
  };
  const complaintType = (columns = {}) => type("GRIEVANCE", { kind: "COMPLAINT", ...columns });
  const key = (at = new Date().toISOString()) => { const id = `key-${n++}-abcdefgh`; return { key: id, operation: "case.any", fingerprint: id, at, correlationId: null }; };
  const words = (more = {}) => ({ category: "FEES", channel: "PHONE", receivedAt: ago(10), statement: "Private customer words", ...more });
  const open = (who, caseType, more = {}, at = undefined) => cases.create(who, T, { caseType, summary: "s", ...more }, key(at));
  const complain = async (more = {}) => (await open(officer(), "GRIEVANCE", { complaint: words(more) })).view.state.caseId;
  const code = (r) => (r.ok ? "ok" : r.error.field === undefined ? r.error.code : `${r.error.code}:${r.error.field}`);
  const blocked = (r) => r.error?.blockers?.map((b) => b.code);
  const look = (id, who = admin()) => cases.get(who, T, id);
  const run = async (who, id, command, at = new Date().toISOString()) =>
    cases.command(who, T, id, { type: "transition", actor: who.subject, at, expectedVersion: (await look(id)).state.version, ...command }, key());
  const resolve = (who, id, more = { resolutionCategory: "UPHELD" }, at = undefined) => run(who, id, { targetStatus: "RESOLVED", note: "Private note", ...more }, at);
  const close = (who, id, more = {}) => run(who, id, { targetStatus: "CLOSED", ...more });
  const again = (who, id, reason = "Private reason") => run(who, id, { targetStatus: "IN_PROGRESS", ...(reason === null ? {} : { reason }) });
  const contact = (who, id, kind = "FINAL_ANSWER", more = {}, k = key()) =>
    cases.recordContact(who, T, id, { kind, method: "LETTER", contactedAt: ago(1), note: "Private answer", ...more }, k);
  const contacts = async (id, who = admin()) => (await cases.listContacts(who, { tenantId: T, caseId: id, limit: 50, cursor: null }))?.items;
  const count = async (table, where = "true") => (await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`)).rows[0].n;

  // ── Lists ──────────────────────────────────────────────────────────────────

  it("allows a complaint type only while all four lists have an entry, always with a second person", async () => {
    await pool.query(`UPDATE case_code SET status = 'RETIRED' WHERE list = 'CHANNEL'`);
    await assert.rejects(complaintType(), /load complaint categories/);
    await complaintType({ status: "RETIRED" });
    await assert.rejects(pool.query(`UPDATE case_type SET status = 'ACTIVE'`), /load complaint categories/);
    await pool.query(`UPDATE case_code SET status = 'ACTIVE' WHERE list = 'CHANNEL' AND code = 'PHONE'`);
    await pool.query(`UPDATE case_type SET status = 'ACTIVE'`);
    await assert.rejects(pool.query(`UPDATE case_code SET status = 'RETIRED' WHERE list = 'CHANNEL'`), /last active code/);
    await assert.rejects(pool.query(`UPDATE case_code SET code = 'NEW' WHERE code = 'FEES'`), /cannot be renamed/);
    await assert.rejects(pool.query(`DELETE FROM case_code`), /append-only|not allowed|reject|cannot/i);
    await assert.rejects(type("XX", { kind: "COMPLAINT", second_person_closes: false }), /case_type_complaint_second_person/);
    await assert.rejects(type("XX", { acknowledge_hours: 4 }), /case_type_acknowledgement_check/);
    const lists = createCaseListStore(pool);
    assert.deepEqual((await lists.codes(T)).COMPLAINT_CATEGORY, [{ code: "FEES", label: "FEES" }], "retired ones are left out");
    assert.deepEqual(await lists.codes(OTHER), { COMPLAINT_CATEGORY: [], CHANNEL: [], RESOLUTION_CATEGORY: [], CONTACT_METHOD: [] });
  });

  // ── Opening ────────────────────────────────────────────────────────────────

  it("opens a complaint with the customer's words, and starts both clocks when it arrived", async () => {
    await complaintType({ due_hours: 48, acknowledge_hours: 12 });
    const receivedAt = ago(10);
    const { view } = await open(officer(), "GRIEVANCE", { complaint: words({ receivedAt }) });
    const after = (hours) => new Date(Date.parse(receivedAt) + hours * HOUR).toISOString();
    assert.deepEqual(view.complaint, {
      category: "FEES", channel: "PHONE", receivedAt, statement: "Private customer words",
      acknowledgeDueAt: after(12), resolutionCategory: null, noAnswerReason: null
    });
    assert.deepEqual([view.state.kind, view.state.slaDueAt, view.state.secondPersonCloses], ["COMPLAINT", after(48), true]);
    assert.doesNotMatch(JSON.stringify((await pool.query(`SELECT * FROM audit_event`)).rows), /Private/);
    assert.doesNotMatch(JSON.stringify((await pool.query(`SELECT * FROM outbox_event`)).rows), /Private/);
    const list = (await cases.list(officer(), { tenantId: T, limit: 50, cursor: null })).cases;
    assert.deepEqual([list[0].complaint, list[0].closingBlockers], [undefined, undefined]);
  });

  it("refuses a complaint with anything missing or wrong, and leaves nothing behind", async () => {
    await complaintType();
    await type("PLAIN");
    const tried = async (caseType, complaint) => code(await open(officer(), caseType, complaint === undefined ? {} : { complaint }));
    assert.equal(await tried("GRIEVANCE"), "field_invalid:complaint");
    assert.equal(await tried("PLAIN", words()), "field_invalid:complaint");
    for (const [field, value] of [
      ["category", "OLD"], ["category", "PHONE"], ["channel", "NONE"], ["receivedAt", ago(-1)], ["statement", "  "], ["statement", "x".repeat(4001)]
    ]) {
      const name = field === "receivedAt" ? "received_at" : field;
      assert.equal(await tried("GRIEVANCE", words({ [field]: value })), `field_invalid:complaint.${name}`);
    }
    assert.deepEqual([await count("case_record"), await count("audit_event"), await count("outbox_event")], [0, 0, 0]);
    const now = new Date().toISOString();
    assert.equal(code(await open(officer(), "GRIEVANCE", { complaint: words({ receivedAt: now }) }, now)), "ok", "received this very moment");
  });

  it("never lets anyone change what the customer said, or a recorded contact", async () => {
    await complaintType();
    const id = await complain();
    await contact(officer(), id);
    for (const change of ["statement = 'x'", "received_at = now()", "category = 'X'"]) {
      await assert.rejects(pool.query(`UPDATE case_complaint SET ${change}`), /cannot be changed/);
    }
    for (const sql of ["UPDATE case_contact SET note = 'x'", "DELETE FROM case_contact", "DELETE FROM case_complaint", "TRUNCATE case_contact"]) {
      await assert.rejects(pool.query(sql), sql);
    }
  });

  // ── Contact ────────────────────────────────────────────────────────────────

  it("records contact once, by someone who may, at a believable time", async () => {
    await complaintType();
    const receivedAt = ago(10);
    const id = await complain({ receivedAt });
    const k = key();
    const first = await contact(officer(), id, "ACKNOWLEDGEMENT", {}, k);
    const repeat = await contact(officer(), id, "ACKNOWLEDGEMENT", {}, k);
    assert.deepEqual([first.ok, repeat.replayed, repeat.value], [true, true, first.value]);
    assert.equal(code(await contact(officer(), id, "FINAL_ANSWER", { contactedAt: receivedAt })), "ok", "at the moment it arrived");
    assert.equal(code(await contact(compliance(), id)), "missing_permission");
    assert.equal(code(await contact({ ...manager(), tenantId: OTHER }, id)), "not_found");
    for (const [more, field] of [
      [{ contactedAt: ago(-1) }, "contacted_at"], [{ contactedAt: new Date(Date.parse(receivedAt) - 1).toISOString() }, "contacted_at"],
      [{ method: "OLD" }, "method"], [{ note: " " }, "note"]
    ]) assert.equal(code(await contact(officer(), id, "FINAL_ANSWER", more)), `field_invalid:${field}`);
    assert.deepEqual((await contacts(id)).map((c) => c.kind), ["ACKNOWLEDGEMENT", "FINAL_ANSWER"]);
    assert.equal(await contacts(id, { ...manager(), tenantId: OTHER }), undefined);

    await type("PLAIN");
    const plain = (await open(officer(), "PLAIN")).view.state.caseId;
    assert.equal(code(await contact(officer(), plain)), "not_a_complaint");
    const [told] = (await cases.listHistory(officer(), { tenantId: T, caseId: id, limit: 1, cursor: null })).items;
    assert.deepEqual([told.action, told.text], ["case.final_answer_recorded", "Private answer"]);
    assert.doesNotMatch(JSON.stringify((await pool.query(`SELECT * FROM audit_event`)).rows), /Private/);
  });

  // ── Closing ────────────────────────────────────────────────────────────────

  it("names every unmet closing rule at once, changes nothing, and closes when all are met", async () => {
    await complaintType({ acknowledgement_required: true, evidence_required: true });
    const id = await complain();
    const { value: task } = await cases.addTask(officer(), T, id, { title: "Check", required: true }, key());
    assert.equal(code(await resolve(manager(), id, {})), "field_invalid:resolution_category");
    assert.equal(code(await resolve(manager(), id, { resolutionCategory: "OLD" })), "field_invalid:resolution_category");
    assert.equal(code(await resolve(manager(), id)), "ok");

    const before = [await count("audit_event"), await count("outbox_event")];
    const all = ["REQUIRED_TASK_OPEN", "EVIDENCE_MISSING", "ACKNOWLEDGEMENT_MISSING", "FINAL_ANSWER_MISSING"];
    assert.deepEqual(blocked(await close(manager(), id)), [...all, "SECOND_PERSON_NEEDED"]);
    assert.deepEqual(blocked(await close(second(), id)), all);
    assert.deepEqual((await look(id, manager())).closingBlockers.map((b) => b.code), [...all, "SECOND_PERSON_NEEDED"]);
    assert.deepEqual([(await look(id)).state.status, await count("audit_event"), await count("outbox_event")], ["RESOLVED", ...before]);

    await cases.finishTask(officer(), T, id, task.taskId, { outcome: "DONE" }, key());
    await cases.addEvidence(officer(), T, id, { documentReference: "D-1", title: "Letter" }, key());
    await contact(officer(), id, "ACKNOWLEDGEMENT");
    assert.deepEqual(blocked(await close(second(), id)), ["FINAL_ANSWER_MISSING"]);
    await contact(officer(), id);
    assert.deepEqual(blocked(await close(manager(), id)), ["SECOND_PERSON_NEEDED"]);
    assert.equal(code(await close(second(), id, { noAnswerReason: "x" })), "field_invalid:no_answer_reason");
    const { view } = await close(second(), id);
    assert.deepEqual([view.state.status, view.closingBlockers, view.complaint.resolutionCategory], ["CLOSED", [], "UPHELD"]);
    assert.equal(code(await contact(officer(), id)), "case_closed");
  });

  it("refuses the resolver even as administrator, and when it is not known who resolved it", async () => {
    await complaintType();
    const id = await complain();
    await contact(officer(), id);
    await resolve(admin(), id);
    assert.deepEqual(blocked(await close(admin(), id)), ["SECOND_PERSON_NEEDED"]);
    await pool.query(`UPDATE case_record SET resolved_by = NULL`);
    assert.deepEqual(blocked(await close(second(), id)), ["SECOND_PERSON_NEEDED"]);
    await again(second(), id);
    await resolve(second(), id);
    assert.deepEqual(blocked(await close(second(), id)), ["SECOND_PERSON_NEEDED"]);
    assert.equal(code(await close(admin(), id)), "ok");
  });

  it("asks other types only for what they chose, and older cases for nothing new", async () => {
    await type("DEFAULT");
    await type("LOOSE", { second_person_closes: false });
    for (const [caseType, expected] of [["DEFAULT", ["SECOND_PERSON_NEEDED"]], ["LOOSE", undefined]]) {
      const id = (await open(officer(), caseType)).view.state.caseId;
      await resolve(manager(), id, {});
      assert.deepEqual(blocked(await close(manager(), id)), expected, caseType);
    }
    // The copy counts, not the policy as it is now.
    const kept = (await open(officer(), "LOOSE")).view.state.caseId;
    await pool.query(`UPDATE case_type SET second_person_closes = true`);
    await resolve(manager(), kept, {});
    assert.equal(code(await close(manager(), kept)), "ok");

    const old = randomUUID();
    await pool.query(`INSERT INTO case_record (id, tenant_id, case_type, summary, status, resolved_at, opened_by)
      SELECT $1, $2, 'DEFAULT', 's', 'RESOLVED', now(), id FROM staff_user WHERE external_subject = 'officer'`, [old, T]);
    assert.equal(code(await close(manager(), old)), "ok");
  });

  it("needs a reason to go back, and a new answer after reopening", async () => {
    await complaintType({ acknowledgement_required: true });
    const id = await complain();
    await contact(officer(), id, "ACKNOWLEDGEMENT");
    await contact(officer(), id);
    await resolve(manager(), id);
    assert.equal(code(await again(manager(), id, null)), "reason_required");
    assert.equal((await again(manager(), id)).view.complaint.resolutionCategory, null);
    await resolve(manager(), id);
    assert.equal(code(await close(second(), id)), "ok", "being sent back does not undo the answer");

    assert.equal(code(await again(manager(), id, " ")), "reason_required");
    assert.equal(code(await again(officer(), id)), "missing_permission");
    const { state } = (await again(manager(), id)).view;
    assert.deepEqual([state.reopenCount, state.resolvedBySubject, state.resolvedAt], [1, "manager", null]);
    await resolve(manager(), id);
    assert.deepEqual(blocked(await close(second(), id)), ["FINAL_ANSWER_MISSING"], "the first acknowledgement still counts");
    const done = await close(second(), id, { noAnswerReason: "Private: could not be reached" });
    assert.equal(done.view.complaint.noAnswerReason, "Private: could not be reached");
    assert.equal((await again(manager(), id)).view.complaint.noAnswerReason, null);

    const story = (await cases.listHistory(officer(), { tenantId: T, caseId: id, limit: 50, cursor: null })).items;
    assert.deepEqual(story.filter((e) => ["case.closed", "case.reopened"].includes(e.action)).map((e) => [e.action, e.text]), [
      ["case.reopened", "Private reason"], ["case.closed", "Private: could not be reached"], ["case.reopened", "Private reason"], ["case.closed", null]
    ]);
    assert.equal(story.find((e) => e.action === "case.resolved").after.resolution_category, "UPHELD");
    const { rows } = await pool.query(`SELECT purpose FROM case_comment ORDER BY created_at, id`);
    assert.deepEqual(rows.map((r) => r.purpose).sort(), ["NO_ANSWER", "REOPENED", "REOPENED", "RESOLVED", "RESOLVED", "RESOLVED", "SENT_BACK"]);
    assert.doesNotMatch(JSON.stringify((await pool.query(`SELECT * FROM audit_event`)).rows), /Private/);
  });

  // ── At the same moment ─────────────────────────────────────────────────────

  it("waits for a task being added, and then refuses to close", async () => {
    await type("LOOSE", { second_person_closes: false });
    const id = (await open(officer(), "LOOSE")).view.state.caseId;
    await resolve(manager(), id, {});
    const other = await pool.connect();
    try {
      await other.query("BEGIN");
      await other.query(`SELECT 1 FROM case_record WHERE id = $1 FOR NO KEY UPDATE`, [id]);
      let settled = false;
      const closing = close(manager(), id).then((r) => { settled = true; return r; });
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(settled, false);
      await other.query(`INSERT INTO case_task (id, tenant_id, case_id, title, required, created_by, created_at)
        SELECT gen_random_uuid(), $1, $2, 't', true, id, now() FROM staff_user WHERE external_subject = 'officer'`, [T, id]);
      await other.query("COMMIT");
      assert.deepEqual(blocked(await closing), ["REQUIRED_TASK_OPEN"]);
    } finally {
      await other.query("ROLLBACK").catch(() => {});
      other.release();
    }
  });

  it("closes once when two people try, and takes no contact after that", async () => {
    await complaintType();
    for (let i = 0; i < 8; i += 1) {
      const id = await complain();
      await contact(officer(), id);
      await resolve(officer(), id);
      const [a, b, late] = await Promise.all([close(manager(), id), close(second(), id), contact(officer(), id)]);
      assert.deepEqual([code(a), code(b)].filter((c) => c === "ok"), ["ok"]);
      assert.ok(["ok", "case_closed"].includes(code(late)));
      assert.equal(await count("audit_event", `action = 'case.closed' AND resource_id = '${id}'`), 1);
      assert.equal((await contacts(id)).length, code(late) === "ok" ? 2 : 1);
    }
  });

  // ── Summary ────────────────────────────────────────────────────────────────

  it("counts exactly the cases the caller can see", async () => {
    await pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, 'north', 'North'), ($1, 'south', 'South')`, [T]);
    const at = (hour) => new Date(Date.UTC(2026, 0, 10, hour));
    const given = async (columns) => {
      const row = { id: randomUUID(), tenant_id: T, case_type: "FEE", summary: "s", status: "NEW", branch_code: "north", opened_at: at(0), ...columns };
      if (row.sla_due_at) row.first_due_at ??= row.sla_due_at;
      const names = Object.keys(row);
      await pool.query(`INSERT INTO case_record (${names.join(", ")}, opened_by) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")},
        (SELECT id FROM staff_user WHERE external_subject = 'officer'))`, Object.values(row));
      return row.id;
    };
    const done = (hour, more = {}) => ({ status: "RESOLVED", resolved_at: at(hour), first_resolved_at: at(hour), ...more });
    await given({ sla_due_at: at(1) });
    await given({ case_type: "CARD", status: "PENDING_EXTERNAL_INPUT", sla_due_at: at(1), pause_allowed: true, paused_at: at(0), opened_at: new Date() });
    await given(done(4, { sla_due_at: at(4) }));
    await given(done(6, { sla_due_at: at(9), first_due_at: at(5) }));
    await given(done(2));
    await given({ status: "RESOLVED", resolved_at: at(3) });
    await given(done(5, { branch_code: "south" }));
    await given({ restricted: true });
    await given({ opened_at: at(24) });
    await given(done(24, { opened_at: at(-1) }));
    const reopened = await given({ status: "CLOSED", resolved_at: at(-50), closed_at: at(-50), first_resolved_at: at(-50), opened_at: at(-60) });
    await pool.query(`INSERT INTO case_comment (id, tenant_id, case_id, author_id, visibility, purpose, body, created_at)
      SELECT gen_random_uuid(), $1, $2, id, 'INTERNAL', 'REOPENED', 'x', t FROM staff_user, unnest($3::timestamptz[]) t WHERE external_subject = 'officer'`, [T, reopened, [at(0), at(23), at(24)]]);

    const summary = (who) => cases.summary(who, { tenantId: T, from: at(0).toISOString(), to: at(24).toISOString() });
    const s = await summary(officer("north"));
    const contract = JSON.parse(readFileSync(new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url), "utf8")).components.schemas.CaseSummary;
    for (const part of ["open", "period", "complaints"]) assert.deepEqual(Object.keys(s[part]).sort(), Object.keys(contract.properties[part].properties).sort(), part);
    assert.deepEqual(s.open, {
      total: 3, late: 1, by_status: [{ code: "NEW", count: 2 }, { code: "PENDING_EXTERNAL_INPUT", count: 1 }],
      by_type: [{ code: "FEE", count: 2 }, { code: "CARD", count: 1 }], by_branch: [{ code: "north", count: 3 }],
      by_team: [{ code: null, count: 3 }], by_age: { "0_24h": 1, "1_7d": 0, "7d_plus": 2 }
    });
    assert.deepEqual(s.period, {
      opened: 5, resolved: 3, resolved_with_deadline: 2, resolved_on_time: 1, resolved_by_first_deadline: 0,
      median_hours_to_resolve: 4, resolved_not_known: 1, reopened: 2
    });
    assert.equal((await summary(manager("north"))).open.total, 4, "a manager sees the restricted one");
    assert.equal((await summary(manager("north", "south"))).period.resolved, 4);
    const none = await summary(officer());
    assert.deepEqual([none.open.total, none.period.opened, none.period.reopened, none.period.median_hours_to_resolve], [0, 0, 0, null]);
    assert.equal((await summary({ ...manager("north"), tenantId: OTHER })).open.total, 0);
    await assert.rejects(cases.summary(manager("north"), { tenantId: T, from: at(0).toISOString(), to: at(0).toISOString() }), RangeError);
    await assert.rejects(cases.summary(manager("north"), { tenantId: T, from: at(0).toISOString(), to: at(24 * 367).toISOString() }), RangeError);
  });

  it("puts each complaint in one place for each promise, whatever became of it", async () => {
    await complaintType({ due_hours: 20, acknowledge_hours: 5 });
    const told = async (receivedHoursAgo, contactsAgo) => {
      const id = await complain({ receivedAt: ago(receivedHoursAgo) });
      for (const [kind, hours] of contactsAgo) assert.equal(code(await contact(officer(), id, kind, { contactedAt: ago(hours) })), "ok");
      return id;
    };
    await told(10, [["ACKNOWLEDGEMENT", 6]]);                          // told in time, answer waiting
    await told(10, []);                                                // acknowledgement missed, answer waiting
    await told(30, [["ACKNOWLEDGEMENT", 24], ["FINAL_ANSWER", 11]]);   // both late or not: 6 h, 19 h
    await told(30, [["FINAL_ANSWER", 9]]);                             // answered after 21 h
    const closed = await told(4, []);
    await resolve(manager(), closed);
    await close(second(), closed, { noAnswerReason: "Gone" });
    const s = (await cases.summary(officer(), { tenantId: T, from: ago(1), to: ago(-1) })).complaints;
    assert.deepEqual(s, {
      total: 5, by_category: [{ code: "FEES", count: 5 }],
      acknowledged: { on_time: 1, late: 3, waiting: 0, not_given: 1, no_deadline: 0 },
      answered: { on_time: 1, late: 1, waiting: 2, not_given: 1, no_deadline: 0 }
    });
  });
});
