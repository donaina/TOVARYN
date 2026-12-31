// Who can see a case, in every place one can show up (W5.1), against a real PostgreSQL.
// Rules: docs/11-Build-Packs/case-management/r1/permissions.md
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { parseMasterKeys } from "../../apps/api/src/domain/document-crypto.ts";
import { createCaseListStore } from "../../apps/api/src/persistence/case-list-store.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { createDocumentAccess } from "../../apps/api/src/persistence/document-access.ts";
import { createDocumentService } from "../../apps/api/src/persistence/document-service.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const PEOPLE = ["officer", "colleague", "manager", "compliance"];

const staff = (subject, role, branchIds = [], extra = [], overrides = {}) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`, ...extra]), ...overrides
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const everywhere = (who) => ({ ...who, permissions: [...who.permissions, "case.all_branches"] });
const ALL = { limit: 50, cursor: null };

describe("who can see a case (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_case_visibility_test";
  let pool, cases, documents, lists;
  let n = 0;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "outbox_event, audit_event, idempotency_record, case_evidence, operational_request, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const person of PEOPLE) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, $3, $3)`, [randomUUID(), T, person]);
    }
    await pool.query(`INSERT INTO document_type (tenant_id, code, label, classification) VALUES ($1, 'letter', 'Letter', 'CONFIDENTIAL')`, [T]);
    const objects = new Map();
    const store = { putOnce: async (k, b) => { objects.set(k, Buffer.from(b)); }, get: async (k) => objects.get(k) };
    const access = createDocumentAccess(pool, async () => false);
    documents = createDocumentService({ pool, store, access, keys: parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`) });
    cases = createCaseService(pool, access);
    lists = createCaseListStore(pool);
  });

  const loadBranches = (...codes) => Promise.all(codes.map((code) =>
    pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, $2, initcap($2))`, [T, code])));
  const loadType = (code, restricted, status = "ACTIVE") =>
    pool.query(`INSERT INTO case_type (tenant_id, code, label, kind, restricted, status) VALUES ($1, $2, $2, 'STANDARD', $3, $4)`, [T, code, restricted, status]);
  /** Written straight to the table, so each test starts from exactly the case it names. */
  async function given({ branch = null, restricted = false, assignee = null, status = "NEW", customer = null } = {}) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO case_record (id, tenant_id, case_type, summary, status, opened_by, branch_code, restricted, assignee_subject, customer_reference, resolved_at, closed_at)
       SELECT $1, $2, 'ACCOUNT_QUERY', 'Secret words', $3::text, id, $4, $5, $6, $7,
              CASE WHEN $3::text = 'CLOSED' THEN now() END, CASE WHEN $3::text = 'CLOSED' THEN now() END
         FROM staff_user WHERE external_subject = 'officer'`,
      [id, T, status, branch, restricted, assignee, customer]
    );
    return id;
  }
  const key = (operation = "case.any", id = `key-${n++}-abcdefgh`, fingerprint = id) => ({ key: id, operation, fingerprint, at: new Date().toISOString(), correlationId: "corr-1" });
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;
  const events = async () => (await pool.query(`SELECT * FROM outbox_event WHERE event_type = 'case.status.changed' ORDER BY created_at, id`)).rows;
  const open = (who, extra = {}, k = key("case.create")) => cases.create(who, T, { caseType: "ACCOUNT_QUERY", summary: "Secret words", ...extra }, k);
  const move = (who, id, branchCode, version = 0, k = key("case.branch")) =>
    cases.command(who, T, id, { type: "move_branch", actor: who.subject, branchCode, reason: "Private reason", expectedVersion: version, at: new Date().toISOString() }, k);
  const paperOn = async (who, id) => {
    const made = await documents.create(who, T, { documentType: "letter", title: "Paper", link: { linkedType: "CASE", linkedId: id }, originalName: "a.pdf", issueDate: null, expiryDate: null }, key("document.create"), "c");
    return made;
  };

  /** Every place a case can show up. Each answers "seen" or how it refused. */
  async function everyPlace(who, id, paper) {
    const link = { linkedType: "CASE", linkedId: id };
    const query = { link: null, documentType: null, checkState: null, expiresBefore: null, ...ALL };
    const at = new Date().toISOString();
    const has = (page) => page.cases.some((c) => c.state.caseId === id);
    const seen = (yes) => (yes ? "seen" : "hidden");
    const version = async () => (await pool.query(`SELECT version FROM case_record WHERE id = $1`, [id])).rows[0].version;
    const act = (result) => (result.ok ? "seen" : result.error.code === "not_found" ? "hidden" : result.error.code);
    const command = async (cmd) => act(await cases.command(who, T, id, { actor: who.subject, expectedVersion: await version(), at, ...cmd }, key()));
    const list = await documents.list(who, T, query);
    const byCase = await documents.list(who, T, { ...query, link });
    return {
      read: seen(await cases.get(who, T, id)),
      list: seen(has(await cases.list(who, { tenantId: T, ...ALL }))),
      customer: seen(has(await cases.list(who, { tenantId: T, ...ALL, customerReference: "C1" }))),
      comments: seen(await cases.listComments(who, { tenantId: T, caseId: id, ...ALL })),
      evidence: seen(await cases.listEvidence(who, { tenantId: T, caseId: id, ...ALL })),
      comment: act(await cases.addComment(who, T, id, { body: "Hello" }, key())),
      addEvidence: act(await cases.addEvidence(who, T, id, { documentReference: randomUUID(), title: "Paper" }, key())),
      start: await command({ type: "transition", targetStatus: "RESOLVED", note: "Done" }),
      document: seen(await documents.get(who, T, paper)),
      documentList: seen(list.value.items.some((d) => d.documentId === paper)),
      documentsOfCase: seen(byCase.ok),
      attach: (await paperOn(who, id)).ok ? "seen" : "hidden"
    };
  }

  const boss = everywhere(staff("manager", "operations_manager"));
  async function check(who, given_, expected, message) {
    const id = await given({ customer: "C1", ...given_ });
    const paper = (await paperOn(boss, id)).value.documentId;
    const places = await everyPlace(who, id, paper);
    for (const [place, answer] of Object.entries(places)) assert.equal(answer, expected, `${message}: ${place}`);
  }

  it("keeps today's behaviour while no branch is loaded", async () => {
    await check(officer(), {}, "seen", "no branch on the profile");
    await check(officer("north"), {}, "seen", "a branch on the profile");
  });

  it("limits every place to the branches on the profile", async () => {
    await loadBranches("north", "south", "west");
    for (const [name, who, branch, expected] of [
      ["one branch, its own", officer("north"), "north", "seen"],
      ["one branch, another", officer("north"), "south", "hidden"],
      ["several, one of them", officer("north", "south"), "south", "seen"],
      ["several, another", officer("north", "south"), "west", "hidden"],
      ["all branches", everywhere(officer()), "west", "seen"],
      ["all branches, no branch on the case", everywhere(officer()), null, "seen"],
      ["one branch, no branch on the case", officer("north"), null, "hidden"],
      ["no branch at all", officer(), "north", "hidden"],
      ["no branch at all, none on the case", officer(), null, "hidden"],
      ["assigned, but in another branch", officer("north"), "south", "hidden"]
    ]) {
      await check(who, { branch, assignee: name.startsWith("assigned") ? "officer" : null }, expected, name);
    }
  });

  it("keeps the branch check on after every branch is retired, and refuses to empty the list", async () => {
    await loadBranches("north");
    await pool.query(`UPDATE branch SET status = 'RETIRED'`);
    await check(officer(), { branch: "north" }, "hidden", "retired list");
    await check(officer("north"), { branch: "north" }, "seen", "retired branch, own");
    for (const table of ["branch", "case_type"]) {
      await loadType(`X_${table.toUpperCase()}`, false);
      await assert.rejects(pool.query(`DELETE FROM ${table}`), /cannot be changed this way/);
      await assert.rejects(pool.query(`TRUNCATE ${table} CASCADE`));
    }
  });

  it("hides a restricted case in every place, from everyone but those allowed", async () => {
    await check(officer(), { restricted: true }, "hidden", "the officer who opened it");
    await check(officer(), { restricted: true, assignee: "colleague" }, "hidden", "given to someone else");
    await check(officer(), { restricted: true, assignee: "officer" }, "seen", "given to them");
    await check(manager(), { restricted: true }, "seen", "manager");
    await loadBranches("north", "south");
    await check(manager("north"), { restricted: true, branch: "south" }, "hidden", "manager of another branch");
    await check(everywhere(officer()), { restricted: true, branch: "south" }, "hidden", "all branches is not enough");
    await check(officer("north"), { restricted: true, branch: "south", assignee: "officer" }, "hidden", "given to them across branches");
  });

  it("lets compliance read restricted cases, and other institutions nothing", async () => {
    const id = await given({ restricted: true });
    assert.ok(await cases.get(staff("compliance", "compliance_officer"), T, id));
    const outsider = staff("officer", "platform_administrator", [], [], { tenantId: OTHER });
    assert.equal(await cases.get(outsider, T, id), null);
    assert.equal(await cases.get(outsider, OTHER, id), null);
    assert.equal((await cases.list(outsider, { tenantId: T, ...ALL })).cases.length, 0);
  });

  it("ends an earlier person's access when a restricted case is given to someone else", async () => {
    const id = await given({ restricted: true, assignee: "officer" });
    assert.ok(await cases.get(officer(), T, id));
    const at = new Date().toISOString();
    assert.equal(code(await cases.command(manager(), T, id, { type: "assign", actor: "manager", assigneeSubject: "colleague", expectedVersion: 0, at }, key())), "ok");
    assert.equal(await cases.get(officer(), T, id), null);
  });

  it("leaves hidden cases out of a page without shortening it", async () => {
    await loadBranches("north", "south");
    for (let i = 0; i < 6; i += 1) await given({ branch: i % 2 ? "north" : "south" });
    const who = officer("north");
    const first = await cases.list(who, { tenantId: T, limit: 2, cursor: null });
    assert.equal(first.cases.length, 2);
    const second = await cases.list(who, { tenantId: T, limit: 2, cursor: first.nextCursor });
    assert.deepEqual([second.cases.length, second.nextCursor], [1, null]);
    assert.equal((await cases.list(everywhere(who), { tenantId: T, ...ALL, branchCode: "south" })).cases.length, 3);
    assert.equal((await cases.list(who, { tenantId: T, ...ALL, branchCode: "south" })).cases.length, 0);
  });

  it("records every opening of a restricted case and every refusal, and shows nothing if it cannot", async () => {
    const id = await given({ restricted: true });
    await cases.get(manager(), T, id, "corr-9");
    await cases.get(officer(), T, id, "corr-9");
    await cases.listComments(officer(), { tenantId: T, caseId: id, ...ALL });
    await cases.listEvidence(manager(), { tenantId: T, caseId: id, ...ALL });
    await cases.addComment(officer(), T, id, { body: "x" }, key());
    await move(manager(), await given({}), "nowhere"); // An ordinary case leaves no such record.
    const rows = await audits("case.restricted_access");
    assert.deepEqual(rows.map((r) => [r.actor_id, r.outcome, r.metadata.part, r.event_type]), [
      ["manager", "SUCCEEDED", "case", "DATA_ACCESS"], ["officer", "DENIED", "case", "DATA_ACCESS"],
      ["officer", "DENIED", "comments", "DATA_ACCESS"], ["manager", "SUCCEEDED", "evidence", "DATA_ACCESS"],
      ["officer", "DENIED", "add_comment", "DATA_ACCESS"]
    ]);
    assert.ok(rows.every((r) => r.resource_id === id));
    assert.equal(rows[0].correlation_id, "corr-9");

    await pool.query(`ALTER TABLE audit_event ADD CONSTRAINT refuse_for_test CHECK (action <> 'case.restricted_access') NOT VALID`);
    try {
      await assert.rejects(cases.get(manager(), T, id));
    } finally {
      await pool.query(`ALTER TABLE audit_event DROP CONSTRAINT refuse_for_test`);
    }
  });

  // ── Opening ────────────────────────────────────────────────────────────────

  it("accepts any code with no active type, then only active ones", async () => {
    await loadType("OLD_TYPE", false, "RETIRED");
    assert.equal(code(await open(officer(), { caseType: "ANYTHING" })), "ok");
    await loadType("ACCOUNT_QUERY", false);
    assert.equal(code(await open(officer())), "ok");
    for (const caseType of ["ANYTHING", "OLD_TYPE"]) assert.equal(code(await open(officer(), { caseType })), "case_type_unknown");
    assert.deepEqual((await lists.caseTypes(T)).map((t) => t.code), ["ACCOUNT_QUERY"]);
    assert.deepEqual(await lists.caseTypes(OTHER), []);
    await assert.rejects(pool.query(`INSERT INTO case_type (tenant_id, code, label, kind) VALUES ($1, 'COMPLAINT', 'Complaint', 'COMPLAINT')`, [T]), /case_type_complaint_not_ready/);
    await pool.query(`INSERT INTO case_type (tenant_id, code, label, kind) VALUES ($1, 'FORGOT', 'Forgot', 'STANDARD')`, [T]);
    assert.equal((await pool.query(`SELECT restricted FROM case_type WHERE code = 'FORGOT'`)).rows[0].restricted, true);
  });

  it("gives a new case the officer's branch, or asks which", async () => {
    await loadBranches("north", "south", "west");
    await pool.query(`UPDATE branch SET status = 'RETIRED' WHERE code = 'west'`);
    const branch = async (r) => (r.ok ? r.view.state.branchCode : r.error.code);
    for (const [who, asked, expected] of [
      [officer("north"), undefined, "north"],
      [officer("north"), "north", "north"],
      [officer("north"), "south", "branch_not_allowed"],
      [officer("north", "south"), undefined, "branch_required"],
      [officer("north", "south"), "south", "south"],
      [officer("north", "west"), undefined, "north"],
      [officer("west"), undefined, "branch_not_allowed"],
      [officer("elsewhere"), undefined, "branch_not_allowed"],
      [officer(), undefined, "branch_not_allowed"],
      [everywhere(officer()), undefined, "branch_required"],
      [everywhere(officer()), "south", "south"],
      [everywhere(officer()), "west", "branch_not_allowed"]
    ]) {
      assert.equal(await branch(await open(who, asked === undefined ? {} : { branchCode: asked })), expected, `${who.branchIds} asked ${asked}`);
    }
    const names = async (who) => (await lists.branches(who, T)).map((b) => `${b.code}${b.mine ? "" : "*"}`);
    assert.deepEqual(await names(officer("north", "west")), ["north"]);
    assert.deepEqual(await names(officer()), []);
    assert.deepEqual(await names(everywhere(officer())), ["north", "south"]);
    assert.deepEqual(await names(manager("north")), ["north", "south*"], "a case can be moved there");
  });

  it("gives whoever opens a restricted case only its ID, type and time, also when repeated later", async () => {
    await loadType("ACCOUNT_QUERY", true);
    const k = key("case.create");
    const first = await open(officer(), {}, k);
    assert.equal(first.view, null);
    assert.deepEqual(Object.keys(first.receipt).sort(), ["caseId", "caseType", "openedAt"]);
    const { caseId } = first.receipt;
    await pool.query(`UPDATE case_record SET case_type = case_type, summary = 'Changed since' WHERE id = $1`, [caseId]);
    const again = await open(officer(), {}, k);
    assert.deepEqual([again.view, again.receipt, again.replayed], [null, first.receipt, true]);
    assert.equal(code(await open({ ...officer(), subject: "colleague" }, {}, k)), "not_found", "someone else's key");
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_record`)).rows[0].n, 1);

    await pool.query(`UPDATE case_type SET restricted = false`);
    assert.equal(await cases.get(officer(), T, caseId), null, "loosening the type later reveals nothing");
    const allowed = await open({ ...officer(), permissions: [...officer().permissions, "case.view_restricted"] });
    assert.ok(allowed.view);
  });

  it("replays a comment or evidence only to someone who can still see the case", async () => {
    const id = await given({ restricted: true, assignee: "officer" });
    const [c, e] = [key("case.comment"), key("case.evidence")];
    const comment = () => cases.addComment(officer(), T, id, { body: "Mine" }, c);
    const evidence = () => cases.addEvidence(officer(), T, id, { documentReference: "D-1", title: "Paper" }, e);
    assert.deepEqual([code(await comment()), code(await evidence())], ["ok", "ok"]);
    assert.equal((await comment()).replayed, true);
    await pool.query(`UPDATE case_record SET assignee_subject = NULL WHERE id = $1`, [id]);
    assert.deepEqual([code(await comment()), code(await evidence())], ["not_found", "not_found"]);
  });

  // ── Moving ─────────────────────────────────────────────────────────────────

  it("moves a case once, clears the person, and keeps the reason out of the audit trail", async () => {
    await loadBranches("north", "south");
    const id = await given({ branch: "north", assignee: "officer", status: "ASSIGNED" });
    const who = manager("north", "south");
    const k = key("case.branch");
    const moved = await move(who, id, "south", 0, k);
    const { state } = moved.view;
    assert.deepEqual([state.branchCode, state.assigneeSubject, state.status, state.version], ["south", null, "ASSIGNED", 1]);
    assert.equal((await move(who, id, "south", 0, k)).replayed, true);
    const { comments } = await cases.listComments(who, { tenantId: T, caseId: id, ...ALL });
    assert.deepEqual(comments.map((c) => [c.purpose, c.body, c.authorSubject]), [["BRANCH_MOVED", "Private reason", "manager"]]);
    const [entry, ...more] = await audits("case.branch_moved");
    assert.equal(more.length, 0);
    assert.deepEqual([entry.before_state.branch_code, entry.after_state.branch_code, entry.metadata], ["north", "south", { reason_given: true, comment_id: entry.metadata.comment_id }]);
    assert.doesNotMatch(JSON.stringify(entry), /Private reason/);
    assert.equal((await events()).length, 0, "moving is not a status change");
  });

  it("gives only the ID to a mover who loses sight of the case, also when repeated", async () => {
    await loadBranches("north", "south");
    const id = await given({ branch: "north" });
    const k = key("case.branch");
    for (const replayed of [undefined, true]) {
      const result = await move(manager("north"), id, "south", 0, k);
      assert.deepEqual([result.view, result.receipt, result.replayed], [null, { caseId: id }, replayed]);
    }
    assert.equal(await cases.get(manager("north"), T, id), null);
  });

  it("refuses a move that is not allowed or makes no sense, and changes nothing", async () => {
    await loadBranches("north", "south", "west");
    await pool.query(`UPDATE branch SET status = 'RETIRED' WHERE code = 'west'`);
    const id = await given({ branch: "north" });
    assert.equal(code(await move(officer("north"), id, "south")), "missing_permission");
    assert.equal(code(await move(manager("south"), id, "south")), "not_found");
    for (const [to, expected] of [["north", "branch_unchanged"], ["west", "branch_unknown"], ["nowhere", "branch_unknown"]]) {
      assert.equal(code(await move(manager("north"), id, to)), expected, to);
    }
    assert.equal(code(await move(manager("north"), id, "south", 7)), "version_conflict");
    const { rows } = await pool.query(`SELECT branch_code, version FROM case_record WHERE id = $1`, [id]);
    assert.deepEqual(rows, [{ branch_code: "north", version: 0 }]);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM case_comment`)).rows[0].n, 0);
  });

  it("gives an older, closed case a branch without reopening it", async () => {
    await loadBranches("north");
    const id = await given({ status: "CLOSED" });
    assert.equal(code(await move(manager("north"), id, "north")), "not_found");
    assert.equal((await move(boss, id, "north")).view.state.status, "CLOSED");
    assert.ok(await cases.get(officer("north"), T, id));
  });

  it("lets one of two people moving a case at the same moment win", async () => {
    await loadBranches("north", "south", "west");
    const id = await given({ branch: "north" });
    const who = manager("north", "south", "west");
    const results = await Promise.all([move(who, id, "south"), move(who, id, "west")]);
    assert.deepEqual(results.map(code).sort(), ["ok", "version_conflict"]);
    assert.equal((await audits("case.branch_moved")).length, 1);
  });

  it("does not let a comment land on a case that moved away while it was being written", async () => {
    await loadBranches("north", "south");
    const id = await given({ branch: "north" });
    const mover = await pool.connect();
    try {
      await mover.query("BEGIN");
      await mover.query(`UPDATE case_record SET branch_code = 'south', version = version + 1 WHERE id = $1`, [id]);
      const waiting = cases.addComment(officer("north"), T, id, { body: "Late" }, key());
      const early = await Promise.race([waiting, new Promise((r) => { setTimeout(r, 200, "waiting"); })]);
      assert.equal(early, "waiting", "the comment waits for the move");
      await mover.query("COMMIT");
      assert.equal(code(await waiting), "not_found");
    } finally {
      mover.release();
    }
  });

  // ── Event ──────────────────────────────────────────────────────────────────

  it("announces opening and status changes, with no text, and never for a restricted case", async () => {
    const { view } = await open(officer());
    const id = view.state.caseId;
    const at = new Date().toISOString();
    const run = (who, cmd, version) => cases.command(who, T, id, { actor: who.subject, at, expectedVersion: version, ...cmd }, key());
    await run(manager(), { type: "assign", assigneeSubject: "officer" }, 0);
    await run(manager(), { type: "assign", assigneeSubject: "colleague" }, 1); // Same status: nothing to announce.
    await run(officer(), { type: "transition", targetStatus: "RESOLVED", note: "Secret note" }, 2);
    const sent = await events();
    assert.deepEqual(sent.map((e) => e.payload), [[null, "NEW"], ["NEW", "ASSIGNED"], ["ASSIGNED", "RESOLVED"]].map(([from_status, to_status]) =>
      ({ case_id: id, kind: "STANDARD", from_status, to_status })));
    assert.deepEqual([sent[0].aggregate_type, sent[0].aggregate_id, sent[0].correlation_id], ["CASE", id, "corr-1"]);

    await loadType("ACCOUNT_QUERY", true);
    const hidden = (await open(officer())).receipt.caseId;
    await cases.command(manager(), T, hidden, { type: "transition", actor: "manager", targetStatus: "IN_PROGRESS", expectedVersion: 0, at }, key());
    assert.equal((await events()).length, 3);
  });
});
