// Append-only audit store (ticket B12).
//
// Grounded in docs/07-Database/11-Audit_Data_Model.md §38-§45.
//
// Two guarantees live here rather than in the API:
//
//   §41  evidence for a material action is written in the SAME transaction as the
//        action, so `appendAuditEvent` deliberately takes the caller's open
//        `PoolClient`. Passing a pool would give the insert its own transaction
//        and reopen the window this function exists to close.
//   §38  history cannot be rewritten. The migration installs triggers that reject
//        UPDATE, DELETE and TRUNCATE; this module simply never issues them.
//
// All input passes through `buildAuditEvent`, so redaction cannot be skipped by
// calling the store directly.

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import {
  AUDIT_PAGE_LIMIT_MAX,
  buildAuditEvent,
  type AuditEventDraft,
  type AuditEventInput,
  type AuditEventRecord,
  type AuditPage,
  type AuditQuery
} from "../domain/audit.js";

/** The minimal database surface the writer needs, so a client and pool both fit. */
export interface AuditQueryable {
  query(_text: string, _values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Shared by every read so a new column cannot be added to one query only. */
export const AUDIT_COLUMNS = `
  id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id,
  effective_actor_id, resource_type, resource_id, correlation_id, request_id,
  source_module, channel, reason, workflow_instance_id, before_state, after_state,
  metadata, occurred_at, recorded_at`;

export interface AuditEventRow {
  id: string;
  scope: string;
  tenant_id: string | null;
  event_type: string;
  action: string;
  outcome: string;
  actor_type: string;
  actor_id: string;
  effective_actor_id: string | null;
  resource_type: string;
  resource_id: string;
  correlation_id: string | null;
  request_id: string | null;
  source_module: string;
  channel: string | null;
  reason: string | null;
  workflow_instance_id: string | null;
  before_state: unknown;
  after_state: unknown;
  metadata: unknown;
  occurred_at: Date;
  recorded_at: Date;
}

export function toAuditEventRecord(row: AuditEventRow): AuditEventRecord {
  return {
    id: row.id,
    scope: row.scope as AuditEventRecord["scope"],
    tenantId: row.tenant_id,
    eventType: row.event_type as AuditEventRecord["eventType"],
    action: row.action,
    outcome: row.outcome as AuditEventRecord["outcome"],
    actor: {
      type: row.actor_type as AuditEventRecord["actor"]["type"],
      id: row.actor_id,
      effectiveId: row.effective_actor_id
    },
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    sourceModule: row.source_module,
    occurredAt: row.occurred_at.toISOString(),
    correlationId: row.correlation_id,
    requestId: row.request_id,
    channel: row.channel,
    reason: row.reason,
    workflowInstanceId: row.workflow_instance_id,
    beforeState: row.before_state,
    afterState: row.after_state,
    metadata: row.metadata,
    recordedAt: row.recorded_at.toISOString()
  };
}

const INSERT_SQL = `
INSERT INTO audit_event
       (id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id,
        effective_actor_id, resource_type, resource_id, correlation_id, request_id,
        source_module, channel, reason, workflow_instance_id, before_state, after_state,
        metadata, occurred_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
        $17, $18, $19, $20, $21)
RETURNING ${AUDIT_COLUMNS}`;

async function insert(db: AuditQueryable, draft: AuditEventDraft): Promise<AuditEventRecord> {
  // jsonb parameters are stringified explicitly for the same reason as the
  // outbox: node-postgres renders a top-level array as a Postgres array literal,
  // which jsonb rejects, and the failure would look unrelated to the caller.
  const before = draft.beforeState === null ? null : JSON.stringify(draft.beforeState);
  const after = draft.afterState === null ? null : JSON.stringify(draft.afterState);

  const { rows } = await db.query(INSERT_SQL, [
    draft.id,
    draft.scope,
    draft.tenantId,
    draft.eventType,
    draft.action,
    draft.outcome,
    draft.actor.type,
    draft.actor.id,
    draft.actor.effectiveId,
    draft.resourceType,
    draft.resourceId,
    draft.correlationId,
    draft.requestId,
    draft.sourceModule,
    draft.channel,
    draft.reason,
    draft.workflowInstanceId,
    before,
    after,
    JSON.stringify(draft.metadata),
    new Date(draft.occurredAt)
  ]);

  return toAuditEventRecord(rows[0] as AuditEventRow);
}

/**
 * Record evidence for an action inside the caller's business transaction (§41).
 *
 * If the transaction rolls back, the evidence disappears with the action. That
 * is intentional: evidence that survives a rolled-back action would assert
 * something that never happened.
 */
export async function appendAuditEvent(client: PoolClient, input: AuditEventInput): Promise<AuditEventRecord> {
  return insert(client, buildAuditEvent(input, randomUUID()));
}

/**
 * Record a standalone event that has no enclosing business transaction (for
 * example audit access itself, §54). A single INSERT is atomic on its own; the
 * name keeps the weaker coupling explicit at the call site.
 */
export async function recordAuditEvent(pool: Pool, input: AuditEventInput): Promise<AuditEventRecord> {
  return insert(pool, buildAuditEvent(input, randomUUID()));
}

/**
 * Tenant-scoped evidence search (§43-§45).
 *
 * Ordering is `(occurred_at DESC, id DESC)`: the id breaks ties so two events
 * recorded in the same microsecond cannot be skipped or repeated while paging
 * (§9). The date range is half-open `[occurredFrom, occurredTo)` and every query
 * must supply one; there is no unbounded scan (§44).
 */
export async function queryAuditEvents(pool: Pool, query: AuditQuery): Promise<AuditPage> {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > AUDIT_PAGE_LIMIT_MAX) {
    throw new RangeError(`audit query limit must be between 1 and ${AUDIT_PAGE_LIMIT_MAX}`);
  }
  if (!(query.occurredFrom < query.occurredTo)) {
    throw new RangeError("audit query occurredFrom must be before occurredTo");
  }

  const conditions = ["tenant_id = $1", "occurred_at >= $2", "occurred_at < $3"];
  const values: unknown[] = [query.tenantId, query.occurredFrom, query.occurredTo];

  const add = (column: string, value: unknown | undefined): void => {
    if (value === undefined) return;
    values.push(value);
    conditions.push(`${column} = $${values.length}`);
  };

  add("action", query.action);
  add("actor_id", query.actorId);
  add("resource_type", query.resourceType);
  add("resource_id", query.resourceId);
  add("outcome", query.outcome);
  add("correlation_id", query.correlationId);

  if (query.cursor !== undefined && query.cursor !== null) {
    // Row-wise comparison matches the DESC tuple order exactly: everything
    // "after" the cursor in the ordered result set.
    const at = values.length + 1;
    const id = values.length + 2;
    values.push(new Date(query.cursor.occurredAt), query.cursor.id);
    conditions.push(`(occurred_at, id) < ($${at}, $${id})`);
  }

  const limitParam = values.length + 1;
  values.push(query.limit + 1); // one extra row tells us whether another page exists

  const sql = `
SELECT ${AUDIT_COLUMNS}
  FROM audit_event
 WHERE ${conditions.join(" AND ")}
 ORDER BY occurred_at DESC, id DESC
 LIMIT $${limitParam}`;

  const { rows } = await pool.query(sql, values);
  const fetched = (rows as AuditEventRow[]).map(toAuditEventRecord);

  const hasMore = fetched.length > query.limit;
  const events = hasMore ? fetched.slice(0, query.limit) : fetched;
  const last = events.at(-1);

  return {
    events,
    nextCursor: hasMore && last !== undefined ? { occurredAt: last.occurredAt, id: last.id } : null
  };
}
