// PostgreSQL read store for the B04a.1 request detail and queue routes.
//
// Two properties matter here:
//   * every query is tenant-scoped in SQL, not filtered after loading;
//   * the queue selects only the fields in `RequestQueueItem`. Account and
//     operation/CBA references are not selected, so they cannot leak through a
//     future response mapper. The route decides who sees the customer fields.
//
// The detail query adds the latest operation's id and external reference. The
// OpenAPI `OperationalRequest` schema allows those fields; the queue does not.
// It also reads the customer reference and stored command, reduced to a masked
// summary here; the route decides who may see them.

import type { Pool } from "pg";

import type { Principal } from "../auth/model.js";
import {
  REQUEST_PAGE_LIMIT_MAX,
  summarizeStoredCommand,
  type RequestCursor,
  type RequestDetail,
  type RequestQueueItem,
  type RequestQueuePage,
  type RequestQueueQuery,
  type RequestReadStore
} from "../domain/request-read.js";
import type { OutcomeStatus, RequestWorkflowStatus } from "../domain/request-workflow.js";
import type { Bind } from "./case-access.js";

interface DetailRow {
  id: string;
  request_type: string;
  version: number;
  branch_reference: string | null;
  maker_subject: string;
  maker_name: string;
  customer_reference: string | null;
  command_payload: unknown;
  status: string;
  outcome_status: string;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  evidence_reference: string | null;
  reason_code: string | null;
  assignee_subject: string | null;
  operation_id: string | null;
  external_reference: string | null;
  settled_by_staff: boolean | null;
}

interface QueueRow {
  id: string;
  request_type: string;
  status: string;
  outcome_status: string;
  version: number;
  assignee_subject: string | null;
  created_at: Date;
  updated_at: Date;
  sla_due_at: Date | null;
  maker_subject: string;
  maker_name: string;
  branch_reference: string | null;
  customer_reference: string | null;
  applicant_payload: unknown;
}

const DETAIL_SQL = `
SELECT r.id,
       r.request_type,
       r.version,
       r.branch_reference,
       maker.external_subject AS maker_subject,
       maker.display_name     AS maker_name,
       r.customer_reference,
       r.command_payload,
       r.status,
       r.outcome_status,
       r.created_at,
       r.updated_at,
       r.resolved_at,
       r.evidence_reference,
       r.reason_code,
       r.assignee_subject,
       op.id AS operation_id,
       op.external_reference,
       op.resolved_at IS NOT NULL AS settled_by_staff
  FROM operational_request r
  JOIN staff_user maker ON maker.id = r.created_by
  LEFT JOIN LATERAL (
       SELECT o.id, o.external_reference, o.resolved_at
         FROM operation o
        WHERE o.tenant_id = r.tenant_id
          AND o.request_id = r.id
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 1
  ) op ON true
 WHERE r.id = $1
   AND r.tenant_id = $2`;

const QUEUE_SELECT = `
SELECT r.id,
       r.request_type,
       r.status,
       r.outcome_status,
       r.version,
       r.assignee_subject,
       r.created_at,
       r.updated_at,
       r.sla_due_at,
       maker.external_subject AS maker_subject,
       maker.display_name     AS maker_name,
       r.branch_reference,
       r.customer_reference,
       CASE WHEN r.request_type = 'ONBOARDING_CLIENT' THEN r.command_payload END AS applicant_payload
  FROM operational_request r
  JOIN staff_user maker ON maker.id = r.created_by`;

/**
 * The request list's branch rule, for request `r` in another query. The caller checks
 * `request.view` and the institution. A profile with no branch reaches every branch here.
 */
export function requestInReach(principal: Principal, bind: Bind): string {
  return principal.branchIds.length === 0 ? "true" : `(r.branch_reference IS NULL OR r.branch_reference = ANY(${bind([...principal.branchIds])}::text[]))`;
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toDetail(row: DetailRow): RequestDetail {
  return {
    requestId: row.id,
    requestType: row.request_type,
    version: row.version,
    branchReference: row.branch_reference,
    makerSubject: row.maker_subject,
    makerName: row.maker_name,
    customerReference: row.customer_reference,
    // The raw payload stops here; only the masked summary leaves the store.
    command: summarizeStoredCommand(row.request_type, row.customer_reference, row.command_payload),
    status: row.status as RequestWorkflowStatus,
    outcomeStatus: row.outcome_status as OutcomeStatus,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    resolvedAt: iso(row.resolved_at),
    evidenceReference: row.evidence_reference,
    reasonCode: row.reason_code,
    assigneeSubject: row.assignee_subject,
    operationId: row.operation_id,
    externalReference: row.external_reference,
    settledByStaff: row.settled_by_staff === true
  };
}

function toQueueItem(row: QueueRow): RequestQueueItem {
  const applicant = summarizeStoredCommand(row.request_type, null, row.applicant_payload);
  return {
    requestId: row.id,
    requestType: row.request_type,
    status: row.status as RequestWorkflowStatus,
    outcomeStatus: row.outcome_status as OutcomeStatus,
    version: row.version,
    assigneeSubject: row.assignee_subject,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    slaDueAt: iso(row.sla_due_at),
    makerSubject: row.maker_subject,
    makerName: row.maker_name,
    branchReference: row.branch_reference,
    customerReference: row.customer_reference,
    applicantName: applicant !== null && "firstname" in applicant ? `${applicant.firstname} ${applicant.lastname}` : null
  };
}

export function createRequestReadStore(pool: Pool): RequestReadStore {
  return {
    async get(tenantId, requestId) {
      const { rows } = await pool.query<DetailRow>(DETAIL_SQL, [requestId, tenantId]);
      const row = rows[0];
      return row === undefined ? null : toDetail(row);
    },

    async list(query: RequestQueueQuery): Promise<RequestQueuePage> {
      if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > REQUEST_PAGE_LIMIT_MAX) {
        throw new RangeError(`request queue limit must be between 1 and ${REQUEST_PAGE_LIMIT_MAX}`);
      }

      const conditions = ["r.tenant_id = $1"];
      const values: unknown[] = [query.tenantId];
      const add = (column: string, value: unknown | undefined): void => {
        if (value === undefined) return;
        values.push(value);
        conditions.push(`${column} = $${values.length}`);
      };
      add("r.status", query.status);
      add("r.request_type", query.requestType);
      add("r.assignee_subject", query.assigneeSubject);
      add("r.outcome_status", query.outcomeStatus);
      add("r.customer_reference", query.customerReference);
      if (query.branchReferences !== undefined) {
        values.push(query.branchReferences);
        conditions.push(`(r.branch_reference IS NULL OR r.branch_reference = ANY($${values.length}::text[]))`);
      }

      if (query.cursor !== undefined && query.cursor !== null) {
        const at = values.length + 1;
        const id = values.length + 2;
        values.push(new Date(query.cursor.createdAt), query.cursor.id);
        conditions.push(`(r.created_at, r.id) > ($${at}::timestamptz, $${id}::uuid)`);
      }

      const limitParam = values.length + 1;
      values.push(query.limit + 1);

      const sql = `${QUEUE_SELECT}
 WHERE ${conditions.join(" AND ")}
 ORDER BY r.created_at ASC, r.id ASC
 LIMIT $${limitParam}`;

      const { rows } = await pool.query<QueueRow>(sql, values);
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const items = pageRows.map(toQueueItem);
      const last = items.at(-1);

      const nextCursor: RequestCursor | null =
        hasMore && last !== undefined ? { createdAt: last.createdAt, id: last.requestId } : null;

      return { items, nextCursor };
    }
  };
}
