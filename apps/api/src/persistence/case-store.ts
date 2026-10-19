// Durable case store (ticket B25a).
//
// Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md §25 (audit),
// docs/07-Database/11-Audit_Data_Model.md §41 (same-transaction evidence) and
// docs/06-API/05-Idempotency.md (keyed retries).
//
// The domain (domain/case.ts) is pure, so it cannot stop two writers changing one
// case. Exclusivity comes from storage: every mutation is a compare-and-swap, and
// every mutation writes its audit event inside the SAME transaction as the case
// change. If the transaction rolls back, neither the change nor its evidence
// survives — evidence for something that did not happen is worse than no evidence.
//
// The same transaction is where an idempotency claim lives (§32), so a keyed
// request and its effect either both exist or neither does. That is why the
// client-scoped work is separated from transaction control: the caller decides
// whether the transaction is a plain one or one owned by `withIdempotency`.
//
// Identity mapping is the same shape as the request store: the domain works in
// identity-provider subjects, the schema works in `staff_user` rows. This module
// is the only place that translates.
//
// Deliberate limit: a replayed command returns the case as it stands now, not a
// byte-identical copy of the original response. The original command is not
// re-applied, which is the guarantee that matters; storing and replaying response
// bodies is a separate decision and is not implemented here.

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind, type AuditEventInput } from "../domain/audit.js";
import {
  authorizeCaseCreate,
  createCase as buildCase,
  handleCaseCommand,
  type CaseCommand,
  type CaseIdempotency,
  type CaseQuery,
  type CaseService,
  type CaseServiceError,
  type CaseState,
  type CaseStatus,
  type CaseView,
  type CaseViewOutcome,
  type CaseViewPage,
  type CreateCaseRequest
} from "../domain/case.js";
import { appendAuditEvent } from "./audit-store.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";

/** The minimal database surface the reader needs, so a pool and client both fit. */
export interface CaseQueryable {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount?: number | null }>;
}

const CASE_COLUMNS = `
  c.id, c.tenant_id, c.case_type, c.status, c.priority, c.summary,
  c.assignee_subject, c.customer_reference, c.resolution_note,
  c.opened_at, c.updated_at, c.sla_due_at, c.resolved_at, c.closed_at, c.version,
  opener.external_subject AS opened_by_subject`;

interface CaseRow {
  id: string;
  tenant_id: string;
  case_type: string;
  status: string;
  priority: string;
  summary: string | null;
  assignee_subject: string | null;
  customer_reference: string | null;
  resolution_note: string | null;
  opened_at: Date;
  updated_at: Date;
  sla_due_at: Date | null;
  resolved_at: Date | null;
  closed_at: Date | null;
  version: number;
  opened_by_subject: string;
}

const LOAD_SQL = `
SELECT ${CASE_COLUMNS}
  FROM case_record c
  JOIN staff_user opener ON opener.id = c.opened_by
 WHERE c.id = $1
   AND c.tenant_id = $2`;

const LIST_SQL = `
SELECT ${CASE_COLUMNS}
  FROM case_record c
  JOIN staff_user opener ON opener.id = c.opened_by
 WHERE c.tenant_id = $1`;

const STAFF_SQL = `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`;

const INSERT_SQL = `
INSERT INTO case_record
       (id, tenant_id, case_type, status, priority, summary, assignee_subject,
        customer_reference, opened_by, opened_at, updated_at, sla_due_at, version)
VALUES ($1, $2, $3, 'NEW', $4, $5, NULL, $6,
        (SELECT id FROM staff_user WHERE tenant_id = $2 AND external_subject = $7),
        $8, $8, $9, 0)`;

// The compare-and-swap. `version = $3` is the guard; `version + 1` is the new
// lock value. `sla_due_at` is written back unchanged: B25a has no change-SLA
// operation, but the column follows the state so a future one needs no rewrite.
const COMMIT_SQL = `
UPDATE case_record
   SET status           = $4,
       priority         = $5,
       assignee_subject = $6,
       resolution_note  = $7,
       sla_due_at       = $8,
       resolved_at      = $9,
       closed_at        = $10,
       updated_at       = $11,
       version          = version + 1
 WHERE id = $1
   AND tenant_id = $2
   AND version = $3
RETURNING version`;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

function toState(row: CaseRow): CaseState {
  return {
    caseId: row.id,
    tenantId: row.tenant_id,
    caseType: row.case_type,
    status: row.status as CaseStatus,
    priority: row.priority as CaseState["priority"],
    summary: row.summary ?? "",
    assigneeSubject: row.assignee_subject,
    customerReference: row.customer_reference,
    resolutionNote: row.resolution_note,
    openedBySubject: row.opened_by_subject,
    openedAt: row.opened_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    slaDueAt: iso(row.sla_due_at),
    resolvedAt: iso(row.resolved_at),
    closedAt: iso(row.closed_at),
    version: row.version
  };
}

async function loadState(db: CaseQueryable, tenantId: string, caseId: string): Promise<CaseState | null> {
  const { rows } = await db.query(LOAD_SQL, [caseId, tenantId]);
  const row = rows[0] as CaseRow | undefined;
  return row === undefined ? null : toState(row);
}

async function linkedRequestIds(db: CaseQueryable, tenantId: string, caseId: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT id FROM operational_request WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at, id`,
    [tenantId, caseId]
  );
  return (rows as { id: string }[]).map((row) => row.id);
}

async function getView(db: CaseQueryable, tenantId: string, caseId: string): Promise<CaseView | null> {
  const state = await loadState(db, tenantId, caseId);
  if (state === null) return null;
  return { state, linkedRequestIds: await linkedRequestIds(db, tenantId, caseId) };
}

async function linksFor(
  db: CaseQueryable,
  tenantId: string,
  caseIds: readonly string[]
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (caseIds.length === 0) return map;
  const { rows } = await db.query(
    `SELECT case_id, id FROM operational_request
      WHERE tenant_id = $1 AND case_id = ANY($2::uuid[])
      ORDER BY created_at, id`,
    [tenantId, caseIds]
  );
  for (const row of rows as { case_id: string; id: string }[]) {
    const list = map.get(row.case_id) ?? [];
    list.push(row.id);
    map.set(row.case_id, list);
  }
  return map;
}

function auditActor(principal: Principal): AuditEventInput["actor"] {
  return { type: actorTypeForIdentityKind(principal.kind), id: principal.subject };
}

/** Which verb a transition is, from the auditor's point of view (§25). */
function actionForTransition(from: CaseStatus, to: CaseStatus): string {
  if (to === "CLOSED") return "case.closed";
  if (to === "RESOLVED") return "case.resolved";
  if (from === "CLOSED") return "case.reopened";
  return "case.status_changed";
}

/**
 * A domain refusal, carried as an exception so every transaction boundary —
 * plain or idempotency-owned — rolls back before it is turned into a response.
 * Returning a result instead would let a caller commit an empty transaction,
 * which is harmless but hides the intent.
 */
class CaseRuleError extends Error {
  constructor(readonly detail: CaseServiceError) {
    super(detail.message);
    this.name = "CaseRuleError";
  }
}

/** ROLLBACK can itself fail on a dead connection; the original error matters more. */
async function safeRollback(client: PoolClient): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Ignored: the connection is already unusable and the caller sees the cause.
  }
}

async function runInTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await safeRollback(client);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create inside an open transaction. Kept separate from transaction control so
 * the same effect can run under `withIdempotency`'s claim (§32) or under a plain
 * transaction for a worker.
 */
async function createInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  request: CreateCaseRequest,
  at: string
): Promise<CaseView> {
  // Defense in depth: the boundary's `protect` already required case.create, but
  // the service may also be called by a worker, so the rule is applied here too
  // from the same pure function.
  const decision = authorizeCaseCreate(principal, tenantId);
  if (!decision.allowed) {
    throw new CaseRuleError({ code: decision.reason, message: "Not authorized to create a case." });
  }

  // The opener must have a staff row: `case_record.opened_by` references one.
  const staffRow = await client.query(STAFF_SQL, [tenantId, principal.subject]);
  if ((staffRow.rowCount ?? 0) === 0) {
    throw new CaseRuleError({
      code: "unknown_actor",
      message: "The authenticated subject has no staff record in this tenant."
    });
  }

  const state = buildCase({
    caseId: randomUUID(),
    tenantId,
    caseType: request.caseType,
    summary: request.summary,
    ...(request.priority === undefined ? {} : { priority: request.priority }),
    customerReference: request.customerReference ?? null,
    slaDueAt: request.slaDueAt ?? null,
    openedBySubject: principal.subject,
    at
  });

  await client.query(INSERT_SQL, [
    state.caseId,
    state.tenantId,
    state.caseType,
    state.priority,
    state.summary,
    state.customerReference,
    state.openedBySubject,
    state.openedAt,
    toDate(state.slaDueAt)
  ]);

  if (request.requestId != null) {
    const linked = await client.query(
      `UPDATE operational_request SET case_id = $1, updated_at = now()
        WHERE id = $2 AND tenant_id = $3`,
      [state.caseId, request.requestId, tenantId]
    );
    if ((linked.rowCount ?? 0) === 0) {
      throw new CaseRuleError({
        code: "link_target_not_found",
        message: "The request to link was not found."
      });
    }
  }

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action: "case.created",
    outcome: "SUCCEEDED",
    actor: auditActor(principal),
    resourceType: "CASE",
    resourceId: state.caseId,
    sourceModule: "tovaryn-api",
    afterState: { status: state.status, case_type: state.caseType, priority: state.priority },
    metadata: request.requestId == null ? {} : { linked_request_id: request.requestId }
  });

  return { state, linkedRequestIds: await linkedRequestIds(client, tenantId, state.caseId) };
}

/**
 * Load → authorize → apply the rules → compare-and-swap → audit, inside the
 * caller's transaction.
 *
 * `command.expectedVersion` expresses the caller's view (rejecting a stale
 * client); the `WHERE version` guard closes the window between our load and our
 * write. Both are needed and neither replaces the other.
 */
async function commandInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  caseId: string,
  cmd: CaseCommand
): Promise<CaseView> {
  const state = await loadState(client, tenantId, caseId);
  if (state === null) {
    throw new CaseRuleError({ code: "not_found", message: "The requested case was not found." });
  }

  // Authorization is re-checked against the stored state, so the rule sees what
  // is actually there rather than what a caller claimed, and so the worker
  // applies exactly the same checks as the boundary (AGENTS.md).
  const decided = handleCaseCommand(principal, state, cmd);
  if (!decided.ok) {
    throw new CaseRuleError(decided.error);
  }
  const next = decided.state;

  const { rowCount } = await client.query(COMMIT_SQL, [
    next.caseId,
    next.tenantId,
    cmd.expectedVersion,
    next.status,
    next.priority,
    next.assigneeSubject,
    next.resolutionNote,
    toDate(next.slaDueAt),
    toDate(next.resolvedAt),
    toDate(next.closedAt),
    new Date(next.updatedAt).toISOString()
  ]);

  if (rowCount === 0) {
    throw new CaseRuleError({
      code: "version_conflict",
      message: `Case ${caseId} was changed by someone else; reload and retry.`
    });
  }

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action:
      cmd.type === "assign" ? "case.assigned" : actionForTransition(state.status, next.status),
    outcome: "SUCCEEDED",
    actor: auditActor(principal),
    resourceType: "CASE",
    resourceId: caseId,
    sourceModule: "tovaryn-api",
    beforeState: { status: state.status, assignee_subject: state.assigneeSubject },
    afterState: { status: next.status, assignee_subject: next.assigneeSubject },
    metadata: cmd.type === "assign" ? { reassignment: state.assigneeSubject !== null } : {}
  });

  return { state: next, linkedRequestIds: await linkedRequestIds(client, tenantId, caseId) };
}

function claimFor(
  principal: Principal,
  tenantId: string,
  idempotency: CaseIdempotency
): IdempotencyClaim {
  return {
    tenantId,
    // §7 scope: the client, not the user. When the token carries no `azp`, the
    // subject is a safe narrower partition — two callers can never collide.
    scope: principal.clientId ?? principal.subject,
    operation: idempotency.operation,
    key: idempotency.key,
    fingerprint: idempotency.fingerprint,
    // §20: no institutional window is agreed yet (D11/D15), so the record is
    // retained rather than given an invented expiry.
    expiresAt: null,
    at: idempotency.at
  };
}

/** Translate an idempotency outcome that did not produce a fresh effect. */
function idempotencyFailure(
  outcome: Exclude<Awaited<ReturnType<typeof withIdempotency>>["outcome"], "created">
): CaseServiceError {
  switch (outcome) {
    case "conflict":
      return {
        code: "idempotency_conflict",
        message: "This Idempotency-Key was already used for a different request."
      };
    case "expired":
      return {
        code: "idempotency_expired",
        message: "This Idempotency-Key is past its retention window. Generate a new key."
      };
    case "in_progress":
      return {
        code: "idempotency_in_progress",
        message: "A request with this Idempotency-Key is still in progress."
      };
    case "unknown_outcome":
      return {
        code: "unknown_outcome",
        message: "The original request's outcome is unknown; resolve it by enquiry before retrying."
      };
    default:
      return { code: "unknown_outcome", message: "The idempotency outcome could not be determined." };
  }
}

export function createCaseService(pool: Pool): CaseService {
  async function create(
    principal: Principal,
    tenantId: string,
    request: CreateCaseRequest,
    idempotency?: CaseIdempotency
  ): Promise<CaseViewOutcome> {
    try {
      if (idempotency === undefined) {
        const view = await runInTransaction(pool, (client) =>
          createInClient(client, principal, tenantId, request, new Date().toISOString())
        );
        return { ok: true, view };
      }

      let created: CaseView | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          created = await createInClient(client, principal, tenantId, request, idempotency.at);
          // The produced record is a case, not an operational request.
          return { requestId: null, responseReference: created.state.caseId };
        }
      );

      if (outcome.outcome === "created") {
        if (created !== undefined) return { ok: true, view: created };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        if (outcome.responseReference === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        const view = await getView(pool, tenantId, outcome.responseReference);
        if (view === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        return { ok: true, view, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  async function command(
    principal: Principal,
    tenantId: string,
    caseId: string,
    cmd: CaseCommand,
    idempotency?: CaseIdempotency
  ): Promise<CaseViewOutcome> {
    try {
      if (idempotency === undefined) {
        const view = await runInTransaction(pool, (client) =>
          commandInClient(client, principal, tenantId, caseId, cmd)
        );
        return { ok: true, view };
      }

      let applied: CaseView | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          applied = await commandInClient(client, principal, tenantId, caseId, cmd);
          return { requestId: null, responseReference: caseId };
        }
      );

      if (outcome.outcome === "created") {
        if (applied !== undefined) return { ok: true, view: applied };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        const view = await getView(pool, tenantId, outcome.responseReference ?? caseId);
        if (view === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        return { ok: true, view, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  return {
    create,
    command,

    async get(tenantId, caseId) {
      return getView(pool, tenantId, caseId);
    },

    async list(query: CaseQuery): Promise<CaseViewPage> {
      if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200) {
        throw new RangeError("case query limit must be between 1 and 200");
      }

      const conditions = ["c.tenant_id = $1"];
      const values: unknown[] = [query.tenantId];
      const add = (column: string, value: unknown | undefined): void => {
        if (value === undefined) return;
        values.push(value);
        conditions.push(`${column} = $${values.length}`);
      };
      add("c.status", query.status);
      add("c.case_type", query.caseType);
      add("c.assignee_subject", query.assigneeSubject);

      if (query.cursor !== undefined && query.cursor !== null) {
        const at = values.length + 1;
        const id = values.length + 2;
        values.push(new Date(query.cursor.openedAt), query.cursor.id);
        conditions.push(`(c.opened_at, c.id) < ($${at}, $${id})`);
      }

      const limitParam = values.length + 1;
      values.push(query.limit + 1);

      const sql = `${LIST_SQL} AND ${conditions.join(" AND ")}
 ORDER BY c.opened_at DESC, c.id DESC
 LIMIT $${limitParam}`;

      const { rows } = await pool.query(sql, values);
      const fetched = (rows as CaseRow[]).map(toState);
      const hasMore = fetched.length > query.limit;
      const states = hasMore ? fetched.slice(0, query.limit) : fetched;
      const last = states.at(-1);

      const links = await linksFor(
        pool,
        query.tenantId,
        states.map((state) => state.caseId)
      );

      return {
        cases: states.map((state) => ({ state, linkedRequestIds: links.get(state.caseId) ?? [] })),
        nextCursor: hasMore && last !== undefined ? { openedAt: last.openedAt, id: last.caseId } : null
      };
    }
  };
}
