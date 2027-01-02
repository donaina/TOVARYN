// Contacts, planned contacts and the timeline (W5, CRM step 3), against a real PostgreSQL.
// Rules: docs/11-Build-Packs/crm/r1/permissions.md, state-machine.md and data.md
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { createCrmService } from "../../apps/api/src/persistence/crm-store.ts";
import { createDocumentAccess } from "../../apps/api/src/persistence/document-access.ts";
import { createRequestCommandService } from "../../apps/api/src/persistence/request-command-service.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const C = "42";
const HOUR = 3_600_000;
const at = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

const staff = (subject, role, branchIds, extra = []) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: [...permissionsFromRoles([`staff.${role}`]), ...extra]
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const colleague = (...branches) => staff("colleague", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const everywhere = (who) => ({ ...who, permissions: [...who.permissions, "crm.all_branches"] });
const without = (who, ...gone) => ({ ...who, permissions: who.permissions.filter((p) => !gone.includes(p)) });

describe("contacts, planned contacts and the timeline (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_crm_contacts_test";
  let pool, crm, core, documents;
  let n = 0;

  const serviceOn = (sourceSystem) => createCrmService({
    pool, sourceSystem, documents,
    customerInCore: async (_tenantId, id) => { core.asked.push(id); return core.answer(id); }
  });

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "crm_planned_contact, crm_contact, crm_note, crm_assignment, crm_customer, crm_code, document_link, document_version, document, document_type, workflow_approval, workflow_task, operation, outbox_event, audit_event, idempotency_record, operational_request, workflow_instance, case_record, staff_user, branch, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const [tenant, person, status] of [[T, "officer", "ACTIVE"], [T, "colleague", "ACTIVE"], [T, "manager", "ACTIVE"], [T, "left", "DISABLED"], [OTHER, "foreigner", "ACTIVE"]]) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name, status) VALUES ($1, $2, $3, $3, $4)`, [randomUUID(), tenant, person, status]);
    }
    await pool.query(`INSERT INTO crm_code (tenant_id, list, code, label, status) VALUES ($1, 'CONTACT_METHOD', 'PHONE', 'Phone', 'ACTIVE'),
      ($1, 'CONTACT_METHOD', 'VISIT', 'Visit', 'ACTIVE'), ($1, 'CONTACT_METHOD', 'FAX', 'Fax', 'RETIRED'), ($2, 'CONTACT_METHOD', 'PIGEON', 'Pigeon', 'ACTIVE')`, [T, OTHER]);
    core = { asked: [], answer: (id) => ({ name: `Customer ${id}`, asOf: "2027-01-01T09:00:00.000Z" }) };
    documents = createDocumentAccess(pool, async (_tenantId, id) => { core.asked.push(id); return core.answer(id) !== null; });
    crm = serviceOn("core-a");
  });

  const loadBranches = async (...codes) => {
    for (const code of codes) await pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, $2, initcap($2))`, [T, code]);
  };
  const key = (when = new Date().toISOString(), id = `key-${n++}-abcdefgh`) => ({ key: id, operation: "crm.any", fingerprint: id, at: when, correlationId: "corr-1" });
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const value = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;

  const CONTACT = { method: "PHONE", direction: "INCOMING", text: "Asked about a loan", branchCode: null };
  const record = (who, more = {}, k = key(), customer = C) => crm.recordContact(who, T, customer, { ...CONTACT, contactedAt: at(-1), ...more }, k);
  const contacts = async (who, page = {}) => value(await crm.listContacts(who, T, C, { limit: 100, cursor: null, ...page }));
  const withdraw = (who, id, k = key()) => crm.withdrawContact(who, T, id, "Wrong customer", k);

  const PLAN = { assigneeSubject: "officer", method: "PHONE", purpose: "Call back about the loan", place: null, branchCode: null };
  const plan = (who, more = {}, k = key(), customer = C) => crm.planContact(who, T, customer, { ...PLAN, dueAt: at(24), ...more }, k);
  const ALL = { mine: false, customerNumber: null, status: null, from: null, to: null, limit: 100, cursor: null };
  const planned = async (who, more = {}) => value(await crm.listPlannedContacts(who, T, { ...ALL, ...more })).planned;
  const change = (who, id, more, k = key()) => crm.changePlannedContact(who, T, id, { dueAt: null, assigneeSubject: null, expectedVersion: 1, ...more }, k);
  const finish = (who, id, more = {}, k = key()) => crm.finishPlannedContact(who, T, id, { outcome: "DONE", text: "Agreed a visit", contactedAt: null, expectedVersion: 1, ...more }, k);

  const EVERYTHING = { type: null, from: null, to: null, actorSubject: null, limit: 100, cursor: null };
  const timeline = async (who, more = {}, customer = C) => value(await crm.timeline(who, T, customer, { ...EVERYTHING, ...more }));
  const names = (page) => page.entries.map((e) => `${e.type} ${e.event}`);

  // ── Contacts ───────────────────────────────────────────────────────────────

  it("records what staff say happened, and keeps the words out of the audit trail", async () => {
    await loadBranches("north");
    const when = at(-2);
    const made = value(await record(officer("north"), { contactedAt: when, text: "  Asked about a loan \n" }));
    assert.deepEqual({ ...made, contactId: "id", createdAt: "now" }, {
      contactId: "id", customerNumber: C, method: "PHONE", direction: "INCOMING", contactedAt: when, text: "Asked about a loan", branchCode: "north",
      authorSubject: "officer", createdAt: "now", withdrawnBySubject: null, withdrawnAt: null, withdrawReason: null
    });
    assert.deepEqual((await contacts(officer("north"))).contacts, [made]);
    const [row] = await audits("crm.contact_recorded");
    assert.deepEqual([row.resource_type, row.resource_id, row.metadata], ["CRM_CONTACT", made.contactId, { customer_id: C }]);
    assert.doesNotMatch(JSON.stringify(row), /loan|PHONE/);
  });

  it("refuses a wrong method, time or text, and saves nothing", async () => {
    for (const [more, expected, field] of [
      [{ method: "FAX" }, "crm_code_unknown", "method"], [{ method: "PIGEON" }, "crm_code_unknown", "method"], [{ contactedAt: at(0.1) }, "crm_time_invalid", "contacted_at"],
      [{ text: " \n" }, "crm_text_invalid", "text"], [{ text: "x".repeat(4001) }, "crm_text_invalid", "text"], [{ branchCode: "north" }, "crm_branch_not_allowed", undefined]
    ]) {
      const got = await record(officer(), more);
      assert.deepEqual([code(got), got.error.field], [expected, field], JSON.stringify(more).slice(0, 80));
    }
    await pool.query(`UPDATE crm_code SET status = 'RETIRED' WHERE list = 'CONTACT_METHOD'`);
    assert.equal(code(await record(officer())), "crm_code_unknown", "without a list nothing can be recorded");
    assert.equal(code(await plan(officer())), "crm_code_unknown");
    for (const table of ["crm_contact", "crm_planned_contact", "crm_customer", "idempotency_record", "audit_event"]) assert.equal(await count(table), 0, table);
  });

  it("asks the core banking system before the first record only", async () => {
    for (const write of [record, plan]) {
      core.answer = () => null;
      assert.equal(code(await write(officer())), "crm_customer_unknown");
      core.answer = () => { throw new Error("timeout"); };
      assert.equal(code(await write(officer())), "crm_customer_unchecked");
    }
    assert.equal(await count("crm_customer"), 0);
    core.answer = (id) => ({ name: id, asOf: "2027-01-01T09:00:00.000Z" });
    value(await record(officer()));
    core.answer = () => { throw new Error("down"); };
    for (const write of [record, plan]) assert.equal(code(await write(officer())), "ok");
  });

  it("shows contacts and plans to the branch that wrote them and the one that looks after the customer", async () => {
    await loadBranches("north", "south");
    const contact = value(await record(officer("north")));
    const made = value(await plan(officer("north")));
    const open = async (who) => [
      (await contacts(who)).contacts.length, (await planned(who)).length, (await planned(who, { mine: true })).length, (await timeline(who)).entries.length,
      code(await withdraw(who, contact.contactId)), code(await change(who, made.plannedContactId, { dueAt: at(48), expectedVersion: 9 })),
      code(await finish(who, made.plannedContactId, { expectedVersion: 9 }))
    ];
    const hidden = [0, 0, 0, 0, "crm_contact_not_found", "crm_contact_not_found", "crm_contact_not_found"];
    const seen = [1, 1, 0, 1, "crm_permission", "version_conflict", "version_conflict"];
    assert.deepEqual(await open(colleague("south")), hidden);
    assert.deepEqual(await open(colleague()), hidden, "no branch on the profile");
    assert.deepEqual(await open({ ...colleague(), permissions: [...colleague().permissions, "case.all_branches"] }), hidden, "every branch of cases is another thing");
    assert.deepEqual(await open(colleague("north")), seen);
    assert.deepEqual(await open(everywhere(colleague())), seen);
    await pool.query(`UPDATE crm_customer SET branch_code = 'south'`);
    assert.deepEqual(await open(colleague("south")), seen, "the branch that looks after them");
    assert.equal((await planned(officer(), { mine: true })).length, 0, "being asked to make it opens nothing by itself");
  });

  it("needs each permission, in the caller's institution", async () => {
    const contact = value(await record(officer()));
    const made = value(await plan(officer()));
    const reads = (who) => [
      crm.listContacts(who, T, C, { limit: 1, cursor: null }), crm.listPlannedContacts(who, T, ALL), crm.timeline(who, T, C, EVERYTHING)
    ];
    const writes = (who) => [
      record(who), plan(who), change(who, made.plannedContactId, { dueAt: at(48) }), finish(who, made.plannedContactId), withdraw(who, contact.contactId)
    ];
    for (const who of [without(officer(), "crm.view"), without(officer(), "customer.read"), { ...officer(), tenantId: OTHER }, staff("c", "compliance_officer", [])]) {
      for (const got of await Promise.all([...reads(who), ...writes(who)])) assert.equal(code(got), "crm_permission");
    }
    for (const got of await Promise.all(writes(without(officer(), "crm.record")))) assert.equal(code(got), "crm_permission");
    for (const got of await Promise.all(reads(without(officer(), "crm.record")))) assert.equal(code(got), "ok");
    assert.deepEqual([await count("crm_contact"), (await planned(officer()))[0].version], [1, 1]);
  });

  it("is withdrawn by its author or a manager, once, and then only managers read it", async () => {
    const mine = value(await record(officer()));
    assert.equal(code(await withdraw(colleague(), mine.contactId)), "crm_permission");
    const k = key();
    const gone = await withdraw(officer(), mine.contactId, k);
    assert.equal(value(gone).contactId, mine.contactId);
    assert.deepEqual(await withdraw(officer(), mine.contactId, k), { ...gone, replayed: true });
    assert.equal(code(await withdraw(manager(), mine.contactId)), "crm_already_final");
    for (const [who, text, reason] of [[officer(), null, null], [colleague(), null, null], [manager(), "Asked about a loan", "Wrong customer"]]) {
      const [found] = (await contacts(who)).contacts;
      assert.deepEqual([found.text, found.withdrawReason, found.withdrawnBySubject], [text, reason, "officer"]);
      const [entry] = (await timeline(who)).entries;
      assert.deepEqual([entry.text, entry.reason, entry.withdrawn], [text, reason, true]);
    }
    assert.equal(code(await withdraw(manager(), value(await record(officer())).contactId)), "ok");
    assert.equal(code(await withdraw(manager(), randomUUID())), "crm_contact_not_found");
    assert.doesNotMatch(JSON.stringify(await audits("crm.contact_withdrawn")), /Wrong customer/);
  });

  it("lists contacts by when they happened, a page at a time", async () => {
    const same = at(-5);
    for (const when of [at(-9), same, at(-1), same, same]) value(await record(officer(), { contactedAt: when }));
    const all = (await contacts(officer())).contacts.map((c) => c.contactId);
    const got = [];
    let cursor = null;
    do {
      const page = await contacts(officer(), { limit: 2, cursor });
      got.push(...page.contacts.map((c) => c.contactId));
      cursor = page.nextCursor;
    } while (cursor !== null);
    assert.deepEqual(got, all);
    assert.equal(new Set(got).size, 5);
  });

  it("the database refuses to rewrite a contact or a plan that has ended", async () => {
    value(await finish(officer(), value(await plan(officer())).plannedContactId));
    value(await plan(officer()));
    for (const sql of [
      `UPDATE crm_contact SET body = 'x'`, `UPDATE crm_contact SET contacted_at = contacted_at - interval '1 day'`, `UPDATE crm_contact SET withdrawn_at = now()`,
      `DELETE FROM crm_contact`, `TRUNCATE crm_contact CASCADE`, `DELETE FROM crm_planned_contact`, `TRUNCATE crm_planned_contact`,
      `UPDATE crm_planned_contact SET due_at = now() WHERE status = 'DONE'`, `UPDATE crm_planned_contact SET purpose = 'x' WHERE status = 'PLANNED'`,
      `UPDATE crm_planned_contact SET status = 'MISSED' WHERE status = 'PLANNED'`,
      `UPDATE crm_planned_contact SET status = 'DONE', finished_at = now(), finished_by = planned_by WHERE status = 'PLANNED'`,
      `UPDATE crm_planned_contact SET status = 'CANCELLED', finished_at = now(), finished_by = planned_by WHERE status = 'PLANNED'`,
      `UPDATE crm_planned_contact SET status = 'DONE', finished_at = now(), finished_by = planned_by, contact_id = (SELECT id FROM crm_contact) WHERE status = 'PLANNED'`
    ]) await assert.rejects(pool.query(sql), undefined, sql);
    value(await withdraw(officer(), (await contacts(officer())).contacts[0].contactId));
    await assert.rejects(pool.query(`UPDATE crm_contact SET withdraw_reason = 'x'`), /cannot be changed/);
  });

  // ── Planned contacts ───────────────────────────────────────────────────────

  it("plans, moves, and ends as done with the contact it became", async () => {
    await loadBranches("north", "south");
    const due = at(24);
    const made = value(await plan(officer("north"), { dueAt: due, assigneeSubject: "colleague", place: "Main street" }));
    assert.deepEqual({ ...made, plannedContactId: "id", createdAt: "now" }, {
      plannedContactId: "id", customerNumber: C, customerName: "Customer 42", assigneeSubject: "colleague", dueAt: due, method: "PHONE",
      purpose: "Call back about the loan", place: "Main street", branchCode: "north", plannedBySubject: "officer", createdAt: "now", status: "PLANNED", late: false,
      finishedBySubject: null, finishedAt: null, cancelReason: null, contactId: null, version: 1
    });
    const id = made.plannedContactId;
    const later = at(48);
    const moved = value(await change(colleague("north"), id, { dueAt: later }));
    assert.deepEqual([moved.dueAt, moved.assigneeSubject, moved.status, moved.version], [later, "colleague", "PLANNED", 2]);
    const given = value(await change(colleague("north"), id, { assigneeSubject: "officer", expectedVersion: 2 }));
    assert.deepEqual([given.dueAt, given.assigneeSubject, given.version], [later, "officer", 3]);
    await pool.query(`UPDATE crm_code SET status = 'RETIRED' WHERE code = 'PHONE'`);
    await pool.query(`UPDATE crm_customer SET branch_code = 'south'`);
    const when = at(-0.5);
    const done = value(await finish(colleague("south"), id, { expectedVersion: 3, contactedAt: when }));
    assert.deepEqual([done.status, done.finishedBySubject, done.version, done.late], ["DONE", "colleague", 4, false]);
    const [contact] = (await contacts(officer("north"))).contacts;
    assert.deepEqual(
      [contact.contactId, contact.method, contact.direction, contact.text, contact.contactedAt, contact.authorSubject, contact.branchCode],
      [done.contactId, "PHONE", "OUTGOING", "Agreed a visit", when, "colleague", "north"], "whoever saw the plan sees what came of it"
    );
    assert.deepEqual(names(await timeline(officer("north"))), ["CONTACT RECORDED"], "one thing happened, so it is there once");
    for (const again of [finish(officer("north"), id, { expectedVersion: 4 }), change(officer("north"), id, { dueAt: at(50), expectedVersion: 4 })]) {
      assert.equal(code(await again), "crm_already_final");
    }
    const trail = (await pool.query(`SELECT action, metadata FROM audit_event WHERE resource_type = 'CRM_PLANNED_CONTACT' ORDER BY recorded_at, id`)).rows;
    assert.deepEqual(trail.map((r) => r.action), ["crm.contact_planned", "crm.planned_contact_changed", "crm.planned_contact_changed", "crm.planned_contact_finished"]);
    assert.deepEqual(trail[1].metadata, { assignee_subject: "colleague", due_at: later, previous_assignee_subject: "colleague", previous_due_at: due });
    assert.deepEqual(trail[3].metadata, { outcome: "DONE", contact_id: done.contactId });
    assert.doesNotMatch(JSON.stringify(trail), /loan|Main street|Agreed/);
    assert.deepEqual((await audits("crm.contact_recorded"))[0].metadata, { customer_id: C, planned_contact_id: id });
  });

  it("ends as missed or cancelled without a contact, and the timeline says so", async () => {
    const [a, b] = [value(await plan(officer())), value(await plan(officer()))];
    assert.equal(code(await finish(officer(), b.plannedContactId, { outcome: "CANCELLED", reason: " " })), "crm_reason_invalid");
    value(await finish(officer(), a.plannedContactId, { outcome: "MISSED" }, key(at(-2))));
    value(await finish(colleague(), b.plannedContactId, { outcome: "CANCELLED", reason: "On holiday" }, key(at(-1))));
    assert.equal(await count("crm_contact"), 0);
    const { entries } = await timeline(officer());
    assert.deepEqual(entries.map((e) => [e.event, e.actorSubject, e.text, e.reason, e.recordId]), [
      ["CANCELLED", "colleague", "Call back about the loan", "On holiday", b.plannedContactId],
      ["MISSED", "officer", "Call back about the loan", null, a.plannedContactId]
    ]);
  });

  it("refuses a wrong time, person, purpose or no change, and saves nothing", async () => {
    for (const [more, expected, field] of [
      [{ dueAt: at(-0.1) }, "crm_time_invalid", "due_at"], [{ method: "FAX" }, "crm_code_unknown", "method"],
      [{ assigneeSubject: "left" }, "crm_manager_unknown", "assignee_subject"], [{ assigneeSubject: "foreigner" }, "crm_manager_unknown", "assignee_subject"],
      [{ purpose: " " }, "crm_text_invalid", "purpose"], [{ purpose: "x".repeat(201) }, "crm_text_invalid", "purpose"], [{ place: " " }, "crm_text_invalid", "place"]
    ]) {
      const got = await plan(officer(), more);
      assert.deepEqual([code(got), got.error.field], [expected, field]);
    }
    assert.deepEqual([await count("crm_planned_contact"), await count("crm_customer")], [0, 0]);
    const made = value(await plan(officer()));
    const id = made.plannedContactId;
    for (const [more, expected] of [
      [{}, "crm_unchanged"], [{ dueAt: made.dueAt, assigneeSubject: "officer" }, "crm_unchanged"], [{ dueAt: at(-1) }, "crm_time_invalid"],
      [{ assigneeSubject: "left" }, "crm_manager_unknown"], [{ dueAt: at(50), expectedVersion: 2 }, "version_conflict"]
    ]) assert.equal(code(await change(officer(), id, more)), expected, JSON.stringify(more));
    for (const [more, expected] of [
      [{ text: " " }, "crm_text_invalid"], [{ contactedAt: at(1) }, "crm_time_invalid"], [{ expectedVersion: 2 }, "version_conflict"]
    ]) assert.equal(code(await finish(officer(), id, more)), expected, JSON.stringify(more));
    assert.deepEqual(await planned(officer()), [made]);
    assert.equal(await count("crm_contact"), 0);
  });

  it("is late once its time has passed, and can then still move or be given away", async () => {
    const made = value(await plan(officer(), { dueAt: at(-1) }, key(at(-2))));
    assert.equal(made.late, true);
    await pool.query(`UPDATE staff_user SET status = 'DISABLED' WHERE external_subject = 'officer'`);
    const given = value(await change(colleague(), made.plannedContactId, { assigneeSubject: "colleague" }));
    assert.deepEqual([given.late, given.dueAt], [true, made.dueAt]);
    assert.equal(value(await change(colleague(), made.plannedContactId, { dueAt: at(5), expectedVersion: 2 })).late, false);
    assert.equal(value(await finish(colleague(), made.plannedContactId, { outcome: "MISSED", expectedVersion: 3 })).late, false);
  });

  it("finishing twice, or twice at once, records one contact", async () => {
    const id = value(await plan(officer())).plannedContactId;
    const k = key();
    const same = await Promise.all(Array.from({ length: 4 }, () => finish(officer(), id, {}, k)));
    assert.deepEqual(same.map(code), Array(4).fill("ok"));
    assert.equal(new Set(same.map((r) => r.value.contactId)).size, 1);
    const other = value(await plan(officer())).plannedContactId;
    const made = await Promise.all([finish(officer(), other), finish(colleague(), other), finish(officer(), other, { outcome: "MISSED" }), change(officer(), other, { dueAt: at(60) })]);
    assert.equal(made.filter((r) => r.ok).length, 1);
    for (const r of made.filter((one) => !one.ok)) assert.ok(["version_conflict", "crm_already_final"].includes(code(r)), code(r));
    const rows = await count("crm_contact");
    assert.ok(rows === 1 || rows === 2);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM crm_contact c WHERE NOT EXISTS (SELECT 1 FROM crm_planned_contact p WHERE p.contact_id = c.id)`)).rows[0].n, 0);
  });

  it("repeats do nothing twice, and a key used for something else is refused", async () => {
    for (const [write, table] of [[record, "crm_contact"], [plan, "crm_planned_contact"]]) {
      const k = key();
      const first = await write(officer(), {}, k);
      assert.deepEqual(await write(officer(), {}, k), { ...first, replayed: true });
      assert.equal(code(await write(officer(), {}, { ...k, fingerprint: "different" })), "idempotency_conflict");
      assert.equal(await count(table), 1);
    }
  });

  it("holds the limit of open plans for one customer, also for two at once", async () => {
    value(await plan(officer()));
    await pool.query(`INSERT INTO crm_planned_contact (id, tenant_id, customer_id, assignee_id, due_at, method, purpose, planned_by, created_at)
      SELECT gen_random_uuid(), tenant_id, customer_id, assignee_id, due_at, method, purpose, planned_by, created_at FROM crm_planned_contact, generate_series(1, 48)`);
    assert.deepEqual((await Promise.all([plan(officer()), plan(colleague())])).map(code).sort(), ["crm_plan_limit", "ok"]);
    assert.equal(code(await plan(officer(), {}, key(), "43")), "ok", "another customer");
    value(await finish(officer(), (await planned(officer()))[0].plannedContactId, { outcome: "MISSED" }));
    assert.equal(code(await plan(officer())), "ok", "one that ended makes room");
  });

  it("lists plans by time, by person, customer, state and period, a page at a time", async () => {
    const due = [at(30), at(10), at(20), at(10), at(10)];
    for (const [i, dueAt] of due.entries()) value(await plan(officer(), { dueAt, purpose: `p${i}`, assigneeSubject: i === 2 ? "colleague" : "officer" }, key(), i === 0 ? "43" : C));
    const purposes = async (more, who = officer()) => (await planned(who, more)).map((p) => p.purpose);
    assert.deepEqual((await purposes({})).slice(3), ["p2", "p0"]);
    assert.deepEqual(await purposes({ mine: true }, colleague()), ["p2"]);
    assert.deepEqual(await purposes({ customerNumber: "43" }), ["p0"]);
    assert.deepEqual(await purposes({ from: due[2], to: due[0] }), ["p2"], "from is included, to is not");
    value(await finish(officer(), (await planned(officer(), { customerNumber: "43" }))[0].plannedContactId, { outcome: "MISSED" }));
    assert.deepEqual(await purposes({ status: "MISSED" }), ["p0"]);
    assert.equal((await purposes({ status: "PLANNED" })).length, 4);
    const got = [];
    let cursor = null;
    do {
      const page = value(await crm.listPlannedContacts(officer(), T, { ...ALL, limit: 2, cursor }));
      got.push(...page.planned.map((p) => p.purpose));
      cursor = page.nextCursor;
    } while (cursor !== null);
    assert.deepEqual(got, await purposes({}));
    assert.deepEqual(value(await serviceOn("core-b").listPlannedContacts(officer(), T, ALL)).planned, []);
    assert.deepEqual(value(await crm.listPlannedContacts({ ...officer(), tenantId: OTHER }, OTHER, ALL)).planned, []);
  });

  // ── The timeline ───────────────────────────────────────────────────────────

  // The audit trail gives a case's events the time they were written, whatever `when` says.
  const openCase = async (who, when = at(0)) => {
    const made = await createCaseService(pool).create(who, T, { caseType: "ACCOUNT_QUERY", summary: "Secret words", customerReference: C }, key(when));
    assert.ok(made.ok, JSON.stringify(made));
    return made.view.state.caseId;
  };
  const moveCase = async (who, id, command, when = at(0)) => {
    const { rows } = await pool.query(`SELECT version FROM case_record WHERE id = $1`, [id]);
    const moved = await createCaseService(pool).command(who, T, id, { type: "transition", actor: who.subject, at: when, expectedVersion: rows[0].version, ...command }, key(when));
    assert.ok(moved.ok, JSON.stringify(moved));
  };
  const makeRequest = async (when, more = {}) => {
    const made = await createRequestCommandService(pool).create(officer(), T,
      { customerId: C, newPhone: "+10000001234", reasonCode: "lost", evidenceReference: "EV-1", requestType: "PHONE_CHANGE", ...more }, { ...key(when), operation: "phone_change.create" });
    assert.ok(made.ok, JSON.stringify(made));
    return made.state.requestId;
  };
  async function linkDocument(when, { restricted = false, by = "colleague", customer = C, title = "Passport" } = {}) {
    const id = randomUUID();
    const { rows: [person] } = await pool.query(`SELECT id FROM staff_user WHERE external_subject = $1`, [by]);
    await pool.query(`INSERT INTO document_type (tenant_id, code, label, classification) VALUES ($1, 'letter', 'Letter', 'CONFIDENTIAL') ON CONFLICT DO NOTHING`, [T]);
    await pool.query(`INSERT INTO document (id, tenant_id, document_type, classification, title, created_by) VALUES ($1, $2, 'letter', $3, $4, $5)`, [id, T, restricted ? "RESTRICTED" : "CONFIDENTIAL", title, person.id]);
    await pool.query(`INSERT INTO document_link (id, tenant_id, document_id, linked_type, linked_id, added_by, added_at) VALUES (gen_random_uuid(), $1, $2, 'CUSTOMER', $3, $4, $5)`, [T, id, customer, person.id, when]);
    return id;
  }
  const addNote = async (who, when, more = {}) =>
    value(await crm.addNote(who, T, C, { text: "Prefers mornings", level: "STANDARD", category: null, branchCode: null, ...more }, key(when))).noteId;
  const assign = async (who, when, expectedVersion, more = {}) =>
    value(await crm.assignManager(who, T, C, { managerSubject: "officer", branchCode: null, reason: "New portfolio", expectedVersion, ...more }, key(when)));

  it("puts everything that happened in one list, newest first, with who did it", async () => {
    const note = await addNote(officer(), at(-20));
    await assign(manager(), at(-19), 0);
    const request = await makeRequest(at(-15));
    const decided = await createRequestCommandService(pool).reject(manager(), T, request,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Private decision" }, { ...key(at(-14)), operation: "request.reject" });
    assert.ok(decided.ok, JSON.stringify(decided));
    const document = await linkDocument(at(-13));
    const contact = value(await record(officer(), { contactedAt: at(-12) })).contactId;
    value(await finish(officer(), value(await plan(officer())).plannedContactId, { outcome: "MISSED" }, key(at(-11))));
    const aCase = await openCase(officer());
    await moveCase(officer(), aCase, { targetStatus: "RESOLVED", note: "Private answer" });
    await moveCase(manager(), aCase, { targetStatus: "CLOSED" });

    const { entries, nextCursor, unavailable } = await timeline(manager());
    assert.deepEqual(entries.map((e) => [e.type, e.event, e.actorSubject, e.code, e.text]), [
      ["CASE", "CLOSED", "manager", "ACCOUNT_QUERY", null],
      ["CASE", "RESOLVED", "officer", "ACCOUNT_QUERY", null],
      ["CASE", "OPENED", "officer", "ACCOUNT_QUERY", null],
      ["PLANNED_CONTACT", "MISSED", "officer", "PHONE", "Call back about the loan"],
      ["CONTACT", "RECORDED", "officer", "PHONE", "Asked about a loan"],
      ["DOCUMENT", "LINKED", "colleague", "letter", "Passport"],
      ["REQUEST", "REJECTED", "manager", "PHONE_CHANGE", null],
      ["REQUEST", "MADE", "officer", "PHONE_CHANGE", null],
      ["RELATIONSHIP", "ASSIGNED", "manager", null, null],
      ["NOTE", "WRITTEN", "officer", null, "Prefers mornings"]
    ]);
    assert.deepEqual([nextCursor, unavailable], [null, []]);
    assert.deepEqual([0, 4, 5, 6, 9].map((i) => entries[i].recordId), [aCase, contact, document, request, note]);
    assert.deepEqual([entries[8].managerSubject, entries[8].reason], ["officer", "New portfolio"]);
    assert.doesNotMatch(JSON.stringify(entries), /Private|Secret|10000001234/);
    assert.deepEqual(names(await timeline(manager(), {}, "43")), []);

    await moveCase(manager(), aCase, { targetStatus: "IN_PROGRESS", reason: "Again" });
    assert.equal(names(await timeline(manager()))[0], "CASE REOPENED", "what happened before it was reopened stays");
    assert.equal(names(await timeline(manager(), { type: "CASE" })).length, 4);
  });

  it("filters by type, person and period", async () => {
    await addNote(officer(), at(-3));
    const middle = at(-2);
    value(await record(colleague(), { contactedAt: middle }));
    await openCase(officer());
    for (const [more, expected] of [
      [{ type: "NOTE" }, ["NOTE WRITTEN"]], [{ actorSubject: "colleague" }, ["CONTACT RECORDED"]], [{ actorSubject: "nobody" }, []],
      [{ from: middle }, ["CASE OPENED", "CONTACT RECORDED"]], [{ to: middle }, ["NOTE WRITTEN"]], [{ type: "REQUEST" }, []], [{ type: "RELATIONSHIP" }, []]
    ]) assert.deepEqual(names(await timeline(officer(), more)), expected, JSON.stringify(more));
  });

  it("pages through all sources without gaps or repeats, also where times are equal", async () => {
    const same = at(-5);
    for (let i = 0; i < 3; i++) {
      await addNote(officer(), same);
      value(await record(officer(), { contactedAt: i === 0 ? at(-6) : same }));
      await openCase(officer());
      await makeRequest(same);
      await linkDocument(same);
    }
    const all = (await timeline(manager())).entries.map((e) => e.entryId);
    assert.equal(all.length, 15);
    for (const limit of [1, 2, 4]) {
      const got = [];
      let cursor = null;
      do {
        const page = await timeline(manager(), { limit, cursor });
        assert.ok(page.entries.length <= limit);
        got.push(...page.entries.map((e) => e.entryId));
        cursor = page.nextCursor;
      } while (cursor !== null);
      assert.deepEqual(got, all, `pages of ${limit}`);
    }
  });

  it("shows nothing that its own page would hide", async () => {
    await loadBranches("north", "south");
    const own = (who) => ({ ...who, permissions: [...who.permissions, "case.all_branches", "crm.all_branches"] });
    await addNote(manager("north"), at(-9), { level: "RESTRICTED", text: "Seriously ill" });
    const secret = await openCase(officer("north"));
    await pool.query(`UPDATE case_record SET restricted = true WHERE id = $1`, [secret]);
    await openCase(officer("north"));
    const request = await makeRequest(at(-6));
    await pool.query(`UPDATE operational_request SET branch_reference = 'north' WHERE id = $1`, [request]);
    await linkDocument(at(-5), { restricted: true, title: "Court order" });
    const removed = await linkDocument(at(-4), { title: "Wrong file" });
    await pool.query(`UPDATE document_link SET removed_by = added_by, removed_at = now(), removed_reason = 'x' WHERE document_id = $1`, [removed]);

    assert.deepEqual(names(await timeline(manager("north"))), ["CASE OPENED", "CASE OPENED", "DOCUMENT LINKED", "REQUEST MADE", "NOTE WRITTEN"]);
    const managerNote = (await timeline(manager("north"), { type: "NOTE" })).entries[0];
    assert.deepEqual([managerNote.restricted, managerNote.text], [true, null], "the words need their own, recorded, opening");
    assert.deepEqual(names(await timeline(officer("north"))), ["CASE OPENED", "REQUEST MADE"], "no restricted note, case or document");
    assert.deepEqual(names(await timeline(colleague("north"))), ["CASE OPENED", "DOCUMENT LINKED", "REQUEST MADE"], "whoever put the document there sees it");
    assert.deepEqual(names(await timeline(officer("south"))), []);
    assert.deepEqual(names(await timeline(own(officer("south")))), ["CASE OPENED"], "a request's branch has its own rule");
    for (const [permission, type] of [["case.view", "CASE"], ["request.view", "REQUEST"], ["document.view", "DOCUMENT"]]) {
      const left = (await timeline(without(manager("north"), permission))).entries.map((e) => e.type);
      assert.ok(!left.includes(type) && left.length >= 3, permission);
    }
  });

  it("everyone sees who looked after the customer, but only those who reach the records see why", async () => {
    await loadBranches("north", "south");
    await assign(manager("north"), at(-2), 0, { branchCode: "north" });
    await assign(manager("north"), at(-1), 1, { branchCode: "north", managerSubject: null, reason: "Long illness" });
    const seen = async (who) => (await timeline(who)).entries.map((e) => [e.managerSubject, e.branchCode, e.reason]);
    assert.deepEqual(await seen(colleague("north")), [[null, "north", "Long illness"], ["officer", "north", "New portfolio"]]);
    assert.deepEqual(await seen(colleague("south")), [[null, "north", null], ["officer", "north", null]]);
  });

  it("loads without documents when the core banking system does not answer, and says so", async () => {
    await addNote(officer(), at(-3));
    await openCase(officer());
    await linkDocument(at(-1));
    core.answer = () => { throw new Error("timeout"); };
    const page = await timeline(officer());
    assert.deepEqual([names(page), page.unavailable], [["CASE OPENED", "NOTE WRITTEN"], ["DOCUMENT"]]);
    assert.deepEqual((await timeline(officer(), { type: "CASE" })).unavailable, []);
    core.answer = () => null;
    const gone = await timeline(officer());
    assert.deepEqual([names(gone), gone.unavailable], [["CASE OPENED", "NOTE WRITTEN"], []], "a customer it does not have is an answer");
    core.asked = [];
    await timeline(officer(), {}, "43");
    assert.deepEqual(core.asked, [], "not asked when there is nothing to show");
  });

  it("works for a customer TOVARYN has no record of, and with documents switched off", async () => {
    await openCase(officer());
    await linkDocument(at(-1));
    assert.equal(await count("crm_customer"), 0);
    assert.deepEqual(names(await timeline(officer())), ["CASE OPENED", "DOCUMENT LINKED"]);
    documents = undefined;
    crm = serviceOn("core-a");
    assert.deepEqual([names(await timeline(officer())), (await timeline(officer())).unavailable], [["CASE OPENED"], []]);
    const elsewhere = value(await crm.timeline({ ...officer(), tenantId: OTHER }, OTHER, C, EVERYTHING));
    assert.deepEqual(elsewhere.entries, []);
  });
});
