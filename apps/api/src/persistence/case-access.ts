// Who can see a case (W5.1). Rules: docs/11-Build-Packs/case-management/r1/permissions.md
//
// The ONLY place that reads case_record. Lists, single cases, comments, evidence
// and linked documents all read it through `casesFor`, which says of each case
// whether this person can see it. tests/contract/case-access.test.mjs fails when
// other code reads the table directly.

import type { Pool } from "pg";

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind } from "../domain/audit.js";
import type { CaseServiceError, CaseStatus } from "../domain/case.js";
import { recordAuditEvent } from "./audit-store.js";
import { CaseRuleError, type CaseQueryable } from "./case-support.js";

/** Adds a value to the query being built and returns its placeholder. */
export type Bind = (_value: unknown) => string;

/** Collects a query's values in the order they are used. */
export function binder(values: unknown[]): Bind {
  return (value) => `$${values.push(value)}`;
}

/** The teams this person is in now. `tenant` is a placeholder already bound. */
export function ownTeams(principal: Principal, tenant: string, bind: Bind): string {
  return `(SELECT m.team_id FROM staff_team_member m JOIN staff_user u ON u.id = m.staff_user_id
            WHERE u.tenant_id = ${tenant}::uuid AND u.external_subject = ${bind(principal.subject)} AND m.removed_at IS NULL)`;
}

/**
 * The institution's cases, for use after FROM. Each row has every column of
 * case_record, and `visible`: whether this person can see it.
 *
 * An empty branch list on a profile reaches no case. That is stricter than
 * `branchAllowed`, which requests use and which treats it as every branch.
 */
export function casesFor(principal: Principal, tenantId: string, bind: Bind): string {
  const tenant = bind(tenantId);
  const rules = [tenantAllowed(principal, tenantId) ? "true" : "false"];
  if (!hasPermission(principal, "case.all_branches")) {
    // The check starts with the institution's first branch, active or retired.
    rules.push(`(NOT EXISTS (SELECT 1 FROM branch b WHERE b.tenant_id = ${tenant}::uuid)
                 OR coalesce(r.branch_code = ANY(${bind([...principal.branchIds])}::text[]), false))`);
  }
  if (!hasPermission(principal, "case.view_restricted")) {
    rules.push(`(NOT r.restricted OR coalesce(r.assignee_subject = ${bind(principal.subject)}, false)
                 OR coalesce(r.team_id IN ${ownTeams(principal, tenant, bind)}, false))`);
  }
  return `(SELECT r.*, (${rules.join(" AND ")}) AS visible FROM case_record r WHERE r.tenant_id = ${tenant}::uuid)`;
}

/** What a rule needs to know about one case before acting on it. */
export interface CaseAccess {
  tenantId: string;
  status: CaseStatus;
  restricted: boolean;
  assigneeSubject: string | null;
  teamId: string | null;
  reopenCount: number;
  visible: boolean;
}

/**
 * `lock` keeps the case as it is until the caller's transaction ends. "alone" also
 * makes others who add to it wait, for rules that count what is there.
 */
export async function readCaseAccess(
  db: CaseQueryable, principal: Principal, tenantId: string, caseId: string, lock: boolean | "alone" = false
): Promise<CaseAccess | null> {
  const values: unknown[] = [];
  const bind = binder(values);
  const { rows } = await db.query(
    `SELECT c.tenant_id, c.status, c.restricted, c.assignee_subject, c.team_id, c.reopen_count, c.visible
       FROM ${casesFor(principal, tenantId, bind)} c
      WHERE c.id = ${bind(caseId)}${lock === "alone" ? " FOR NO KEY UPDATE OF c" : lock ? " FOR SHARE OF c" : ""}`,
    values
  );
  const row = rows[0] as {
    tenant_id: string; status: string; restricted: boolean; assignee_subject: string | null; team_id: string | null;
    reopen_count: number; visible: boolean;
  } | undefined;
  return row === undefined
    ? null
    : {
        tenantId: row.tenant_id, status: row.status as CaseStatus, restricted: row.restricted,
        assigneeSubject: row.assignee_subject, teamId: row.team_id, reopenCount: row.reopen_count, visible: row.visible
      };
}

export async function canSeeCase(db: CaseQueryable, principal: Principal, tenantId: string, caseId: string): Promise<boolean> {
  return (await readCaseAccess(db, principal, tenantId, caseId))?.visible === true;
}

/** Looks the same as a missing case. `restricted` is for the audit trail only. */
export class HiddenCaseError extends CaseRuleError {
  readonly restricted: boolean;
  /** Set when it is another case than the one being worked on. */
  readonly caseId: string | null;

  constructor(hidesRestricted: boolean, other?: { caseId: string; detail: CaseServiceError }) {
    super(other?.detail ?? { code: "not_found", message: "The requested case was not found." });
    this.restricted = hidesRestricted;
    this.caseId = other?.caseId ?? null;
    this.name = "HiddenCaseError";
  }
}

/** Throws unless the case exists and this person can see it. */
export function requireVisible<T extends { visible: boolean; restricted: boolean }>(found: T | null): T {
  if (found === null) throw new HiddenCaseError(false);
  if (!found.visible) throw new HiddenCaseError(found.restricted);
  return found;
}

/**
 * Restricted cases leave a record each time someone opens one or is refused.
 * Written before the answer is sent, so a failure to record is a failure to open.
 */
export async function recordRestrictedAccess(
  pool: Pool, principal: Principal, tenantId: string, caseId: string,
  outcome: "SUCCEEDED" | "DENIED", part: string, correlationId: string | null
): Promise<void> {
  await recordAuditEvent(pool, {
    scope: "TENANT",
    tenantId,
    eventType: "DATA_ACCESS",
    action: "case.restricted_access",
    outcome,
    actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
    resourceType: "CASE",
    resourceId: caseId.toLowerCase(),
    correlationId,
    sourceModule: "tovaryn-api",
    metadata: { part }
  });
}

/** For reads: null when hidden or missing, with the record a restricted case needs. */
export async function openForReading<T extends { visible: boolean; restricted: boolean }>(
  pool: Pool, principal: Principal, tenantId: string, caseId: string, found: T | null, part: string, correlationId: string | null
): Promise<T | null> {
  if (found === null) return null;
  if (found.restricted) {
    await recordRestrictedAccess(pool, principal, tenantId, caseId, found.visible ? "SUCCEEDED" : "DENIED", part, correlationId);
  }
  return found.visible ? found : null;
}
