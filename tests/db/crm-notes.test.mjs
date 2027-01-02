// The customer record and notes (W5, CRM step 1), against a real PostgreSQL.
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
const PEOPLE = ["officer", "colleague", "manager", "compliance"];
const C = "42";

const staff = (subject, role, branchIds = [], extra = []) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`, ...extra])
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const colleague = (...branches) => staff("colleague", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const everywhere = (who) => ({ ...who, permissions: [...who.permissions, "crm.all_branches"] });
const without = (who, ...gone) => ({ ...who, permissions: who.permissions.filter((p) => !gone.includes(p)) });

describe("notes about a customer (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_crm_notes_test";
  let pool, crm, core;
  let n = 0;

  const serviceOn = (sourceSystem = "core-a", db = pool) => createCrmService({
    pool: db, sourceSystem,
    customerInCore: async (tenantId, id) => {
      core.asked.push([tenantId, id]);
      return core.answer(id) ? { name: "A. Customer", asOf: "2027-01-01T09:00:00.000Z" } : null;
    }
  });

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "crm_note, crm_assignment, crm_customer, crm_code, audit_event, idempotency_record, staff_user, branch, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const person of PEOPLE) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, $3, $3)`, [randomUUID(), T, person]);
    }
    core = { asked: [], answer: () => true };
    crm = serviceOn();
  });

  const loadBranches = async (...codes) => {
    for (const code of codes) await pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, $2, initcap($2))`, [T, code]);
  };
  const loadCategory = (code, status = "ACTIVE") =>
    pool.query(`INSERT INTO crm_code (tenant_id, list, code, label, status) VALUES ($1, 'NOTE_CATEGORY', $2, $2, $3)`, [T, code, status]);
  const key = (operation = "crm.note_add", id = `key-${n++}-abcdefgh`, at = new Date().toISOString()) =>
    ({ key: id, operation, fingerprint: id, at, correlationId: "corr-1" });
  const add = (who, more = {}, k = key(), customer = C) =>
    crm.addNote(who, T, customer, { text: "Prefers to be called in the morning", level: "STANDARD", category: null, branchCode: null, ...more }, k);
  const wrote = async (...args) => { const made = await add(...args); assert.ok(made.ok, JSON.stringify(made)); return made.value.noteId; };
  const withdraw = (who, id, reason = "Wrong customer", k = key("crm.note_withdraw")) => crm.withdrawNote(who, T, id, reason, k);
  const list = async (who, page = { limit: 100, cursor: null }, customer = C) => {
    const found = await crm.listNotes(who, T, customer, page);
    assert.ok(found.ok, JSON.stringify(found));
    return found.value;
  };
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

  /** Every place a note can show up. */
  async function everyPlace(who, id) {
    const places = {
      list: (await list(who)).notes.some((note) => note.noteId === id),
      open: code(await crm.openNote(who, T, id, "c")) === "ok",
      // A refusal that depends on the note itself means it was seen.
      withdraw: code(await withdraw(who, id, "  ")) !== "crm_note_not_found"
    };
    return places;
  }
  async function check(who, id, expected, message) {
    for (const [place, seen] of Object.entries(await everyPlace(who, id))) assert.equal(seen, expected, `${message}: ${place}`);
  }

  it("reaches everyone with the permission while no branch is loaded", async () => {
    const id = await wrote(officer());
    await check(colleague(), id, true, "no branch on the profile");
    await check(colleague("north"), id, true, "a branch on the profile");
  });

  it("limits every place to the branch where it was written and the one that looks after the customer", async () => {
    await loadBranches("north", "south", "west");
    const id = await wrote(officer("north"));
    await check(colleague("north"), id, true, "where it was written");
    await check(colleague("west", "north"), id, true, "one of several");
    await check(colleague("south"), id, false, "another branch");
    await check(colleague(), id, false, "no branch");
    await check(everywhere(colleague()), id, true, "every branch");
    await check(manager("south"), id, false, "a manager elsewhere");

    await pool.query(`UPDATE crm_customer SET branch_code = 'south'`);
    await check(colleague("south"), id, true, "the customer's branch now, for an old note");
    await check(colleague("north"), id, true, "the writing branch keeps it");
    await check(colleague("west"), id, false, "neither");
    await pool.query(`UPDATE branch SET status = 'RETIRED'`);
    await check(colleague("west"), id, false, "retiring every branch does not open anything");
  });

  it("writing the first note does not make the writer's branch the customer's", async () => {
    await loadBranches("north", "south");
    await wrote(officer("north"));
    const other = await wrote(colleague("south"));
    await check(officer("north"), other, false, "the other branch's note");
    const found = await crm.relationship(officer("north"), T, C, "c");
    assert.deepEqual([found.value.recorded, found.value.branch, found.value.managerSubject, found.value.version], [true, null, null, 0]);
  });

  it("shows a restricted note to its author and to managers only", async () => {
    await loadBranches("north", "south");
    const id = await wrote(officer("north"), { level: "RESTRICTED", text: "Seriously ill" });
    await check(colleague("north"), id, false, "a colleague");
    await check(everywhere(colleague()), id, false, "a colleague with every branch");
    await check(manager("south"), id, false, "a manager elsewhere");
    await check(manager("north"), id, true, "a manager");
    await check(officer("north"), id, true, "the author");
    await check(officer("south"), id, false, "the author, moved to another branch");
    const open = await wrote(colleague("north"));
    assert.deepEqual((await list(colleague("north"), { limit: 1, cursor: null })), { notes: [(await list(colleague("north"))).notes[0]], nextCursor: null },
      "not counted: nothing says another exists");
    assert.equal((await list(colleague("north"))).notes[0].noteId, open);
  });

  it("gives a restricted note's words only when it is opened, and records each opening", async () => {
    await loadBranches("north");
    const made = await add(officer("north"), { level: "RESTRICTED", text: "Seriously ill" });
    const id = made.value.noteId;
    for (const note of [made.value, (await list(manager("north"))).notes[0]]) {
      assert.deepEqual([note.text, note.category, note.branchCode, note.level, note.authorSubject], [null, null, null, "RESTRICTED", "officer"]);
    }
    assert.equal((await audits("crm.restricted_note_opened")).length, 0);
    assert.equal((await crm.openNote(manager("north"), T, id, "corr-9")).value.text, "Seriously ill");
    assert.equal(code(await crm.openNote(colleague("north"), T, id, "corr-9")), "crm_note_not_found");
    assert.equal(code(await withdraw(colleague("north"), id)), "crm_note_not_found");
    const rows = await audits("crm.restricted_note_opened");
    assert.deepEqual(rows.map((r) => [r.actor_id, r.outcome, r.resource_id]), [["manager", "SUCCEEDED", id], ["colleague", "DENIED", id], ["colleague", "DENIED", id]]);

    await crm.openNote(officer("north"), T, await wrote(officer("north")), "c");
    assert.equal((await audits("crm.restricted_note_opened")).length, 3, "an ordinary note leaves none");
    for (const row of (await pool.query(`SELECT to_jsonb(a) AS a FROM audit_event a`)).rows) assert.doesNotMatch(JSON.stringify(row.a), /ill|morning/);
  });

  it("does not show a restricted note when the opening cannot be recorded", async () => {
    const id = await wrote(officer(), { level: "RESTRICTED", text: "Seriously ill" });
    await pool.query(`ALTER TABLE audit_event ADD CONSTRAINT broken CHECK (action <> 'crm.restricted_note_opened') NOT VALID`);
    try {
      await assert.rejects(crm.openNote(manager(), T, id, "c"), /broken/);
    } finally {
      await pool.query(`ALTER TABLE audit_event DROP CONSTRAINT broken`);
    }
  });

  it("withdraws with a reason, and only managers can still read it", async () => {
    await loadBranches("north");
    const id = await wrote(officer("north"));
    assert.equal(code(await withdraw(colleague("north"), id)), "crm_permission");
    assert.equal(code(await withdraw(without(officer("north"), "crm.record"), id)), "crm_permission", "an author who may no longer record");
    assert.equal(code(await withdraw(officer("north"), id, " \n ")), "crm_reason_invalid");
    assert.equal(code(await withdraw(officer("north"), id)), "ok");
    assert.equal(code(await withdraw(manager("north"), id)), "crm_already_final");
    for (const who of [officer("north"), colleague("north")]) {
      for (const note of [(await list(who)).notes[0], (await crm.openNote(who, T, id, "c")).value]) {
        assert.deepEqual([note.text, note.withdrawReason, note.category, note.withdrawnBySubject], [null, null, null, "officer"]);
        assert.ok(note.withdrawnAt);
      }
    }
    const seen = (await list(manager("north"))).notes[0];
    assert.deepEqual([seen.text, seen.withdrawReason], ["Prefers to be called in the morning", "Wrong customer"]);
    assert.equal((await audits("crm.note_withdrawn")).length, 1);
  });

  it("a withdrawn restricted note disappears for its author, who still hears it worked", async () => {
    const id = await wrote(officer(), { level: "RESTRICTED", text: "Seriously ill" });
    const k = key("crm.note_withdraw");
    const first = await withdraw(officer(), id, "Mistake", k);
    assert.equal(first.value.noteId, id);
    assert.deepEqual(await withdraw(officer(), id, "Mistake", k), { ...first, replayed: true });
    assert.equal(code(await withdraw(colleague(), id, "Mistake", k)), "crm_note_not_found", "the same key from someone else");
    await check(officer(), id, false, "the author");
    assert.equal((await list(manager())).notes[0].text, null);
    assert.equal((await crm.openNote(manager(), T, id, "c")).value.withdrawReason, "Mistake");
  });

  it("the database refuses to change or remove a note", async () => {
    await loadBranches("north");
    await loadCategory("SERVICE");
    const id = await wrote(officer("north"), { category: "SERVICE" });
    for (const sql of [
      `UPDATE crm_note SET body = 'x'`, `UPDATE crm_note SET level = 'RESTRICTED'`, `UPDATE crm_note SET branch_code = NULL`, `UPDATE crm_note SET category = NULL`,
      `UPDATE crm_note SET created_at = now()`, `DELETE FROM crm_note`, `TRUNCATE crm_note`, `DELETE FROM crm_customer`, `TRUNCATE crm_customer CASCADE`,
      `UPDATE crm_customer SET customer_number = '7'`, `UPDATE crm_customer SET source_system = 'b'`, `DELETE FROM crm_code`, `UPDATE crm_code SET code = 'OTHER'`,
      `UPDATE crm_note SET withdrawn_at = now()`
    ]) await assert.rejects(pool.query(sql), undefined, sql);
    await withdraw(officer("north"), id);
    await assert.rejects(pool.query(`UPDATE crm_note SET withdraw_reason = 'x'`), /cannot be changed/);
    await assert.rejects(pool.query(`UPDATE crm_note SET withdrawn_by = NULL, withdrawn_at = NULL, withdraw_reason = NULL`), /cannot be changed/);
  });

  it("takes the writer's branch, and asks when there are several", async () => {
    await loadBranches("north", "south");
    const branchOf = async (id) => (await pool.query(`SELECT branch_code FROM crm_note WHERE id = $1`, [id])).rows[0].branch_code;
    assert.equal(await branchOf(await wrote(officer("north"))), "north");
    assert.equal(code(await add(officer("north", "south"))), "crm_branch_required");
    assert.equal(await branchOf(await wrote(officer("north", "south"), { branchCode: "south" })), "south");
    assert.equal(code(await add(officer("north"), { branchCode: "south" })), "crm_branch_not_allowed");
    assert.equal(code(await add(officer())), "crm_branch_not_allowed");
    assert.equal(code(await add({ ...officer(), permissions: [...officer().permissions, "case.all_branches"] }, { branchCode: "south" })), "crm_branch_not_allowed", "every case is not every note");
    assert.equal(await branchOf(await wrote(everywhere(officer()), { branchCode: "south" })), "south");
    assert.equal(code(await add(everywhere(officer()), { branchCode: "nowhere" })), "crm_branch_not_allowed");
  });

  it("needs a category once the institution has one", async () => {
    await wrote(officer());
    assert.equal(code(await add(officer(), { category: "SERVICE" })), "crm_code_unknown");
    await loadCategory("SERVICE");
    await loadCategory("OLD", "RETIRED");
    assert.equal(code(await add(officer())), "crm_category_required");
    assert.equal(code(await add(officer(), { category: "OLD" })), "crm_code_unknown");
    assert.equal((await add(officer(), { category: "SERVICE" })).value.category, "SERVICE");
    assert.deepEqual(await crm.codes(T), { NOTE_CATEGORY: [{ code: "SERVICE", label: "SERVICE" }], CONTACT_METHOD: [] });
    assert.deepEqual(await crm.codes(OTHER), { NOTE_CATEGORY: [], CONTACT_METHOD: [] });
  });

  it("asks the core banking system before the first record only, and saves nothing on no or no answer", async () => {
    core.answer = () => false;
    assert.equal(code(await add(officer())), "crm_customer_unknown");
    core.answer = () => { throw new Error("timeout"); };
    assert.equal(code(await add(officer())), "crm_customer_unchecked");
    assert.deepEqual([await count("crm_customer"), await count("crm_note"), await count("idempotency_record")], [0, 0, 0]);
    core.answer = () => true;
    const k = key();
    await wrote(officer(), {}, k);
    core.answer = () => { throw new Error("down"); };
    core.asked = [];
    await wrote(officer());
    assert.equal((await add(officer(), {}, k)).replayed, true);
    assert.deepEqual(core.asked, [], "a customer already on record works with the core down");
  });

  it("keeps the same number in two source systems apart", async () => {
    await wrote(officer());
    const b = serviceOn("core-b");
    assert.deepEqual((await b.listNotes(officer(), T, C, { limit: 10, cursor: null })).value.notes, []);
    await b.addNote(officer(), T, C, { text: "Other system", level: "STANDARD", category: null, branchCode: null }, key());
    assert.equal(await count("crm_customer"), 2);
    assert.equal((await list(officer())).notes.length, 1);
  });

  it("does a repeated request once, and refuses a key used for something else", async () => {
    const k = key();
    const first = await add(officer(), {}, k);
    const again = await add(officer(), {}, k);
    assert.deepEqual([again.replayed, again.value], [true, first.value]);
    assert.equal(code(await add(officer(), {}, { ...k, fingerprint: "different" })), "idempotency_conflict");
    assert.deepEqual([await count("crm_note"), (await audits("crm.note_added")).length], [1, 1]);
  });

  it("does not repeat a note to someone who may not see it", async () => {
    await loadBranches("north", "south");
    const k = key();
    await wrote(officer("north"), {}, k);
    assert.equal(code(await add(colleague("south"), {}, k)), "crm_note_not_found");
  });

  it("two first notes at the same moment share one customer record", async () => {
    const made = await Promise.all(Array.from({ length: 8 }, (_, i) => add(i % 2 ? officer() : colleague())));
    assert.deepEqual(made.map(code), Array(8).fill("ok"));
    assert.deepEqual([await count("crm_customer"), await count("crm_note")], [1, 8]);
  });

  it("one key sent several times at once writes one note", async () => {
    const k = key();
    const made = await Promise.all(Array.from({ length: 5 }, () => add(officer(), {}, k)));
    assert.deepEqual(new Set(made.map((m) => m.value.noteId)).size, 1);
    assert.equal(await count("crm_note"), 1);
  });

  it("of two withdrawals at the same moment, one wins", async () => {
    const id = await wrote(officer());
    const done = await Promise.all([withdraw(officer(), id, "First"), withdraw(manager(), id, "Second")]);
    assert.deepEqual(done.map(code).sort(), ["crm_already_final", "ok"]);
    assert.equal((await audits("crm.note_withdrawn")).length, 1);
  });

  it("lists newest first, one page at a time, without gaps or repeats", async () => {
    const at = "2027-01-01T10:00:00.000Z";
    for (let i = 0; i < 7; i += 1) await wrote(officer(), { level: i % 3 === 2 ? "RESTRICTED" : "STANDARD" }, key("crm.note_add", undefined, i < 4 ? at : `2027-01-01T11:00:0${i}.000Z`));
    const all = (await list(manager())).notes;
    assert.equal(all.length, 7);
    assert.deepEqual(all.map((x) => x.createdAt), all.map((x) => x.createdAt).sort().reverse());
    for (const [who, expected] of [[manager(), 7], [colleague(), 5]]) {
      const ids = [];
      let cursor = null;
      do {
        const page = await list(who, { limit: 2, cursor });
        ids.push(...page.notes.map((x) => x.noteId));
        cursor = page.nextCursor;
      } while (cursor !== null);
      assert.equal(ids.length, expected);
      assert.deepEqual(ids, all.map((x) => x.noteId).filter((x) => ids.includes(x)));
    }
  });

  it("refuses without each permission, for another institution, and for someone with no staff record", async () => {
    const id = await wrote(officer());
    const page = { limit: 10, cursor: null };
    for (const who of [staff("compliance", "compliance_officer"), without(officer(), "crm.view"), without(officer(), "customer.read"), { ...officer(), tenantId: OTHER }]) {
      assert.deepEqual([
        code(await crm.listNotes(who, T, C, page)), code(await crm.relationship(who, T, C, "c")), code(await add(who)),
        code(await crm.openNote(who, T, id, "c")), code(await withdraw(who, id))
      ], Array(5).fill("crm_permission"));
    }
    assert.equal(code(await add(without(officer(), "crm.record"))), "crm_permission");
    assert.equal(code(await crm.openNote({ ...manager(), tenantId: OTHER }, OTHER, id, "c")), "crm_note_not_found");
    assert.deepEqual((await crm.listNotes({ ...manager(), tenantId: OTHER }, OTHER, C, page)).value.notes, []);
    assert.equal(code(await add({ ...officer(), subject: "stranger" })), "unknown_actor");
    assert.equal(await count("crm_note"), 1);
  });

  it("records each look at who looks after a customer, and names the branch", async () => {
    await loadBranches("north");
    assert.deepEqual((await crm.relationship(officer(), T, "77", "c")).value, {
      customerNumber: "77", recorded: false, branch: null, managerSubject: null, since: null, name: null, nameAsOf: null, version: 0
    });
    await wrote(officer("north"));
    await pool.query(`UPDATE crm_customer SET branch_code = 'north', version = 1`);
    assert.deepEqual((await crm.relationship(officer(), T, C, "c")).value, {
      customerNumber: C, recorded: true, branch: { code: "north", label: "North" }, managerSubject: null, since: null,
      name: "A. Customer", nameAsOf: "2027-01-01T09:00:00.000Z", version: 1
    });
    assert.deepEqual((await audits("customer.relationship_opened")).map((r) => [r.resource_type, r.resource_id, r.actor_id]), [["CUSTOMER", "77", "officer"], ["CUSTOMER", C, "officer"]]);
  });
});
