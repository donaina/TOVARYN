// Retention policy, legal hold and read-only eligibility store (B12.2a).
//
// This module owns the durable side of the mechanism. It deliberately stops
// before deletion: the append-only audit guard needs an operator/role design
// before any job may bypass it, and D15 is still open. The status query is
// read-only and is the only thing an operator can run today.
//
// Every material change writes an ADMINISTRATIVE audit event in the same
// transaction as the policy or hold write (§23, §41). No duration is seeded and
// no policy is enabled by default; `enabled` is explicit input from the caller.

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import type { AuditActorType } from "../domain/audit.js";
import {
  AUDIT_RETENTION_CATEGORY,
  isRetentionTimestamp,
  retentionCutoff,
  RetentionValidationError,
  validateRetentionHoldInput,
  validateRetentionPolicyInput,
  type RetentionHold,
  type RetentionHoldInput,
  type RetentionPolicy,
  type RetentionPolicyInput,
  type RetentionPolicyVersion,
  type RetentionStatus
} from "../domain/retention.js";
import { appendAuditEvent } from "./audit-store.js";

/** The query surface shared by a pool and a checked-out client. */
export interface RetentionQueryable {
  query(_text: string, _values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface RetentionActor {
  id: string;
  type?: AuditActorType;
}

export type RetentionPolicyWrite =
  | { ok: true; policy: RetentionPolicy }
  | { ok: false; reason: "not_found" | "version_conflict" | "exists" };

export type RetentionHoldRelease =
  | { ok: true; hold: RetentionHold }
  | { ok: false; reason: "not_found" | "already_released" };

export interface RetentionStore {
  createPolicy(
    _tenantId: string,
    _input: RetentionPolicyInput,
    _actor: RetentionActor,
    _at?: string
  ): Promise<RetentionPolicyWrite>;
  updatePolicy(
    _tenantId: string,
    _dataCategory: string,
    _expectedVersion: number,
    _input: RetentionPolicyInput,
    _actor: RetentionActor,
    _at?: string
  ): Promise<RetentionPolicyWrite>;
  getPolicy(_tenantId: string, _dataCategory: string): Promise<RetentionPolicy | null>;
  listPolicies(_tenantId: string): Promise<RetentionPolicy[]>;
  listPolicyVersions(_tenantId: string, _dataCategory: string): Promise<RetentionPolicyVersion[]>;
  createHold(
    _tenantId: string,
    _input: RetentionHoldInput,
    _actor: RetentionActor
  ): Promise<RetentionHold>;
  releaseHold(
    _tenantId: string,
    _holdId: string,
    _actor: RetentionActor,
    _releaseReason: string,
    _at?: string
  ): Promise<RetentionHoldRelease>;
  listHolds(
    _tenantId: string,
    _options?: { dataCategory?: string; activeOnly?: boolean; asOf?: string }
  ): Promise<RetentionHold[]>;
  status(_tenantId: string, _dataCategory: string, _asOf: string): Promise<RetentionStatus>;
}

interface PolicyRow {
  id: string;
  tenant_id: string;
  data_category: string;
  active_retention_days: number;
  archive_retention_days: number;
  enabled: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface PolicyVersionRow {
  policy_id: string;
  tenant_id: string;
  data_category: string;
  version: number;
  active_retention_days: number;
  archive_retention_days: number;
  enabled: boolean;
  effective_from: Date;
  created_at: Date;
  created_by: string;
}

interface HoldRow {
  id: string;
  tenant_id: string;
  data_category: string;
  resource_type: string | null;
  resource_id: string | null;
  scope_from: Date | null;
  scope_to: Date | null;
  reason: string;
  authority: string;
  effective_from: Date;
  released_at: Date | null;
  released_by: string | null;
  release_reason: string | null;
  created_by: string;
  created_at: Date;
}

const POLICY_COLUMNS = `
  id, tenant_id, data_category, active_retention_days, archive_retention_days,
  enabled, version, created_at, updated_at`;

const HOLD_COLUMNS = `
  id, tenant_id, data_category, resource_type, resource_id, scope_from, scope_to,
  reason, authority, effective_from, released_at, released_by, release_reason,
  created_by, created_at`;

function toPolicy(row: PolicyRow): RetentionPolicy {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    dataCategory: row.data_category,
    activeRetentionDays: row.active_retention_days,
    archiveRetentionDays: row.archive_retention_days,
    enabled: row.enabled,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

function toVersion(row: PolicyVersionRow): RetentionPolicyVersion {
  return {
    policyId: row.policy_id,
    tenantId: row.tenant_id,
    dataCategory: row.data_category,
    version: row.version,
    activeRetentionDays: row.active_retention_days,
    archiveRetentionDays: row.archive_retention_days,
    enabled: row.enabled,
    effectiveFrom: row.effective_from.toISOString(),
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by
  };
}

function toHold(row: HoldRow): RetentionHold {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    dataCategory: row.data_category,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    scopeFrom: row.scope_from?.toISOString() ?? null,
    scopeTo: row.scope_to?.toISOString() ?? null,
    reason: row.reason,
    authority: row.authority,
    effectiveFrom: row.effective_from.toISOString(),
    releasedAt: row.released_at?.toISOString() ?? null,
    releasedBy: row.released_by,
    releaseReason: row.release_reason,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString()
  };
}

function atOrNow(at: string | undefined): string {
  return at === undefined ? new Date().toISOString() : new Date(at).toISOString();
}

function assertActor(actor: RetentionActor): void {
  if (typeof actor.id !== "string" || actor.id.trim() === "" || actor.id.length > 200) {
    throw new RetentionValidationError([
      { field: "actor.id", message: "must be a non-empty string of at most 200 characters." }
    ]);
  }
}

function assertReleaseReason(reason: string): void {
  if (typeof reason !== "string" || reason.trim() === "" || reason.trim().length > 1000) {
    throw new RetentionValidationError([
      { field: "releaseReason", message: "must be a non-empty string of at most 1000 characters." }
    ]);
  }
}

function policyAuditPayload(policy: RetentionPolicy): Record<string, unknown> {
  return {
    data_category: policy.dataCategory,
    active_retention_days: policy.activeRetentionDays,
    archive_retention_days: policy.archiveRetentionDays,
    enabled: policy.enabled,
    version: policy.version
  };
}

async function appendPolicyAudit(
  client: PoolClient,
  policy: RetentionPolicy,
  action: "retention.policy_created" | "retention.policy_updated",
  actor: RetentionActor,
  at: string,
  beforeState: unknown
): Promise<void> {
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId: policy.tenantId,
    eventType: "ADMINISTRATIVE",
    action,
    outcome: "SUCCEEDED",
    actor: { type: actor.type ?? "USER", id: actor.id },
    resourceType: "RETENTION_POLICY",
    resourceId: policy.id,
    sourceModule: "tovaryn-api",
    occurredAt: at,
    correlationId: null,
    requestId: null,
    reason: null,
    beforeState,
    afterState: policyAuditPayload(policy),
    metadata: { data_category: policy.dataCategory }
  });
}

async function insertVersion(
  client: PoolClient,
  policy: RetentionPolicy,
  effectiveFrom: string,
  actor: RetentionActor
): Promise<void> {
  await client.query(
    `INSERT INTO retention_policy_version
       (policy_id, tenant_id, data_category, version, active_retention_days,
        archive_retention_days, enabled, effective_from, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      policy.id,
      policy.tenantId,
      policy.dataCategory,
      policy.version,
      policy.activeRetentionDays,
      policy.archiveRetentionDays,
      policy.enabled,
      new Date(effectiveFrom),
      actor.id
    ]
  );
}

async function holdAudit(
  client: PoolClient,
  hold: RetentionHold,
  action: "retention.hold_created" | "retention.hold_released",
  actor: RetentionActor,
  at: string,
  beforeState: unknown,
  afterState: unknown
): Promise<void> {
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId: hold.tenantId,
    eventType: "ADMINISTRATIVE",
    action,
    outcome: "SUCCEEDED",
    actor: { type: actor.type ?? "USER", id: actor.id },
    resourceType: "RETENTION_HOLD",
    resourceId: hold.id,
    sourceModule: "tovaryn-api",
    occurredAt: at,
    correlationId: null,
    requestId: null,
    reason: hold.reason,
    beforeState,
    afterState,
    metadata: {
      data_category: hold.dataCategory,
      resource_type: hold.resourceType,
      resource_id: hold.resourceId,
      scope_from: hold.scopeFrom,
      scope_to: hold.scopeTo,
      authority: hold.authority
    }
  });
}

async function loadPolicy(
  db: RetentionQueryable,
  tenantId: string,
  dataCategory: string
): Promise<RetentionPolicy | null> {
  const { rows } = await db.query(
    `SELECT ${POLICY_COLUMNS}
       FROM retention_policy
      WHERE tenant_id = $1 AND data_category = $2`,
    [tenantId, dataCategory]
  );
  const row = rows[0] as PolicyRow | undefined;
  return row === undefined ? null : toPolicy(row);
}

async function loadHold(
  db: RetentionQueryable,
  tenantId: string,
  holdId: string
): Promise<RetentionHold | null> {
  const { rows } = await db.query(
    `SELECT ${HOLD_COLUMNS}
       FROM retention_hold
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, holdId]
  );
  const row = rows[0] as HoldRow | undefined;
  return row === undefined ? null : toHold(row);
}

/**
 * Read-only eligibility snapshot. The caller owns the transaction; the CLI wraps
 * it in `BEGIN READ ONLY` so a status query cannot write through a mistake.
 *
 * Eligibility uses `recorded_at`, not the producer-supplied `occurred_at`. A
 * backdated event must not become immediately deletable. Time-scoped holds use
 * the same ingestion clock.
 */
export async function readRetentionStatus(
  db: RetentionQueryable,
  tenantId: string,
  dataCategory: string,
  asOf: string
): Promise<RetentionStatus> {
  if (!isRetentionTimestamp(asOf)) {
    throw new RangeError("asOf must be an ISO-8601 UTC timestamp.");
  }
  const policy = await loadPolicy(db, tenantId, dataCategory);
  const holds = await db.query(
    `SELECT count(*)::int AS count
       FROM retention_hold
      WHERE tenant_id = $1
        AND data_category = $2
        AND released_at IS NULL
        AND effective_from <= $3`,
    [tenantId, dataCategory, new Date(asOf)]
  );
  const activeHoldCount = (holds.rows[0] as { count: number }).count;

  if (policy === null) {
    return {
      tenantId,
      dataCategory,
      asOf,
      supported: dataCategory === AUDIT_RETENTION_CATEGORY,
      configured: false,
      enabled: false,
      policyVersion: null,
      archiveCutoff: null,
      dueCount: 0,
      heldCount: 0,
      eligibleCount: 0,
      activeHoldCount
    };
  }

  if (dataCategory !== AUDIT_RETENTION_CATEGORY) {
    return {
      tenantId,
      dataCategory,
      asOf,
      supported: false,
      configured: true,
      enabled: policy.enabled,
      policyVersion: policy.version,
      archiveCutoff: null,
      dueCount: 0,
      heldCount: 0,
      eligibleCount: 0,
      activeHoldCount
    };
  }

  const cutoff = retentionCutoff(policy, asOf);
  const { rows } = await db.query(
    `SELECT
       count(*) FILTER (WHERE e.recorded_at < $2)::int AS due,
       count(*) FILTER (
         WHERE e.recorded_at < $2
           AND EXISTS (
             SELECT 1
               FROM retention_hold h
              WHERE h.tenant_id = e.tenant_id
                AND h.data_category = $3
                AND h.released_at IS NULL
                AND h.effective_from <= $4
                AND (h.resource_type IS NULL
                     OR (h.resource_type = e.resource_type AND h.resource_id = e.resource_id))
                AND (h.scope_from IS NULL OR e.recorded_at >= h.scope_from)
                AND (h.scope_to IS NULL OR e.recorded_at < h.scope_to)
           )
       )::int AS held
     FROM audit_event e
    WHERE e.tenant_id = $1`,
    [tenantId, new Date(cutoff), dataCategory, new Date(asOf)]
  );
  const counts = rows[0] as { due: number; held: number };
  return {
    tenantId,
    dataCategory,
    asOf,
    supported: true,
    configured: true,
    enabled: policy.enabled,
    policyVersion: policy.version,
    archiveCutoff: cutoff,
    dueCount: counts.due,
    heldCount: counts.held,
    eligibleCount: counts.due - counts.held,
    activeHoldCount
  };
}

export function createRetentionStore(pool: Pool): RetentionStore {
  return {
    async createPolicy(tenantId, input, actor, at) {
      assertActor(actor);
      const normalized = validateRetentionPolicyInput(input);
      const occurredAt = atOrNow(at);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `INSERT INTO retention_policy
             (id, tenant_id, data_category, active_retention_days,
              archive_retention_days, enabled, version, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)
           ON CONFLICT (tenant_id, data_category) DO NOTHING
           RETURNING ${POLICY_COLUMNS}`,
          [
            randomUUID(),
            tenantId,
            normalized.dataCategory,
            normalized.activeRetentionDays,
            normalized.archiveRetentionDays,
            normalized.enabled,
            new Date(occurredAt)
          ]
        );
        if (rows.length === 0) {
          await client.query("ROLLBACK");
          return { ok: false, reason: "exists" };
        }

        const policy = toPolicy(rows[0] as PolicyRow);
        await insertVersion(client, policy, occurredAt, actor);
        await appendPolicyAudit(client, policy, "retention.policy_created", actor, occurredAt, null);
        await client.query("COMMIT");
        return { ok: true, policy };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async updatePolicy(tenantId, dataCategory, expectedVersion, input, actor, at) {
      assertActor(actor);
      const normalized = validateRetentionPolicyInput(input);
      if (normalized.dataCategory !== dataCategory) {
        throw new RetentionValidationError([
          {
            field: "dataCategory",
            message: "is the policy identity and cannot be changed by an update."
          }
        ]);
      }
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        throw new RangeError("expectedVersion must be a positive integer.");
      }
      const occurredAt = atOrNow(at);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(
          `SELECT ${POLICY_COLUMNS}
             FROM retention_policy
            WHERE tenant_id = $1 AND data_category = $2
            FOR UPDATE`,
          [tenantId, dataCategory]
        );
        const current = locked.rows[0] as PolicyRow | undefined;
        if (current === undefined) {
          await client.query("ROLLBACK");
          return { ok: false, reason: "not_found" };
        }
        if (current.version !== expectedVersion) {
          await client.query("ROLLBACK");
          return { ok: false, reason: "version_conflict" };
        }

        const { rows } = await client.query(
          `UPDATE retention_policy
              SET data_category = $3,
                  active_retention_days = $4,
                  archive_retention_days = $5,
                  enabled = $6,
                  version = version + 1,
                  updated_at = $7
            WHERE id = $1 AND tenant_id = $2
            RETURNING ${POLICY_COLUMNS}`,
          [
            current.id,
            tenantId,
            normalized.dataCategory,
            normalized.activeRetentionDays,
            normalized.archiveRetentionDays,
            normalized.enabled,
            new Date(occurredAt)
          ]
        );
        const policy = toPolicy(rows[0] as PolicyRow);
        await insertVersion(client, policy, occurredAt, actor);
        await appendPolicyAudit(
          client,
          policy,
          "retention.policy_updated",
          actor,
          occurredAt,
          policyAuditPayload(toPolicy(current))
        );
        await client.query("COMMIT");
        return { ok: true, policy };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async getPolicy(tenantId, dataCategory) {
      return loadPolicy(pool, tenantId, dataCategory);
    },

    async listPolicies(tenantId) {
      const { rows } = await pool.query(
        `SELECT ${POLICY_COLUMNS}
           FROM retention_policy
          WHERE tenant_id = $1
          ORDER BY data_category`,
        [tenantId]
      );
      return (rows as PolicyRow[]).map(toPolicy);
    },

    async listPolicyVersions(tenantId, dataCategory) {
      const { rows } = await pool.query(
        `SELECT policy_id, tenant_id, data_category, version, active_retention_days,
                archive_retention_days, enabled, effective_from, created_at, created_by
           FROM retention_policy_version
          WHERE tenant_id = $1 AND data_category = $2
          ORDER BY version DESC`,
        [tenantId, dataCategory]
      );
      return (rows as PolicyVersionRow[]).map(toVersion);
    },

    async createHold(tenantId, input, actor) {
      assertActor(actor);
      const normalized = validateRetentionHoldInput(input);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const id = randomUUID();
        const { rows } = await client.query(
          `INSERT INTO retention_hold
             (id, tenant_id, data_category, resource_type, resource_id, scope_from,
              scope_to, reason, authority, effective_from, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING ${HOLD_COLUMNS}`,
          [
            id,
            tenantId,
            normalized.dataCategory,
            normalized.resourceType ?? null,
            normalized.resourceId ?? null,
            normalized.scopeFrom === null ? null : new Date(normalized.scopeFrom!),
            normalized.scopeTo === null ? null : new Date(normalized.scopeTo!),
            normalized.reason,
            normalized.authority,
            new Date(normalized.effectiveFrom!),
            normalized.createdBy
          ]
        );
        const hold = toHold(rows[0] as HoldRow);
        await holdAudit(client, hold, "retention.hold_created", actor, hold.createdAt, null, {
          data_category: hold.dataCategory,
          reason: hold.reason,
          authority: hold.authority,
          effective_from: hold.effectiveFrom
        });
        await client.query("COMMIT");
        return hold;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async releaseHold(tenantId, holdId, actor, releaseReason, at) {
      assertActor(actor);
      assertReleaseReason(releaseReason);
      const occurredAt = atOrNow(at);
      const normalizedReason = releaseReason.trim();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `UPDATE retention_hold
              SET released_at = $3,
                  released_by = $4,
                  release_reason = $5
            WHERE tenant_id = $1 AND id = $2 AND released_at IS NULL
            RETURNING ${HOLD_COLUMNS}`,
          [tenantId, holdId, new Date(occurredAt), actor.id, normalizedReason]
        );
        if (rows.length === 0) {
          const existing = await loadHold(client, tenantId, holdId);
          await client.query("ROLLBACK");
          return {
            ok: false,
            reason: existing === null ? "not_found" : "already_released"
          };
        }
        const hold = toHold(rows[0] as HoldRow);
        await holdAudit(
          client,
          hold,
          "retention.hold_released",
          actor,
          occurredAt,
          { released_at: null },
          { released_at: hold.releasedAt, released_by: hold.releasedBy, reason: hold.releaseReason }
        );
        await client.query("COMMIT");
        return { ok: true, hold };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async listHolds(tenantId, options = {}) {
      const conditions = ["tenant_id = $1"];
      const values: unknown[] = [tenantId];
      if (options.dataCategory !== undefined) {
        values.push(options.dataCategory);
        conditions.push(`data_category = $${values.length}`);
      }
      if (options.activeOnly === true) {
        conditions.push("released_at IS NULL");
        if (options.asOf !== undefined) {
          values.push(new Date(options.asOf));
          conditions.push(`effective_from <= $${values.length}`);
        }
      }
      const { rows } = await pool.query(
        `SELECT ${HOLD_COLUMNS}
           FROM retention_hold
          WHERE ${conditions.join(" AND ")}
          ORDER BY created_at DESC, id`,
        values
      );
      return (rows as HoldRow[]).map(toHold);
    },

    async status(tenantId, dataCategory, asOf) {
      return readRetentionStatus(pool, tenantId, dataCategory, asOf);
    }
  };
}
