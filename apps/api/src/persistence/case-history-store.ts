// Everything that happened to a case, newest first (W5.3).
// Rules: docs/11-Build-Packs/case-management/r1/data.md
//
// Not a table of its own: the audit trail says what happened, and the text comes
// from the case's own comments and tasks, because the audit trail holds none.

import type { Pool } from "pg";

import { ANNOTATION_PAGE_LIMIT_MAX } from "../domain/case-annotations.js";
import type { CaseService } from "../domain/case.js";
import { HISTORY_ACTIONS, historyFacts, type CaseHistoryEntry, type HistoryAction } from "../domain/case-work.js";
import { binder, casesFor, openForReading, readCaseAccess } from "./case-access.js";

interface HistoryRow {
  id: string;
  action: HistoryAction;
  occurred_at: Date;
  actor_id: string;
  before_state: unknown;
  after_state: unknown;
  text: string | null;
  about: string | null;
}

export function createCaseHistoryMethods(pool: Pool): Pick<CaseService, "listHistory"> {
  return {
    async listHistory(principal, query) {
      if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > ANNOTATION_PAGE_LIMIT_MAX) {
        throw new RangeError(`limit must be between 1 and ${ANNOTATION_PAGE_LIMIT_MAX}`);
      }
      const { tenantId, caseId } = query;
      const found = await readCaseAccess(pool, principal, tenantId, caseId);
      if ((await openForReading(pool, principal, tenantId, caseId, found, "history", query.correlationId ?? null)) === null) return null;

      const values: unknown[] = [];
      const bind = binder(values);
      const tenant = `${bind(tenantId)}::uuid`;
      const here = `${bind(caseId)}::uuid`;
      const { rows } = await pool.query<HistoryRow>(
        `SELECT a.id, a.action, a.occurred_at, a.actor_id, a.before_state, a.after_state,
                coalesce(m.body, k.note, CASE WHEN a.action = 'case.task_cancelled' THEN t.cancel_reason END) AS text,
                coalesce(t.title, e.title, l.reference, o.summary) AS about
           FROM audit_event a
           LEFT JOIN case_comment m ON m.id = (a.metadata->>'comment_id')::uuid AND m.tenant_id = a.tenant_id AND m.case_id = ${here}
           LEFT JOIN case_evidence e ON e.id = (a.metadata->>'evidence_id')::uuid AND e.tenant_id = a.tenant_id AND e.case_id = ${here}
           LEFT JOIN case_task t ON t.id = (a.metadata->>'task_id')::uuid AND t.tenant_id = a.tenant_id AND t.case_id = ${here}
           LEFT JOIN case_contact k ON k.id = (a.metadata->>'contact_id')::uuid AND k.tenant_id = a.tenant_id AND k.case_id = ${here}
           LEFT JOIN case_link l ON l.id = (a.metadata->>'link_id')::uuid AND l.tenant_id = a.tenant_id
           LEFT JOIN ${casesFor(principal, tenantId, bind)} o
             ON o.id = CASE WHEN l.case_id = ${here} THEN l.linked_case_id ELSE l.case_id END AND o.visible
          WHERE a.tenant_id = ${tenant} AND a.resource_type = 'CASE' AND a.resource_id = ${here}::text
            AND a.outcome = 'SUCCEEDED' AND a.action = ANY(${bind([...HISTORY_ACTIONS])}::text[])
            -- Naming a case this person cannot see, or that there is one, would give it away.
            AND (l.linked_type IS DISTINCT FROM 'CASE' OR o.id IS NOT NULL)
            ${query.cursor === null ? "" : `AND (a.occurred_at, a.id) < (${bind(new Date(query.cursor.at))}, ${bind(query.cursor.id)})`}
          ORDER BY a.occurred_at DESC, a.id DESC
          LIMIT ${bind(query.limit + 1)}`,
        values
      );
      const items = rows.slice(0, query.limit).map((row): CaseHistoryEntry => ({
        entryId: row.id,
        action: row.action,
        at: row.occurred_at.toISOString(),
        actorSubject: row.actor_id,
        before: historyFacts(row.before_state),
        after: historyFacts(row.after_state),
        text: row.text,
        about: row.about
      }));
      const last = items.at(-1);
      return { items, nextCursor: rows.length > query.limit && last !== undefined ? { at: last.at, id: last.entryId } : null };
    }
  };
}
