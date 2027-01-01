// How fast the case list, a search by reference, a long history and the summary answer with
// 100,000 made-up cases (W5.2 to W5.4).
//
//   DATABASE_URL=... node --import tsx scripts/case-list-speed.mjs [--plans]
//
// Creates its own scratch database and drops it afterwards. Exits 1 when any
// list is slower than the proposed limit: 1 second at the 95th percentile
// (docs/11-Build-Packs/case-management/r1/security-and-operations.md).

import { permissionsFromRoles } from "../apps/api/src/auth/model.ts";
import { createCaseService } from "../apps/api/src/persistence/case-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "../tests/db/harness.mjs";

const CASES = 100_000;
const RUNS = 20;
const LIMIT_MS = 1000;
const DB = "tovaryn_case_speed_test";
const T = "11111111-1111-1111-1111-111111111111";
const EVENT = "id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id, resource_type, source_module";
const EVENT_VALUES = `gen_random_uuid(), 'TENANT', '${T}', 'BUSINESS_CONTROL', 'case.status_changed', 'SUCCEEDED', 'USER', 'person-2', 'CASE', 'tovaryn-api'`;
const showPlans = process.argv.includes("--plans");

if (!hasDatabase) {
  console.error("ERROR: set DATABASE_URL to a disposable PostgreSQL server.");
  process.exit(1);
}

const who = (role, branchIds, extra = []) => ({
  subject: "person-1", tenantId: T, branchIds, roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`, ...extra])
});
const PEOPLE = {
  "manager, all branches": who("operations_manager", [], ["staff.all_branches"]),
  "officer, one branch": who("operations_officer", ["branch-1"]),
  "officer, small old branch": who("operations_officer", ["branch-0"]),
  "officer, no branch": who("operations_officer", [])
};
const LISTS = {
  "newest": {},
  "newest, page far down": { cursor: { openedAt: "2024-06-01T00:00:00.000Z", id: "00000000-0000-0000-0000-000000000000" } },
  "deadline order": { order: "deadline" },
  "deadline order, far down": { order: "deadline", cursor: { dueAt: null, id: "00000000-0000-0000-0000-000000000000" } },
  "late": { late: true },
  "late, deadline order": { late: true, order: "deadline" },
  "my teams": { teamId: "mine" },
  "my teams, deadline order": { teamId: "mine", order: "deadline" },
  "nobody yet": { unassigned: true },
  "escalated": { escalated: true },
  "high priority, new": { priority: "HIGH", status: "NEW" },
  "mine": { assigneeSubject: "person-1" },
  "one customer": { customerReference: "C-77" },
  "one type": { caseType: "RARE" },
  "opened in one week": { openedFrom: "2025-03-01T00:00:00.000Z", openedTo: "2025-03-08T00:00:00.000Z" },
  "one account": { linkedTo: { type: "ACCOUNT", reference: "A-7" } },
  "matches nothing": { kind: "COMPLAINT", priority: "HIGH" }
};

const pool = await createScratchDatabase(DB);
try {
  await applyMigrations(pool);
  await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ('${T}', 'T1', 'Test')`);
  await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
    SELECT gen_random_uuid(), '${T}', 'person-' || n, 'Person ' || n FROM generate_series(1, 200) n`);
  await pool.query(`INSERT INTO branch (tenant_id, code, label) SELECT '${T}', 'branch-' || n, 'Branch ' || n FROM generate_series(0, 20) n`);
  await pool.query(`INSERT INTO staff_team (tenant_id, code, label) SELECT '${T}', 'TEAM_' || n, 'Team ' || n FROM generate_series(1, 20) n`);
  await pool.query(`INSERT INTO staff_team_member (tenant_id, team_id, staff_user_id)
    SELECT '${T}', t.id, s.id FROM staff_team t JOIN staff_user s ON (substr(s.external_subject, 8)::int % 20) + 1 = substr(t.code, 6)::int`);
  // Three years, the oldest 200 in the small branch. Nine in ten are finished.
  // Each column is spread on its own, so that every list has something to find.
  const spread = (salt, size) => `(abs(hashtext(n || '${salt}')::bigint) % ${size})::int`;
  // Each case has one linked account and two events.
  await pool.query(`
    WITH cases AS (
    INSERT INTO case_record (id, tenant_id, case_type, status, priority, summary, assignee_subject, team_id, customer_reference,
                             opened_by, opened_at, sla_due_at, first_due_at, resolved_at, first_resolved_at, closed_at, restricted, branch_code, escalated_at, kind, second_person_closes)
    SELECT gen_random_uuid(), '${T}', CASE WHEN ${spread("type", 5000)} = 0 THEN 'RARE' ELSE 'TYPE_' || ${spread("type", 6)} END, status,
           (ARRAY['LOW','NORMAL','HIGH'])[1 + ${spread("priority", 3)}], 'Made-up case number ' || n || repeat(' with some detail', 10),
           CASE WHEN ${spread("has person", 3)} > 0 THEN 'person-' || 1 + ${spread("person", 200)} END,
           CASE WHEN ${spread("has team", 2)} = 0 THEN t.ids[1 + ${spread("team", 20)}] END,
           'C-' || ${spread("customer", 20000)}, (SELECT id FROM staff_user WHERE external_subject = 'person-2'), opened,
           CASE WHEN ${spread("due", 4)} > 0 THEN opened + interval '5 days' END,
           CASE WHEN ${spread("due", 4)} > 0 THEN opened + interval '5 days' END,
           CASE WHEN status IN ('RESOLVED', 'CLOSED') THEN opened + interval '3 days' END,
           CASE WHEN status IN ('RESOLVED', 'CLOSED') THEN opened + interval '3 days' END,
           CASE WHEN status = 'CLOSED' THEN opened + interval '4 days' END,
           ${spread("restricted", 100)} = 0, CASE WHEN n <= 200 THEN 'branch-0' ELSE 'branch-' || 1 + ${spread("branch", 20)} END,
           CASE WHEN ${spread("escalated", 400)} = 0 THEN opened END,
           CASE WHEN n % 5 = 0 THEN 'COMPLAINT' ELSE 'STANDARD' END, n % 5 = 0
      FROM (SELECT n, timestamptz '2024-01-01' + n * interval '15 minutes' AS opened,
                   CASE WHEN ${spread("open", 10)} > 0 THEN 'CLOSED'
                        ELSE (ARRAY['NEW','ASSIGNED','IN_PROGRESS','RESOLVED'])[1 + ${spread("status", 4)}] END AS status
              FROM generate_series(1, ${CASES}) n) made,
           (SELECT array_agg(id ORDER BY code) AS ids FROM staff_team) t
    RETURNING id, tenant_id, opened_by, opened_at, kind
    ), complaints AS (
    INSERT INTO case_complaint (tenant_id, case_id, category, channel, received_at, statement, acknowledge_due_at)
    SELECT tenant_id, id, 'KIND_' || abs(hashtext(id::text)::bigint) % 8, 'PHONE', opened_at, 'Made-up words', opened_at + interval '1 day' FROM cases WHERE kind = 'COMPLAINT'
    ), contacts AS (
    INSERT INTO case_contact (id, tenant_id, case_id, kind, method, contacted_at, note, reopen_count, recorded_by, created_at)
    SELECT gen_random_uuid(), tenant_id, id, k, 'LETTER', opened_at + interval '20 hours', 'Made-up answer', 0, opened_by, opened_at
      FROM cases, unnest(ARRAY['ACKNOWLEDGEMENT', 'FINAL_ANSWER']) k WHERE kind = 'COMPLAINT'
    ), links AS (
    INSERT INTO case_link (id, tenant_id, case_id, linked_type, reference, added_by, added_at)
    SELECT gen_random_uuid(), tenant_id, id, 'ACCOUNT', 'A-' || abs(hashtext(id::text)::bigint) % 2000, opened_by, opened_at FROM cases
    )
    INSERT INTO audit_event (${EVENT}, resource_id, occurred_at)
    SELECT ${EVENT_VALUES}, id::text, opened_at + g * interval '1 minute' FROM cases, generate_series(1, 2) g`);
  // One case with 2,000 more events.
  const { rows: [busy] } = await pool.query(`INSERT INTO audit_event (${EVENT}, resource_id, occurred_at)
    SELECT ${EVENT_VALUES}, id, now() - g * interval '1 minute' FROM generate_series(1, 2000) g, (VALUES ($1::text)) one (id) RETURNING resource_id AS id`,
    [(await createCaseService(pool).list(PEOPLE["officer, one branch"], { tenantId: T, limit: 1, cursor: null })).cases[0].state.caseId]);
  await pool.query("ANALYZE");

  let last;
  const watched = { query: (text, values) => { if (/ORDER BY/.test(text) && /LIMIT/.test(text)) last = [text, values]; return pool.query(text, values); } };
  const cases = createCaseService(watched);
  let slowest = 0;
  for (const [person, principal] of Object.entries(PEOPLE)) {
    console.log(`\n${person}`);
    const reads = Object.entries(LISTS).map(([name, filter]) => [name, async () => (await cases.list(principal, { tenantId: T, limit: 50, cursor: null, ...filter })).cases]);
    reads.push(["a long history", async () => (await cases.listHistory(principal, { tenantId: T, caseId: busy.id, limit: 50, cursor: null }))?.items ?? []]);
    reads.push(["summary of a year", async () => {
      const { open, period } = await cases.summary(principal, { tenantId: T, from: "2025-01-01T00:00:00.000Z", to: "2026-01-01T00:00:00.000Z" });
      return { length: open.total + period.opened };
    }]);
    for (const [name, read] of reads) {
      const times = [];
      let found = 0;
      for (let run = 0; run < RUNS; run += 1) {
        const from = performance.now();
        found = (await read()).length;
        times.push(performance.now() - from);
      }
      const p95 = times.sort((a, b) => a - b)[Math.ceil(RUNS * 0.95) - 1];
      slowest = Math.max(slowest, p95);
      console.log(`  ${name.padEnd(26)} ${String(found).padStart(5)} rows  p95 ${p95.toFixed(1).padStart(7)} ms`);
      if (showPlans && p95 > 40) {
        const { rows } = await pool.query(`EXPLAIN (ANALYZE, BUFFERS) ${last[0]}`, last[1]);
        console.log(rows.map((row) => `      ${row["QUERY PLAN"]}`).join("\n"));
      }
    }
  }
  console.log(`\nSlowest p95: ${slowest.toFixed(1)} ms, limit ${LIMIT_MS} ms, ${CASES} cases.`);
  if (slowest > LIMIT_MS) process.exitCode = 1;
} finally {
  await pool.end();
  await dropScratchDatabase(DB);
}
