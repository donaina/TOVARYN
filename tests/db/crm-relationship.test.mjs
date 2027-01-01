// Who looks after a customer, and "My customers" (W5, CRM step 2), against a real PostgreSQL.
// Rules: docs/11-Build-Packs/crm/r1/permissions.md and state-machine.md
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { createCrmService } from "../../apps/api/src/persistence/crm-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const C = "42";
const SEEN = "2027-01-01T09:00:00.000Z";

const staff = (subject, role, branchIds, extra = []) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: [...permissionsFromRoles([`staff.${role}`]), ...extra]
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const colleague = (...branches) => staff("colleague", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const everywhere = (who) => ({ ...who, permissions: [...who.permissions, "crm.all_branches"] });
const without = (who, ...gone) => ({ ...who, permissions: who.permissions.filter((p) => !gone.includes(p)) });

describe("who looks after a customer (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_crm_relationship_test";
  let pool, crm, core;
  let n = 0;

  const serviceOn = (sourceSystem) => createCrmService({
    pool, sourceSystem,
    customerInCore: async (_tenantId, id) => { core.asked.push(id); return core.answer(id); }
  });

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "crm_note, crm_assignment, crm_customer, crm_code, audit_event, idempotency_record, staff_user, branch, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const [tenant, person, status] of [[T, "officer", "ACTIVE"], [T, "colleague", "ACTIVE"], [T, "manager", "ACTIVE"], [T, "left", "DISABLED"], [OTHER, "foreigner", "ACTIVE"]]) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name, status) VALUES ($1, $2, $3, $3, $4)`, [randomUUID(), tenant, person, status]);
    }
    core = { asked: [], answer: (id) => ({ name: `Customer ${id}`, asOf: SEEN }) };
    crm = serviceOn("core-a");
  });

  const loadBranches = async (...codes) => {
    for (const code of codes) await pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, $2, initcap($2))`, [T, code]);
  };
  const key = (operation = "crm.manager_assign", id = `key-${n++}-abcdefgh`, at = new Date().toISOString()) =>
    ({ key: id, operation, fingerprint: id, at, correlationId: "corr-1" });
  const assign = (who, more = {}, k = key(), customer = C) =>
    crm.assignManager(who, T, customer, { managerSubject: "officer", branchCode: "north", reason: "New portfolio", expectedVersion: 0, ...more }, k);
  const assigned = async (...args) => { const made = await assign(...args); assert.ok(made.ok, JSON.stringify(made)); return made.value; };
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const note = async (who, more = {}) => {
    const made = await crm.addNote(who, T, C, { text: "Seriously ill", level: "RESTRICTED", category: null, branchCode: null, ...more }, key("crm.note_add"));
    assert.ok(made.ok, JSON.stringify(made));
    return made.value.noteId;
  };
  const listed = async (who, more = {}) => {
    const found = await crm.portfolio(who, T, { managerSubject: null, branchCode: null, limit: 100, after: null, ...more });
    return found.ok ? found.value.customers.map((c) => c.customerNumber) : found.error.code;
  };
  const periods = async () => (await pool.query(
    `SELECT m.external_subject AS manager, a.branch_code, a.started_at, a.ended_at, a.reason, b.external_subject AS by
       FROM crm_assignment a LEFT JOIN staff_user m ON m.id = a.manager_id JOIN staff_user b ON b.id = a.assigned_by ORDER BY a.started_at, a.ended_at NULLS LAST`)).rows;
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  const audits = async () => (await pool.query(`SELECT * FROM audit_event WHERE action = 'crm.manager_assigned' ORDER BY recorded_at, id`)).rows;

  it("keeps who came before, and when and why each began", async () => {
    await loadBranches("north", "south");
    const at = (hour) => `2027-01-01T1${hour}:00:00.000Z`;
    const first = await assigned(manager("north"), {}, key(undefined, undefined, at(0)));
    assert.deepEqual(first, {
      customerNumber: C, recorded: true, branch: { code: "north", label: "North" }, managerSubject: "officer", since: at(0),
      name: "Customer 42", nameAsOf: SEEN, version: 1
    });
    await assigned(manager("north"), { managerSubject: "colleague", branchCode: "south", reason: "Moved house", expectedVersion: 1 }, key(undefined, undefined, at(1)));
    const last = await assigned(manager("south"), { managerSubject: null, branchCode: "south", reason: "On leave", expectedVersion: 2 }, key(undefined, undefined, at(2)));
    assert.deepEqual([last.managerSubject, last.branch.code, last.version], [null, "south", 3], "removing the manager keeps the branch");
    assert.deepEqual((await periods()).map((p) => [p.manager, p.branch_code, p.started_at.toISOString(), p.ended_at?.toISOString() ?? null, p.reason, p.by]), [
      ["officer", "north", at(0), at(1), "New portfolio", "manager"],
      ["colleague", "south", at(1), at(2), "Moved house", "manager"],
      [null, "south", at(2), null, "On leave", "manager"]
    ]);
    const rows = await audits();
    assert.deepEqual(rows.map((r) => [r.resource_id, r.metadata]), [
      [C, { manager_subject: "officer", branch_code: "north", previous_manager_subject: null, previous_branch_code: null }],
      [C, { manager_subject: "colleague", branch_code: "south", previous_manager_subject: "officer", previous_branch_code: "north" }],
      [C, { manager_subject: null, branch_code: "south", previous_manager_subject: "colleague", previous_branch_code: "south" }]
    ]);
    assert.doesNotMatch(JSON.stringify(rows), /Moved house|Customer 42/, "no reason or name in the audit trail");
  });

  it("a clock that runs behind does not end a period before it began", async () => {
    await assigned(manager(), { branchCode: null }, key(undefined, undefined, "2027-01-01T10:00:05.000Z"));
    const next = await assigned(manager(), { managerSubject: "colleague", branchCode: null, expectedVersion: 1 }, key(undefined, undefined, "2027-01-01T10:00:00.000Z"));
    assert.equal(next.since, "2027-01-01T10:00:05.000Z");
  });

  it("one branch cannot take another's customer", async () => {
    await loadBranches("north", "south");
    assert.equal(code(await assign(manager())), "crm_branch_not_allowed", "no branch on the profile");
    await assigned(manager("south"), { branchCode: "north" });
    assert.equal(code(await assign(manager("south"), { branchCode: "south", expectedVersion: 1 })), "crm_branch_not_allowed");
    assert.equal(code(await assign(manager(), { branchCode: "south", expectedVersion: 1 })), "crm_branch_not_allowed");
    assert.equal(code(await assign({ ...manager("south"), permissions: [...manager().permissions, "case.all_branches"] }, { branchCode: "south", expectedVersion: 1 })), "crm_branch_not_allowed");
    assert.equal(code(await assign(everywhere(manager()), { branchCode: "south", expectedVersion: 1 })), "ok");
    assert.equal(code(await assign(manager("north"), { branchCode: "north", expectedVersion: 2 })), "crm_branch_not_allowed", "the branch that gave them away");
  });

  it("refuses a wrong branch, person, reason or no change, and saves nothing", async () => {
    await loadBranches("north", "old");
    await pool.query(`UPDATE branch SET status = 'RETIRED' WHERE code = 'old'`);
    for (const [more, expected] of [
      [{ branchCode: null }, "crm_branch_required"], [{ branchCode: "nowhere" }, "crm_branch_unknown"], [{ branchCode: "old" }, "crm_branch_unknown"],
      [{ managerSubject: "nobody" }, "crm_manager_unknown"], [{ managerSubject: "left" }, "crm_manager_unknown"], [{ managerSubject: "foreigner" }, "crm_manager_unknown"],
      [{ reason: " \n " }, "crm_reason_invalid"], [{ reason: "x".repeat(1001) }, "crm_reason_invalid"], [{ expectedVersion: 1 }, "version_conflict"],
      [{ managerSubject: null, branchCode: null }, "crm_unchanged"]
    ]) assert.equal(code(await assign(manager("north"), more)), expected, JSON.stringify(more));
    assert.deepEqual([await count("crm_customer"), await count("crm_assignment"), await count("idempotency_record"), (await audits()).length], [0, 0, 0, 0]);
    await assigned(manager("north"));
    assert.equal(code(await assign(manager("north"), { expectedVersion: 1 })), "crm_unchanged");
    assert.equal(code(await assign(manager("north"), { managerSubject: "colleague" })), "version_conflict");
    assert.equal(await count("crm_assignment"), 1);
  });

  it("works without branches while the institution has none", async () => {
    const made = await assigned(manager(), { branchCode: null });
    assert.deepEqual([made.branch, made.managerSubject], [null, "officer"]);
    assert.equal(code(await assign(manager(), { branchCode: "north", expectedVersion: 1 })), "crm_branch_unknown");
    assert.deepEqual(await listed(manager(), { managerSubject: "officer" }), [C]);
  });

  it("asks the core banking system before the first record only", async () => {
    core.answer = () => null;
    assert.equal(code(await assign(manager(), { branchCode: null })), "crm_customer_unknown");
    core.answer = () => { throw new Error("timeout"); };
    assert.equal(code(await assign(manager(), { branchCode: null })), "crm_customer_unchecked");
    assert.equal(await count("crm_customer"), 0);
    core.answer = () => ({ name: "A", asOf: SEEN });
    await assigned(manager(), { branchCode: null });
    core.answer = () => { throw new Error("down"); };
    assert.equal(code(await assign(manager(), { managerSubject: "colleague", branchCode: null, expectedVersion: 1 })), "ok");
  });

  it("needs each permission, in the caller's institution", async () => {
    for (const who of [officer(), without(manager(), "crm.assign"), without(manager(), "crm.view"), without(manager(), "customer.read"), { ...manager(), tenantId: OTHER }]) {
      assert.equal(code(await assign(who, { branchCode: null })), "crm_permission");
    }
    for (const who of [without(officer(), "crm.view"), without(officer(), "customer.read"), { ...officer(), tenantId: OTHER }, staff("c", "compliance_officer", [])]) {
      assert.equal(await listed(who), "crm_permission");
    }
    assert.deepEqual(core.asked, []);
  });

  it("of several assignments at the same moment, one wins", async () => {
    await loadBranches("north");
    for (const expectedVersion of [0, 1]) {
      const made = await Promise.all(Array.from({ length: 6 }, (_, i) =>
        assign(manager("north"), { managerSubject: expectedVersion === 0 ? "officer" : [null, "colleague", "manager"][i % 3], expectedVersion })));
      assert.deepEqual(made.map(code).sort(), ["ok", ...Array(5).fill("version_conflict")]);
    }
    assert.deepEqual([await count("crm_customer"), await count("crm_assignment"), (await audits()).length], [1, 2, 2]);
    const { rows } = await pool.query(`SELECT 1 FROM crm_customer c JOIN crm_assignment a ON a.customer_id = c.id AND a.ended_at IS NULL
      WHERE c.manager_id IS NOT DISTINCT FROM a.manager_id AND c.branch_code IS NOT DISTINCT FROM a.branch_code AND c.version = 2`);
    assert.equal(rows.length, 1, "the record and its history agree");
  });

  it("does a repeated request once, and refuses a key used for something else", async () => {
    const k = key();
    const first = await assign(manager(), { branchCode: null }, k);
    assert.deepEqual(await assign(manager(), { branchCode: null }, k), { ...first, replayed: true });
    assert.equal(code(await assign(manager(), { branchCode: null }, { ...k, fingerprint: "different" })), "idempotency_conflict");
    const together = key();
    const made = await Promise.all(Array.from({ length: 4 }, () => assign(manager(), { managerSubject: "colleague", branchCode: null, expectedVersion: 1 }, together)));
    assert.deepEqual(made.map(code), Array(4).fill("ok"));
    assert.equal(await count("crm_assignment"), 2);
  });

  it("the database refuses to rewrite who looked after a customer", async () => {
    await assigned(manager(), { branchCode: null });
    for (const sql of [
      `UPDATE crm_assignment SET reason = 'x', ended_at = now()`, `UPDATE crm_assignment SET manager_id = NULL, ended_at = now()`, `UPDATE crm_assignment SET started_at = started_at`,
      `UPDATE crm_assignment SET ended_at = '2000-01-01'`, `DELETE FROM crm_assignment`, `TRUNCATE crm_assignment`,
      `INSERT INTO crm_assignment SELECT gen_random_uuid(), tenant_id, customer_id, manager_id, branch_code, started_at, NULL, reason, assigned_by FROM crm_assignment`,
      `UPDATE crm_customer SET name_read_at = NULL`
    ]) await assert.rejects(pool.query(sql), undefined, sql);
    await pool.query(`UPDATE crm_assignment SET ended_at = now() + interval '1 day'`);
    await assert.rejects(pool.query(`UPDATE crm_assignment SET ended_at = now() + interval '2 days'`), /cannot be rewritten/);
  });

  // ── Restricted notes ───────────────────────────────────────────────────────

  it("the relationship manager reads restricted notes only while they look after the customer, within their branches", async () => {
    await loadBranches("north", "south");
    const id = await note(manager("north"));
    const places = async (who) => {
      const page = await crm.listNotes(who, T, C, { limit: 10, cursor: null });
      const opened = await crm.openNote(who, T, id, "c");
      const withdrawn = code(await crm.withdrawNote(who, T, id, "Wrong", key("crm.note_withdraw")));
      assert.notEqual(withdrawn, "ok", "looking after a customer is not being the author");
      return [page.value.notes.length === 1, opened.ok && opened.value.text === "Seriously ill", withdrawn !== "crm_note_not_found"];
    };
    assert.deepEqual(await places(officer("north")), [false, false, false], "before");
    await assigned(manager("north"));
    assert.deepEqual(await places(officer("north")), [true, true, true], "now");
    assert.deepEqual(await places(colleague("north")), [false, false, false], "a colleague");
    assert.deepEqual(await places(officer("south")), [false, false, false], "without the customer's branch");
    const { rows } = await pool.query(`SELECT outcome FROM audit_event WHERE action = 'crm.restricted_note_opened' AND actor_id = 'officer' ORDER BY recorded_at, id`);
    assert.ok(rows.some((r) => r.outcome === "SUCCEEDED") && rows.some((r) => r.outcome === "DENIED"));
    await assigned(manager("north"), { managerSubject: "colleague", expectedVersion: 1 });
    assert.deepEqual(await places(officer("north")), [false, false, false], "no longer");
    assert.deepEqual(await places(colleague("north")), [true, true, true], "who came after");
    assert.equal(code(await crm.withdrawNote(manager("north"), T, id, "Wrong", key("crm.note_withdraw"))), "ok");
    assert.deepEqual(await places(colleague("north")), [false, false, false], "withdrawn");
  });

  it("looking after one customer opens no other's restricted notes", async () => {
    await loadBranches("north");
    await assigned(manager("north"), {}, key(), "7");
    const id = await note(manager("north"));
    assert.equal(code(await crm.openNote(officer("north"), T, id, "c")), "crm_note_not_found");
  });

  it("giving a customer to another branch shows it their ordinary notes", async () => {
    await loadBranches("north", "south");
    const id = await note(officer("north"), { level: "STANDARD", text: "Calls in the morning" });
    await assigned(manager("north"), { managerSubject: null });
    assert.equal(code(await crm.openNote(colleague("south"), T, id, "c")), "crm_note_not_found");
    await assigned(manager("north"), { managerSubject: null, branchCode: "south", expectedVersion: 1 });
    assert.equal(code(await crm.openNote(colleague("south"), T, id, "c")), "ok");
    assert.equal(code(await crm.openNote(officer("north"), T, id, "c")), "ok", "the earlier branch keeps what it wrote");
  });

  // ── My customers ───────────────────────────────────────────────────────────

  it("lists one's own customers in full, and a colleague's in the manager's branches only", async () => {
    await loadBranches("north", "south");
    await assigned(manager("north"), {}, key(), "1");
    await assigned(manager("north"), { branchCode: "south" }, key(), "2");
    await assigned(manager("north"), { managerSubject: "colleague" }, key(), "3");
    await assigned(manager("north"), { managerSubject: null }, key(), "4");
    assert.deepEqual(await listed(officer("north")), ["1", "2"]);
    assert.deepEqual(await listed(officer()), ["1", "2"], "who looks after whom is open, so nothing is hidden from them");
    assert.deepEqual(await listed(officer("north"), { managerSubject: "officer" }), ["1", "2"]);
    assert.deepEqual(await listed(officer("north"), { branchCode: "south" }), ["2"]);
    assert.equal(await listed(officer("north"), { managerSubject: "colleague" }), "crm_permission");
    const his = { managerSubject: "officer" };
    assert.deepEqual(await listed(manager("north"), his), ["1"]);
    assert.deepEqual(await listed(manager("north"), { ...his, branchCode: "south" }), [], "a filter opens nothing");
    assert.deepEqual(await listed(manager("north", "south"), his), ["1", "2"]);
    assert.deepEqual(await listed(manager(), his), []);
    assert.deepEqual(await listed(everywhere(manager()), his), ["1", "2"]);
    assert.deepEqual(await listed(manager("north")), []);
    assert.deepEqual(await listed(manager("north"), { managerSubject: "nobody" }), []);
  });

  it("still lists the customers of someone who left", async () => {
    await assigned(manager(), { branchCode: null });
    await pool.query(`UPDATE staff_user SET status = 'DISABLED' WHERE external_subject = 'officer'`);
    assert.deepEqual(await listed(manager(), { managerSubject: "officer" }), [C]);
  });

  it("keeps another institution and another source system apart", async () => {
    await assigned(manager(), { branchCode: null });
    const b = await serviceOn("core-b").portfolio(officer(), T, { managerSubject: null, branchCode: null, limit: 10, after: null });
    assert.deepEqual(b.value.customers, []);
    const elsewhere = await crm.portfolio({ ...officer(), tenantId: OTHER }, OTHER, { managerSubject: null, branchCode: null, limit: 10, after: null });
    assert.deepEqual(elsewhere.value.customers, []);
  });

  it("lists by name, a page at a time, without gaps or repeats, also when a customer leaves the list", async () => {
    const names = { 1: "delta", 2: "Alpha", 3: "charlie", 4: "Bravo", 5: "alpha", 6: "", 7: "Echo" };
    core.answer = (id) => ({ name: names[id], asOf: SEEN });
    for (const id of Object.keys(names)) await assigned(manager(), { branchCode: null }, key(), id);
    const all = await listed(officer());
    assert.equal(all[0], "6", "without a name it comes by number");
    assert.deepEqual(new Set(all.slice(1, 3)), new Set(["2", "5"]));
    assert.deepEqual(all.slice(3), ["4", "3", "1", "7"]);
    const got = [];
    let after = null;
    do {
      const { value } = await crm.portfolio(officer(), T, { managerSubject: null, branchCode: null, limit: 2, after });
      got.push(...value.customers.map((c) => c.customerNumber));
      after = value.next;
      if (got.length === 4) await assigned(manager(), { managerSubject: null, branchCode: null, expectedVersion: 1 }, key(), got[3]);
    } while (after !== null);
    assert.deepEqual(got, all);
  });

  // ── The name copy ──────────────────────────────────────────────────────────

  it("refreshes the name of a customer on record only, never with an older one, and never the version", async () => {
    const named = async () => { const { value } = await crm.relationship(officer(), T, C, "c"); return [value.name, value.nameAsOf, value.version]; };
    const seen = (name, hour) => crm.keepName(T, C, { name, asOf: `2027-01-01T${hour}:00:00.000Z` });
    await seen("Nobody", 10);
    assert.equal(await count("crm_customer"), 0, "opening a customer starts no record");
    await assigned(manager(), { branchCode: null });
    await seen("New Name", 11);
    assert.deepEqual(await named(), ["New Name", "2027-01-01T11:00:00.000Z", 1]);
    for (const [name, hour] of [["Older", 10], [" ", 12], ["x".repeat(501), 12]]) await seen(name, hour);
    assert.deepEqual(await named(), ["New Name", "2027-01-01T11:00:00.000Z", 1]);
    await crm.keepName(OTHER, C, { name: "Elsewhere", asOf: "2027-01-02T00:00:00.000Z" });
    await serviceOn("core-b").keepName(T, C, { name: "Elsewhere", asOf: "2027-01-02T00:00:00.000Z" });
    assert.equal((await named())[0], "New Name");
  });
});
