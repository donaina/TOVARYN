// Counts of the cases a person can see (W5.4). Counted when asked, never stored.
// Rules: docs/11-Build-Packs/case-management/r1/integrations.md, "Summary"

import type { Pool } from "pg";

import { SUMMARY_MAX_DAYS, type CaseSummary } from "../domain/case-closing.js";
import type { CaseService } from "../domain/case.js";
import { binder, casesFor } from "./case-access.js";

/** Groups `rows` by `column`, most first. */
const counted = (rows: string, column: string): string => `
  (SELECT coalesce(jsonb_agg(jsonb_build_object('code', code, 'count', n) ORDER BY n DESC, code), '[]'::jsonb)
     FROM (SELECT ${column} AS code, count(*)::int AS n FROM ${rows} GROUP BY 1) g)`;

/** Each complaint is in exactly one. A deadline is missed at its exact moment, as on the case. */
const timeliness = (due: string, told: string, paused: string): string => {
  const is = `CASE WHEN ${due} IS NULL THEN 'no_deadline'
                   WHEN ${told} IS NOT NULL THEN CASE WHEN ${told} < ${due} THEN 'on_time' ELSE 'late' END
                   WHEN status = 'CLOSED' THEN 'not_given'
                   WHEN ${due} <= now() AND NOT ${paused} THEN 'late' ELSE 'waiting' END`;
  const names = ["on_time", "late", "waiting", "not_given", "no_deadline"];
  return `(SELECT jsonb_build_object(${names.map((name) => `'${name}', count(*) FILTER (WHERE which = '${name}')`).join(", ")})
             FROM (SELECT ${is} AS which FROM complaints) t)`;
};

export function createCaseSummaryMethods(pool: Pool): Pick<CaseService, "summary"> {
  return {
    async summary(principal, { tenantId, from, to }) {
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
      if (!(days > 0 && days <= SUMMARY_MAX_DAYS)) throw new RangeError(`the period must be at most ${SUMMARY_MAX_DAYS} days`);

      const values: unknown[] = [];
      const bind = binder(values);
      const [start, end] = [`${bind(new Date(from))}::timestamptz`, `${bind(new Date(to))}::timestamptz`];
      const during = (column: string) => `(${column} >= ${start} AND ${column} < ${end})`;
      const tenant = `${bind(tenantId)}::uuid`;

      // One statement, so that every figure is of the same moment.
      const { rows } = await pool.query<{ summary: CaseSummary }>(
        `WITH mine AS MATERIALIZED (
           SELECT c.id, c.status, c.case_type, c.branch_code, c.team_id, c.kind, c.opened_at, c.sla_due_at, c.first_due_at,
                  c.paused_at, c.resolved_at, c.first_resolved_at, c.status NOT IN ('RESOLVED', 'CLOSED') AS is_open
             FROM ${casesFor(principal, tenantId, bind)} c
            WHERE c.visible
              AND (c.status NOT IN ('RESOLVED', 'CLOSED') OR ${during("c.opened_at")} OR ${during("c.first_resolved_at")} OR ${during("c.resolved_at")})
         ), still_open AS (SELECT * FROM mine WHERE is_open
         ), done AS (SELECT * FROM mine WHERE ${during("first_resolved_at")}
         ), complaints AS (
           SELECT m.status, m.sla_due_at, m.paused_at, p.category, p.acknowledge_due_at, k.acknowledged_at, k.answered_at
             FROM mine m
             JOIN case_complaint p ON p.tenant_id = ${tenant} AND p.case_id = m.id
             LEFT JOIN LATERAL (
               SELECT min(contacted_at) FILTER (WHERE kind = 'ACKNOWLEDGEMENT') AS acknowledged_at,
                      min(contacted_at) FILTER (WHERE kind = 'FINAL_ANSWER') AS answered_at
                 FROM case_contact WHERE tenant_id = ${tenant} AND case_id = m.id) k ON true
            WHERE ${during("m.opened_at")}
         )
         SELECT jsonb_build_object(
           'computed_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'open', jsonb_build_object(
             'total', (SELECT count(*) FROM still_open),
             'late', (SELECT count(*) FROM still_open WHERE sla_due_at <= now() AND paused_at IS NULL),
             'by_status', ${counted("still_open", "status")},
             'by_type', ${counted("still_open", "case_type")},
             'by_branch', ${counted("still_open", "branch_code")},
             'by_team', ${counted("still_open", "team_id")},
             'by_age', (SELECT jsonb_build_object(
                '0_24h', count(*) FILTER (WHERE age < interval '24 hours'),
                '1_7d', count(*) FILTER (WHERE age >= interval '24 hours' AND age < interval '168 hours'),
                '7d_plus', count(*) FILTER (WHERE age >= interval '168 hours'))
                FROM (SELECT make_interval(secs => extract(epoch FROM now() - opened_at)) AS age FROM still_open) a)),
           'period', (SELECT jsonb_build_object(
             'opened', (SELECT count(*) FROM mine WHERE ${during("opened_at")}),
             'resolved', count(*),
             'resolved_with_deadline', count(*) FILTER (WHERE sla_due_at IS NOT NULL),
             'resolved_on_time', count(*) FILTER (WHERE first_resolved_at < sla_due_at),
             'resolved_by_first_deadline', count(*) FILTER (WHERE first_resolved_at < first_due_at),
             'median_hours_to_resolve', round((percentile_cont(0.5) WITHIN GROUP (
                ORDER BY extract(epoch FROM first_resolved_at - opened_at)) / 3600)::numeric, 1),
             'resolved_not_known', (SELECT count(*) FROM mine WHERE first_resolved_at IS NULL AND ${during("resolved_at")}),
             'reopened', (SELECT count(*) FROM case_comment m JOIN ${casesFor(principal, tenantId, bind)} c ON c.id = m.case_id AND c.visible
                           WHERE m.tenant_id = ${tenant} AND m.purpose = 'REOPENED' AND ${during("m.created_at")})) FROM done),
           'complaints', jsonb_build_object(
             'total', (SELECT count(*) FROM complaints),
             'by_category', ${counted("complaints", "category")},
             'acknowledged', ${timeliness("acknowledge_due_at", "acknowledged_at", "false")},
             'answered', ${timeliness("sla_due_at", "answered_at", "(paused_at IS NOT NULL)")})
         ) AS summary`,
        values
      );
      return (rows[0] as { summary: CaseSummary }).summary;
    }
  };
}
