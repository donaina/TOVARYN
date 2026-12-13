// Approved-operation executor (issue #126).
//
// Executes PENDING operations created by approval, one at a time, through the
// neutral CBA adapter. The ordering is the safety property:
//
//   1. claim   — one transaction moves PENDING → RUNNING (attempt_count 0 → 1),
//                records who claimed it, and COMMITS before any CBA call. A
//                concurrent worker skips the locked row; a second claim of the
//                same operation is impossible because attempt_count is no
//                longer 0.
//   2. execute — the adapter call happens outside any database transaction.
//   3. record  — one transaction writes the final status, request outcome,
//                external link, audit event and outbox event, but only while
//                the row is still RUNNING under this worker's claim.
//
// If the process dies between 1 and 3, the row stays RUNNING. The next batch
// moves RUNNING rows whose lease expired to UNKNOWN (`lease_expired`) for the
// B17 operator path. Nothing is ever executed twice and nothing is retried.
//
// Before the adapter call, the worker re-checks the recorded approval
// (evaluateExecutionAuthorization, issue #153): a checker distinct from the
// maker, both active staff in this tenant, audited approval by that checker,
// and a matching operation type. If it fails, nothing is sent.
//
// The stored command can contain personal data. It is read here and handed to
// the adapter; it is never written to audit, outbox or logs.

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import type { CbaAdapter } from "@tovaryn/contracts";

import {
  type ExecutionAuthorizationFacts,
  evaluateExecutionAuthorization,
  classifyAdapterError,
  classifyAdapterStatus,
  type ExecutionClassification,
  type ExecutionCommand,
  parseStoredCommand
} from "../domain/operation-execution.js";
import { appendAuditEvent } from "./audit-store.js";
import { runInTransaction } from "./case-support.js";
import { enqueueEvent } from "./outbox-store.js";

export type OperationExecutorAdapter = Pick<
  CbaAdapter,
  "descriptor" | "changePhone" | "createClient" | "createSavingsApplication"
>;

export interface OperationExecutorOptions {
  tenantId: string;
  workerId: string;
  batchLimit: number;
  /** A RUNNING claim older than this is moved to UNKNOWN. Must exceed the adapter's worst-case call time. */
  leaseMs: number;
  now?: () => Date;
}

export interface OperationExecutionBatchSummary {
  recovered: number;
  claimed: number;
  succeeded: number;
  failed: number;
  unknown: number;
  /** Outcome not recorded because the claim was lost (lease recovered elsewhere). */
  lostClaims: number;
}

interface ClaimedOperation {
  id: string;
  requestId: string;
  operationType: string;
  requestType: string;
  customerReference: string | null;
  commandPayload: unknown;
  authorization: ExecutionAuthorizationFacts;
}

interface Outcome extends ExecutionClassification {
  /** CBA-side identifier confirmed by the adapter, if any. */
  externalReference: string | null;
  /** Entity to link on success; null when the request creates no CBA entity. */
  link: { sourceEntityType: "client" | "savings_account"; sourceEntityId: string } | null;
}

const ACTOR_TYPE = "SCHEDULED_JOB" as const;

const CLAIM_SQL = `
SELECT o.id, o.request_id, o.operation_type,
       r.request_type, r.customer_reference, r.command_payload
  FROM operation o
  JOIN operational_request r ON r.id = o.request_id AND r.tenant_id = o.tenant_id
 WHERE o.tenant_id = $1
   AND o.status = 'PENDING'
   AND o.attempt_count = 0
   AND r.status = 'APPROVED'
 ORDER BY o.created_at, o.id
 LIMIT 1
 FOR UPDATE OF o SKIP LOCKED`;

const MARK_RUNNING_SQL = `
UPDATE operation
   SET status = 'RUNNING', attempt_count = attempt_count + 1,
       claimed_by = $3, claimed_at = $4, started_at = $4, updated_at = $4
 WHERE id = $1 AND tenant_id = $2 AND status = 'PENDING' AND attempt_count = 0`;

// Facts for the execution-time authorization re-check (issue #153), read in the
// claim transaction. Staff rows are matched in the request's own tenant, and
// the approval evidence must come from the recorded checker.
const AUTHORIZATION_FACTS_SQL = `
SELECT r.request_type,
       maker.id::text           AS maker_staff_id,
       maker.external_subject   AS maker_subject,
       maker.status             AS maker_status,
       checker.id::text         AS checker_staff_id,
       checker.external_subject AS checker_subject,
       checker.status           AS checker_status,
       r.decided_at,
       EXISTS (SELECT 1 FROM audit_event a
                WHERE a.tenant_id = r.tenant_id AND a.action = 'request.approved'
                  AND a.outcome = 'SUCCEEDED' AND a.actor_type = 'USER'
                  AND a.actor_id = checker.external_subject
                  AND a.resource_type = 'OPERATIONAL_REQUEST' AND a.resource_id = r.id::text)
         AS approval_audited,
       EXISTS (SELECT 1 FROM audit_event a
                WHERE a.tenant_id = r.tenant_id AND a.action = 'operation.execution.created'
                  AND a.outcome = 'SUCCEEDED' AND a.actor_type = 'USER'
                  AND a.actor_id = checker.external_subject
                  AND a.resource_type = 'OPERATION' AND a.resource_id = $3)
         AS operation_audited
  FROM operational_request r
  LEFT JOIN staff_user maker   ON maker.id = r.created_by AND maker.tenant_id = r.tenant_id
  LEFT JOIN staff_user checker ON checker.id = r.decided_by AND checker.tenant_id = r.tenant_id
 WHERE r.id = $1 AND r.tenant_id = $2`;

const RECOVER_SQL = `
UPDATE operation
   SET status = 'UNKNOWN', failure_type = 'lease_expired', completed_at = $3, updated_at = $3
 WHERE id IN (
   SELECT id FROM operation
    WHERE tenant_id = $1 AND status = 'RUNNING' AND claimed_at <= $2
    ORDER BY claimed_at
    LIMIT $4
    FOR UPDATE SKIP LOCKED)
RETURNING id, request_id, operation_type, claimed_by`;

const FINISH_SQL = `
UPDATE operation
   SET status = $4, external_reference = $5, failure_type = $6,
       completed_at = $7, updated_at = $7
 WHERE id = $1 AND tenant_id = $2 AND status = 'RUNNING' AND claimed_by = $3
RETURNING id`;

const REQUEST_OUTCOME_SQL = `
UPDATE operational_request
   SET outcome_status = $3, updated_at = $4
 WHERE id = $1 AND tenant_id = $2`;

// Outbox §4 naming: <domain>.<entity>.<past-tense-action>. The same names are
// used as audit actions so the two evidence streams join on one vocabulary.
const OUTCOME_EVENT: Record<"RUNNING" | "SUCCEEDED" | "FAILED" | "UNKNOWN", string> = {
  RUNNING: "operation.execution.started",
  SUCCEEDED: "operation.execution.succeeded",
  FAILED: "operation.execution.failed",
  UNKNOWN: "operation.execution.unconfirmed"
};

function emptySummary(): OperationExecutionBatchSummary {
  return { recovered: 0, claimed: 0, succeeded: 0, failed: 0, unknown: 0, lostClaims: 0 };
}

async function writeEvidence(
  client: PoolClient,
  tenantId: string,
  workerId: string,
  operationId: string,
  requestId: string,
  operationType: string,
  status: "RUNNING" | "SUCCEEDED" | "FAILED" | "UNKNOWN",
  occurredAt: string,
  detail: { failureType: string | null; externalReference: string | null }
): Promise<void> {
  const action = OUTCOME_EVENT[status];
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action,
    outcome: status === "FAILED" ? "FAILED" : "SUCCEEDED",
    actor: { type: ACTOR_TYPE, id: workerId },
    resourceType: "OPERATION",
    resourceId: operationId,
    sourceModule: "tovaryn-operation-executor",
    occurredAt,
    correlationId: requestId,
    requestId,
    reason: null,
    beforeState: null,
    afterState: {
      status,
      operation_type: operationType,
      ...(detail.failureType === null ? {} : { failure_type: detail.failureType }),
      ...(detail.externalReference === null ? {} : { external_reference: detail.externalReference })
    },
    metadata: { request_id: requestId }
  });
  await enqueueEvent(client, {
    tenantId,
    aggregateType: "OPERATION",
    aggregateId: operationId,
    eventType: action,
    eventVersion: "1.0",
    producer: "tovaryn-operation-executor",
    occurredAt,
    correlationId: requestId,
    causationId: null,
    payload: {
      operation_id: operationId,
      request_id: requestId,
      operation_type: operationType,
      status,
      ...(detail.failureType === null ? {} : { failure_type: detail.failureType }),
      ...(detail.externalReference === null ? {} : { external_reference: detail.externalReference })
    }
  });
}

/** Move abandoned RUNNING claims to UNKNOWN. Never re-executes them. */
async function recoverExpiredClaims(
  pool: Pool,
  options: OperationExecutorOptions,
  now: Date
): Promise<number> {
  const cutoff = new Date(now.getTime() - options.leaseMs).toISOString();
  const at = now.toISOString();
  return runInTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string; request_id: string; operation_type: string }>(
      RECOVER_SQL,
      [options.tenantId, cutoff, at, options.batchLimit]
    );
    for (const row of rows) {
      await client.query(REQUEST_OUTCOME_SQL, [row.request_id, options.tenantId, "UNKNOWN", at]);
      await writeEvidence(
        client,
        options.tenantId,
        options.workerId,
        row.id,
        row.request_id,
        row.operation_type,
        "UNKNOWN",
        at,
        { failureType: "lease_expired", externalReference: null }
      );
    }
    return rows.length;
  });
}

async function claimNext(
  pool: Pool,
  options: OperationExecutorOptions,
  now: Date
): Promise<ClaimedOperation | null> {
  const at = now.toISOString();
  return runInTransaction(pool, async (client) => {
    const { rows } = await client.query<{
      id: string;
      request_id: string;
      operation_type: string;
      request_type: string;
      customer_reference: string | null;
      command_payload: unknown;
    }>(CLAIM_SQL, [options.tenantId]);
    const row = rows[0];
    if (row === undefined) return null;

    const updated = await client.query(MARK_RUNNING_SQL, [row.id, options.tenantId, options.workerId, at]);
    if (updated.rowCount !== 1) return null;

    const facts = await client.query<{
      maker_staff_id: string | null;
      maker_subject: string | null;
      maker_status: string | null;
      checker_staff_id: string | null;
      checker_subject: string | null;
      checker_status: string | null;
      decided_at: Date | string | null;
      approval_audited: boolean;
      operation_audited: boolean;
    }>(AUTHORIZATION_FACTS_SQL, [row.request_id, options.tenantId, row.id]);
    const f = facts.rows[0];
    const authorization: ExecutionAuthorizationFacts = {
      requestType: row.request_type,
      operationType: row.operation_type,
      makerStaffId: f?.maker_staff_id ?? null,
      makerSubject: f?.maker_subject ?? null,
      makerStatus: f?.maker_status ?? null,
      checkerStaffId: f?.checker_staff_id ?? null,
      checkerSubject: f?.checker_subject ?? null,
      checkerStatus: f?.checker_status ?? null,
      decidedAt: f?.decided_at == null ? null : new Date(f.decided_at).toISOString(),
      approvalAudited: f?.approval_audited === true,
      operationAudited: f?.operation_audited === true
    };

    await writeEvidence(
      client,
      options.tenantId,
      options.workerId,
      row.id,
      row.request_id,
      row.operation_type,
      "RUNNING",
      at,
      { failureType: null, externalReference: null }
    );

    return {
      id: row.id,
      requestId: row.request_id,
      operationType: row.operation_type,
      requestType: row.request_type,
      customerReference: row.customer_reference,
      commandPayload: row.command_payload,
      authorization
    };
  });
}

async function callAdapter(
  adapter: OperationExecutorAdapter,
  tenantId: string,
  command: ExecutionCommand
): Promise<Outcome> {
  try {
    switch (command.kind) {
      case "PHONE_CHANGE": {
        const result = await adapter.changePhone({
          tenantId,
          clientId: command.clientId,
          mobileNo: command.mobileNo
        });
        return { ...classifyAdapterStatus(result.status), externalReference: result.clientId, link: null };
      }
      case "ONBOARDING_CLIENT": {
        const result = await adapter.createClient({
          tenantId,
          firstname: command.firstname,
          lastname: command.lastname,
          active: command.active,
          officeId: command.officeId,
          legalFormId: command.legalFormId,
          dateFormat: command.dateFormat,
          activationDate: command.activationDate,
          locale: command.locale
        });
        return {
          ...classifyAdapterStatus(result.status),
          externalReference: result.clientId,
          link: { sourceEntityType: "client", sourceEntityId: result.clientId }
        };
      }
      case "SAVINGS_APPLICATION": {
        const result = await adapter.createSavingsApplication({
          tenantId,
          clientId: command.clientId,
          productId: command.productId,
          dateFormat: command.dateFormat,
          locale: command.locale,
          submittedOnDate: command.submittedOnDate
        });
        return {
          ...classifyAdapterStatus(result.status),
          externalReference: result.savingsId,
          link: { sourceEntityType: "savings_account", sourceEntityId: result.savingsId }
        };
      }
    }
  } catch (error) {
    return { ...classifyAdapterError(error), externalReference: null, link: null };
  }
}

/**
 * Link the confirmed CBA entity to the request. Returns false when the same CBA
 * entity is already linked to a different TOVARYN record — for onboarding that
 * means the adapter's duplicate check matched a client another request created,
 * which an operator must review rather than silently share.
 */
async function linkExternalEntity(
  client: PoolClient,
  tenantId: string,
  requestId: string,
  sourceSystem: string,
  link: NonNullable<Outcome["link"]>,
  at: string
): Promise<boolean> {
  const inserted = await client.query(
    `INSERT INTO external_link (id, tenant_id, local_entity_type, local_entity_id, source_system,
                                source_entity_type, source_entity_id, copied_at, freshness_status,
                                created_at, updated_at)
     VALUES ($7, $1, 'operational_request', $2, $3, $4, $5, $6, 'COPIED', $6, $6)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [tenantId, requestId, sourceSystem, link.sourceEntityType, link.sourceEntityId, at, randomUUID()]
  );
  if (inserted.rowCount === 1) return true;

  const existing = await client.query<{ source_entity_id: string }>(
    `SELECT source_entity_id FROM external_link
      WHERE tenant_id = $1 AND local_entity_type = 'operational_request'
        AND local_entity_id = $2 AND source_entity_type = $3`,
    [tenantId, requestId, link.sourceEntityType]
  );
  return existing.rows[0]?.source_entity_id === link.sourceEntityId;
}

async function recordOutcome(
  pool: Pool,
  options: OperationExecutorOptions,
  sourceSystem: string,
  operation: ClaimedOperation,
  outcome: Outcome,
  now: Date
): Promise<"SUCCEEDED" | "FAILED" | "UNKNOWN" | "lost"> {
  const at = now.toISOString();
  return runInTransaction(pool, async (client) => {
    let status = outcome.status;
    let failureType = outcome.failureType;

    if (status === "SUCCEEDED" && outcome.link !== null) {
      const linked = await linkExternalEntity(
        client,
        options.tenantId,
        operation.requestId,
        sourceSystem,
        outcome.link,
        at
      );
      if (!linked) {
        status = "UNKNOWN";
        failureType = "external_link_conflict";
      }
    }

    const finished = await client.query(FINISH_SQL, [
      operation.id,
      options.tenantId,
      options.workerId,
      status,
      outcome.externalReference,
      failureType,
      at
    ]);
    if (finished.rowCount !== 1) {
      // The claim was recovered as UNKNOWN by another worker; leave that
      // record alone and undo any link written above.
      throw new LostClaimError();
    }

    await client.query(REQUEST_OUTCOME_SQL, [operation.requestId, options.tenantId, status, at]);
    if (status === "SUCCEEDED" && operation.requestType === "ONBOARDING_CLIENT" && outcome.externalReference) {
      await client.query(
        `UPDATE operational_request SET customer_reference = $3
          WHERE id = $1 AND tenant_id = $2 AND customer_reference IS NULL`,
        [operation.requestId, options.tenantId, outcome.externalReference]
      );
    }

    await writeEvidence(
      client,
      options.tenantId,
      options.workerId,
      operation.id,
      operation.requestId,
      operation.operationType,
      status,
      at,
      { failureType, externalReference: outcome.externalReference }
    );
    return status;
  }).catch((error: unknown) => {
    if (error instanceof LostClaimError) return "lost" as const;
    throw error;
  });
}

class LostClaimError extends Error {
  constructor() {
    super("operation claim lost before outcome was recorded");
    this.name = "LostClaimError";
  }
}

/**
 * One worker batch: recover expired claims, then claim and execute up to
 * `batchLimit` operations sequentially. Sequential on purpose: the reference
 * CBA is a single small instance, and ordering keeps evidence easy to read.
 */
export async function executePendingOperations(
  pool: Pool,
  adapter: OperationExecutorAdapter,
  options: OperationExecutorOptions
): Promise<OperationExecutionBatchSummary> {
  const now = options.now ?? (() => new Date());
  const summary = emptySummary();
  const sourceSystem = adapter.descriptor.adapterId;

  summary.recovered = await recoverExpiredClaims(pool, options, now());

  for (let i = 0; i < options.batchLimit; i += 1) {
    const operation = await claimNext(pool, options, now());
    if (operation === null) break;
    summary.claimed += 1;

    // Re-check the approval before anything is sent (issue #153).
    const authorized = evaluateExecutionAuthorization(operation.authorization);
    const parsed = parseStoredCommand(
      operation.requestType,
      operation.customerReference,
      operation.commandPayload
    );
    const outcome: Outcome = !authorized.ok
      ? // Nothing was sent: an approval that no longer holds is a definite failure.
        { status: "FAILED", failureType: authorized.failureType, externalReference: null, link: null }
      : parsed.ok
        ? await callAdapter(adapter, options.tenantId, parsed.command)
        : // Nothing was sent: a request that cannot be executed is a definite failure.
          { status: "FAILED", failureType: parsed.failureType, externalReference: null, link: null };

    const recorded = await recordOutcome(pool, options, sourceSystem, operation, outcome, now());
    if (recorded === "lost") summary.lostClaims += 1;
    else if (recorded === "SUCCEEDED") summary.succeeded += 1;
    else if (recorded === "FAILED") summary.failed += 1;
    else summary.unknown += 1;
  }

  return summary;
}
