// Teams, taking a case, priority, escalation and list filters (W5.2), against a
// real PostgreSQL. Rules: docs/11-Build-Packs/case-management/r1/
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { createCaseListStore } from "../../apps/api/src/persistence/case-list-store.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const ALL = { limit: 50, cursor: null };
const DAY = 86_400_000;

const staff = (subject, role, branchIds = [], overrides = {}) => ({
  subject, tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`]), ...overrides
});
const officer = (...branches) => staff("officer", "operations_officer", branches);
const colleague = (...branches) => staff("colleague", "operations_officer", branches);
const manager = (...branches) => staff("manager", "operations_manager", branches);
const compliance = () => staff("compliance", "compliance_officer");

describe("teams, taking, escalating and case lists (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_case_teams_test";
  let pool, cases, lists, cards, fraud, foreign;
  let n = 0;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "outbox_event, audit_event, idempotency_record, case_evidence, operational_request, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const person of ["officer", "colleague", "manager", "compliance", "leaver"]) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, $3, $3)`, [randomUUID(), T, person]);
    }
    cards = await team("CARDS");
    fraud = await team("FRAUD");
    foreign = await team("CARDS", OTHER);
    await join(cards, "officer");
    cases = createCaseService(pool);
    lists = createCaseListStore(pool);
  });

  const team = async (name, tenant = T) =>
    (await pool.query(`INSERT INTO staff_team (tenant_id, code, label) VALUES ($1, $2, initcap($2)) RETURNING id`, [tenant, name])).rows[0].id;
  const join = (id, person) => pool.query(
    `INSERT INTO staff_team_member (tenant_id, team_id, staff_user_id) SELECT $1, $2, id FROM staff_user WHERE external_subject = $3`, [T, id, person]);
  const leave = (id, person) => pool.query(
    `UPDATE staff_team_member SET removed_at = now() WHERE team_id = $1 AND staff_user_id = (SELECT id FROM staff_user WHERE external_subject = $2)`, [id, person]);
  const retire = (id) => pool.query(`UPDATE staff_team SET status = 'RETIRED' WHERE id = $1`, [id]);
  const branches = () => pool.query(`INSERT INTO branch (tenant_id, code, label) VALUES ($1, 'north', 'North'), ($1, 'south', 'South')`, [T]);

  async function given(columns = {}) {
    const row = { id: randomUUID(), tenant_id: T, case_type: "ACCOUNT_QUERY", summary: "Secret words", status: "NEW", ...columns };
    const done = row.status === "RESOLVED" || row.status === "CLOSED";
    if (done) row.resolved_at ??= new Date();
    if (row.status === "CLOSED") row.closed_at ??= new Date();
    const names = Object.keys(row);
    await pool.query(
      `INSERT INTO case_record (${names.join(", ")}, opened_by)
       VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")}, (SELECT id FROM staff_user WHERE external_subject = 'manager'))`,
      Object.values(row)
    );
    return row.id;
  }
  const key = (operation = "case.any") => { const id = `key-${n++}-abcdefgh`; return { key: id, operation, fingerprint: id, at: new Date().toISOString(), correlationId: "corr-1" }; };
  const run = (who, id, command, version = 0, k = key()) =>
    cases.command(who, T, id, { actor: who.subject, at: new Date().toISOString(), expectedVersion: version, ...command }, k);
  const take = (who, id, version, k) => run(who, id, { type: "take" }, version, k);
  const toTeam = (id, teamId, version, who = manager()) => run(who, id, { type: "assign_team", teamId }, version);
  const escalate = (who, id, version, k) => run(who, id, { type: "escalate", reason: "Private reason" }, version, k);
  const code = (r) => (r.ok ? "ok" : r.error.code);
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;
  const stored = async (id) => (await pool.query(`SELECT assignee_subject, team_id, status, priority, version FROM case_record WHERE id = $1`, [id])).rows[0];

  // ── Teams ──────────────────────────────────────────────────────────────────

  it("lists active teams of this institution and says which are the caller's", async () => {
    await retire(await team("OLD"));
    const names = async (who, tenant = T) => (await lists.teams(who, tenant)).map((t) => `${t.label}${t.mine ? "*" : ""}`);
    assert.deepEqual(await names(officer()), ["Cards*", "Fraud"]);
    assert.deepEqual(await names(colleague()), ["Cards", "Fraud"]);
    await leave(cards, "officer");
    assert.deepEqual(await names(officer()), ["Cards", "Fraud"]);
    await join(cards, "officer");
    assert.deepEqual(await names(officer()), ["Cards*", "Fraud"], "someone can come back");
    // The same sign-in name in another institution is another person.
    assert.deepEqual(await names({ ...officer(), tenantId: OTHER }, OTHER), ["Cards"]);
  });

  it("keeps teams and memberships, one current row each, inside one institution", async () => {
    await assert.rejects(join(cards, "officer"), /staff_team_member_current_idx/);
    await assert.rejects(join(foreign, "officer"), /foreign key/);
    await assert.rejects(given({ team_id: foreign }), /case_record_team_fk/);
    for (const table of ["staff_team", "staff_team_member"]) {
      await assert.rejects(pool.query(`DELETE FROM ${table}`), /cannot be changed this way/);
      await assert.rejects(pool.query(`TRUNCATE ${table} CASCADE`));
    }
  });

  it("gives a case to a team, clearing the person and keeping the status", async () => {
    const id = await given({ assignee_subject: "colleague", status: "IN_PROGRESS" });
    const { state } = (await toTeam(id, cards)).view;
    assert.deepEqual([state.teamId, state.assigneeSubject, state.status, state.version], [cards, null, "IN_PROGRESS", 1]);
    const person = await run(manager(), id, { type: "assign", assigneeSubject: "colleague" }, 1);
    assert.deepEqual([person.view.state.teamId, person.view.state.assigneeSubject], [cards, "colleague"], "the team stays");
    const [entry] = await audits("case.assigned");
    assert.deepEqual([entry.before_state.team_id, entry.after_state.team_id, entry.metadata], [null, cards, { reassignment: true }]);
  });

  it("refuses an unknown, retired or foreign team, and a caller who may not assign", async () => {
    const id = await given();
    await retire(fraud);
    for (const other of [fraud, foreign, randomUUID()]) assert.equal(code(await toTeam(id, other)), "team_unknown");
    assert.equal(code(await toTeam(id, cards, 0, officer())), "missing_permission");
    assert.equal((await stored(id)).version, 0);
  });

  it("shows a restricted case to the current team only", async () => {
    const id = await given({ restricted: true, team_id: cards });
    const sees = async (who) => (await cases.get(who, T, id)) !== null;
    const lists_ = async (who) => (await cases.list(who, { tenantId: T, ...ALL })).cases.length === 1;
    assert.deepEqual([await sees(officer()), await lists_(officer())], [true, true], "a member");
    assert.deepEqual([await sees(colleague()), await lists_(colleague())], [false, false], "not a member");
    assert.equal(await sees({ ...officer(), tenantId: OTHER }), false, "the same name elsewhere");
    await leave(cards, "officer");
    assert.deepEqual([await sees(officer()), await lists_(officer())], [false, false], "someone who left");
    await join(cards, "officer");
    await toTeam(id, fraud);
    assert.equal(await sees(officer()), false, "after it went to another team");
  });

  it("never lets a team reach across branches", async () => {
    await branches();
    const id = await given({ branch_code: "south", team_id: cards, restricted: true });
    assert.equal(await cases.get(officer("north"), T, id), null);
    assert.equal(code(await take(officer("north"), id)), "not_found");
    assert.equal((await cases.list(officer("north"), { tenantId: T, ...ALL, teamId: "mine" })).cases.length, 0);
    assert.ok(await cases.get(officer("south"), T, id));
  });

  it("clears the team when a case moves to another branch", async () => {
    await branches();
    const id = await given({ branch_code: "north", team_id: cards });
    const moved = await run(manager("north", "south"), id, { type: "move_branch", branchCode: "south", reason: "Moved" });
    assert.equal(moved.view.state.teamId, null);
  });

  // ── Take ───────────────────────────────────────────────────────────────────

  it("lets someone take a case from their team or from nobody, once", async () => {
    for (const team_id of [cards, null]) {
      const id = await given({ team_id });
      const k = key("case.take");
      const { state } = (await take(officer(), id, 0, k)).view;
      assert.deepEqual([state.assigneeSubject, state.teamId, state.status], ["officer", team_id, "ASSIGNED"]);
      assert.equal((await take(officer(), id, 0, k)).replayed, true);
      assert.equal((await stored(id)).version, 1);
    }
    assert.equal((await audits("case.taken")).length, 2);
    const working = await given({ status: "IN_PROGRESS" });
    assert.equal((await take(officer(), working)).view.state.status, "IN_PROGRESS");
  });

  it("refuses to take a colleague's case, another team's, a finished one, or without permission", async () => {
    const theirs = await given({ assignee_subject: "colleague", status: "ASSIGNED" });
    assert.equal(code(await take(officer(), theirs)), "already_taken");
    assert.equal(code(await take(officer(), theirs, 7)), "already_taken", "also when the page was old");
    assert.equal(code(await take(officer(), await given({ team_id: fraud }))), "not_your_team");
    assert.equal(code(await take(manager(), await given({ team_id: fraud }))), "not_your_team", "a manager assigns instead");
    for (const status of ["RESOLVED", "CLOSED"]) assert.equal(code(await take(officer(), await given({ status }))), "invalid_transition");
    assert.equal(code(await take(compliance(), await given())), "missing_permission");
    assert.equal(code(await take(officer(), await given({ restricted: true }))), "not_found");
    assert.equal(code(await take(staff("stranger", "operations_officer"), await given())), "unknown_actor");
    await pool.query(`UPDATE staff_user SET status = 'DISABLED' WHERE external_subject = 'colleague'`);
    assert.equal(code(await take(colleague(), await given())), "unknown_actor");
  });

  it("lets one of two people taking a case at the same moment win", async () => {
    await join(cards, "colleague");
    for (let round = 0; round < 8; round += 1) {
      const id = await given({ team_id: cards });
      const results = await Promise.all([take(officer(), id), take(colleague(), id)]);
      assert.deepEqual(results.map(code).sort(), ["already_taken", "ok"]);
      const winner = results.find((r) => r.ok).view.state.assigneeSubject;
      assert.equal((await stored(id)).assignee_subject, winner);
    }
    assert.equal((await audits("case.taken")).length, 8, "the one who lost leaves no record");
  });

  // ── Priority and escalation ────────────────────────────────────────────────

  it("changes priority, and refuses the same one or a finished case", async () => {
    const id = await given();
    assert.equal((await run(officer(), id, { type: "priority", priority: "LOW" })).view.state.priority, "LOW");
    assert.equal(code(await run(officer(), id, { type: "priority", priority: "LOW" }, 1)), "priority_unchanged");
    assert.equal(code(await run(officer(), id, { type: "priority", priority: "HIGH" }, 0)), "version_conflict");
    assert.equal(code(await run(compliance(), id, { type: "priority", priority: "HIGH" }, 1)), "missing_permission");
    assert.equal(code(await run(officer(), await given({ status: "CLOSED" }), { type: "priority", priority: "HIGH" })), "invalid_transition");
    const [entry] = await audits("case.priority_changed");
    assert.deepEqual([entry.before_state.priority, entry.after_state.priority], ["NORMAL", "LOW"]);
  });

  const typeEscalatesTo = (id) => pool.query(
    `INSERT INTO case_type (tenant_id, code, label, kind, restricted, escalation_team_id) VALUES ($1, 'ACCOUNT_QUERY', 'Query', 'STANDARD', false, $2)`, [T, id]);

  it("escalates to the type's team, with the reason in the case and not in the audit trail", async () => {
    await typeEscalatesTo(fraud);
    const id = await given({ assignee_subject: "officer", status: "IN_PROGRESS", team_id: cards });
    const k = key("case.escalate");
    const { state } = (await escalate(officer(), id, 0, k)).view;
    assert.deepEqual([state.priority, state.teamId, state.assigneeSubject, state.status], ["HIGH", fraud, null, "IN_PROGRESS"]);
    assert.ok(state.escalatedAt);
    assert.equal((await escalate(officer(), id, 0, k)).replayed, true);
    const { comments } = await cases.listComments(officer(), { tenantId: T, caseId: id, ...ALL });
    assert.deepEqual(comments.map((c) => [c.purpose, c.body, c.authorSubject]), [["ESCALATED", "Private reason", "officer"]]);
    const [entry, ...more] = await audits("case.escalated");
    assert.equal(more.length, 0);
    assert.deepEqual([entry.after_state.team_id, entry.after_state.priority, entry.metadata], [fraud, "HIGH", { reason_given: true, comment_id: entry.metadata.comment_id }]);
    assert.doesNotMatch(JSON.stringify(entry), /Private reason/);

    await run(manager(), id, { type: "assign", assigneeSubject: "colleague" }, 1);
    const again = await escalate(manager(), id, 2);
    assert.equal(again.view.state.assigneeSubject, "colleague", "already in that team: the person keeps it");
    assert.ok(again.view.state.escalatedAt > state.escalatedAt);
  });

  it("leaves an escalated case where it is without an active team to go to", async () => {
    await typeEscalatesTo(fraud);
    await retire(fraud);
    const id = await given({ assignee_subject: "officer", status: "ASSIGNED", team_id: cards });
    const forged = await run(officer(), id, { type: "escalate", reason: "x", escalationTeamId: fraud });
    assert.deepEqual([forged.view.state.teamId, forged.view.state.assigneeSubject, forged.view.state.priority], [cards, "officer", "HIGH"]);
    assert.equal(code(await run(officer(), id, { type: "escalate", reason: " " }, 1)), "reason_required");
    assert.equal(code(await escalate(compliance(), id, 1)), "missing_permission");
    assert.equal(code(await escalate(officer(), await given({ status: "RESOLVED" }))), "invalid_transition");
  });

  it("gives only the ID to someone who escalates a restricted case out of their sight", async () => {
    await typeEscalatesTo(fraud);
    const id = await given({ restricted: true, assignee_subject: "officer", status: "ASSIGNED" });
    const k = key("case.escalate");
    for (const replayed of [undefined, true]) {
      const result = await escalate(officer(), id, 0, k);
      assert.deepEqual([result.view, result.receipt, result.replayed], [null, { caseId: id }, replayed]);
    }
    assert.equal(await cases.get(officer(), T, id), null);
  });

  // ── List ───────────────────────────────────────────────────────────────────

  const ids = async (filter, who = manager()) => (await cases.list(who, { tenantId: T, ...ALL, ...filter })).cases.map((c) => c.state.caseId);

  it("finds exactly the cases each filter names", async () => {
    const past = new Date(Date.now() - DAY);
    const future = new Date(Date.now() + DAY);
    const at = (day) => new Date(`2026-01-0${day}T00:00:00.000Z`);
    const a = await given({ team_id: cards, sla_due_at: past, opened_at: at(1), assignee_subject: "officer" });
    const b = await given({ team_id: fraud, sla_due_at: future, opened_at: at(2), priority: "HIGH" });
    const c = await given({ status: "CLOSED", sla_due_at: past, opened_at: at(3), escalated_at: past });
    const d = await given({ opened_at: at(4), kind: "COMPLAINT", second_person_closes: true, team_id: cards });
    for (const [filter, expected] of [
      [{}, [d, c, b, a]],
      [{ teamId: cards }, [d, a]], [{ teamId: foreign }, []], [{ teamId: "mine" }, []],
      [{ unassigned: true }, [d, c, b]], [{ priority: "HIGH" }, [b]], [{ kind: "COMPLAINT" }, [d]],
      [{ late: true }, [a]], [{ escalated: true }, [c]],
      [{ openedFrom: at(2).toISOString(), openedTo: at(4).toISOString() }, [c, b]],
      [{ order: "deadline" }, [a, b, d]], [{ order: "deadline", late: true }, [a]],
      [{ teamId: cards, unassigned: true, kind: "COMPLAINT", openedFrom: at(4).toISOString() }, [d]]
    ]) {
      assert.deepEqual(await ids(filter), expected, JSON.stringify(filter));
    }
    assert.deepEqual(await ids({ teamId: "mine" }, officer()), [d, a]);
    await leave(cards, "officer");
    assert.deepEqual(await ids({ teamId: "mine" }, officer()), []);
  });

  it("agrees with the case itself about what is late", async () => {
    const { caseSlaState } = await import("../../apps/api/src/domain/case.ts");
    for (const status of ["NEW", "PENDING_EXTERNAL_INPUT", "RESOLVED", "CLOSED"]) {
      for (const sla_due_at of [null, new Date(Date.now() - 1000), new Date(Date.now() + DAY)]) await given({ status, sla_due_at });
    }
    const late = new Set(await ids({ late: true }));
    for (const { state } of (await cases.list(manager(), { tenantId: T, ...ALL })).cases) {
      assert.equal(late.has(state.caseId), caseSlaState(state, new Date().toISOString()) === "BREACHED");
    }
  });

  it("pages through both orders with no gap or repeat, also over equal and missing dates", async () => {
    const day = (i) => new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 3)));
    for (let i = 0; i < 17; i += 1) {
      await given({ opened_at: day(i), sla_due_at: i % 4 === 0 ? null : day(16 - i), restricted: i % 5 === 0 });
    }
    for (const who of [manager(), officer()]) {
      for (const order of ["newest", "deadline"]) {
        const whole = await ids({ order }, who);
        assert.equal(whole.length, who.subject === "manager" ? 17 : 13);
        const paged = [];
        let cursor = null;
        do {
          const page = await cases.list(who, { tenantId: T, limit: 3, cursor, order });
          paged.push(...page.cases.map((c) => c.state.caseId));
          cursor = page.nextCursor;
        } while (cursor !== null);
        assert.deepEqual(paged, whole, order);
      }
    }
    const { nextCursor } = await cases.list(manager(), { tenantId: T, limit: 1, cursor: null });
    await assert.rejects(cases.list(manager(), { tenantId: T, limit: 1, cursor: nextCursor, order: "deadline" }), RangeError);
  });

  it("can use the deadline index for deadline order", async () => {
    const { rows } = await pool.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'case_record_deadline_idx'`);
    assert.match(rows[0].indexdef, /COALESCE\(sla_due_at, 'infinity'::timestamp with time zone\)/);
    let sql;
    const spy = createCaseService({ query: (text, values) => { if (/LIMIT/.test(text)) sql = [text, values]; return pool.query(text, values); } });
    await spy.list(manager(), { tenantId: T, ...ALL, order: "deadline" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL enable_seqscan = off");
      await client.query("SET LOCAL enable_sort = off");
      const plan = (await client.query(`EXPLAIN ${sql[0]}`, sql[1])).rows.map((r) => r["QUERY PLAN"]).join("\n");
      assert.match(plan, /case_record_deadline_idx/);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });
});
