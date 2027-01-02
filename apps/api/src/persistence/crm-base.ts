// What every kind of customer record shares: refusals, one change per key, and the first
// record about a customer (W5, CRM). Rules: docs/11-Build-Packs/crm/r1/state-machine.md

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";
import { actorTypeForIdentityKind, type AuditEventInput } from "../domain/audit.js";
import type { CaseIdempotency } from "../domain/case.js";
import { CRM_PAGE_LIMITS, CRM_REASON_MAX_LENGTH, type CoreCustomer, type CrmError, type CrmList, type CrmOutcome } from "../domain/crm.js";
import { pickBranch } from "./case-list-store.js";
import { CaseRuleError, claimFor, idempotencyFailure } from "./case-support.js";
import { readCustomerRecord, type CustomerRecord } from "./crm-access.js";
import type { DocumentAccess } from "./document-access.js";
import { withIdempotency } from "./idempotency-store.js";

/** A refusal, thrown so that the transaction is undone first. */
export class CrmRuleError extends Error {
  /** For the audit trail only; the answer never says it. */
  readonly hidesRestricted: boolean;

  constructor(readonly detail: CrmError, restricted = false) {
    super(detail.message);
    this.hidesRestricted = restricted;
    this.name = "CrmRuleError";
  }
}

export function refuse(code: CrmError["code"], message: string, field?: string): never {
  throw new CrmRuleError({ code, message, ...(field === undefined ? {} : { field }) });
}

/** Checked again here, whatever the route checked. */
export function requireAll(principal: Principal, tenantId: string, ...permissions: Permission[]): void {
  if (!tenantAllowed(principal, tenantId) || !permissions.every((permission) => hasPermission(principal, permission))) {
    refuse("crm_permission", "Not authorized for this customer's records.");
  }
}

/** The copy as the table takes it. A name it cannot hold is left out, never cut short. */
export function nameCopy(seen: CoreCustomer | null): [string | null, Date | null] {
  const name = seen?.name.trim() ?? "";
  return seen === null || name === "" || name.length > 500 ? [null, null] : [name, new Date(seen.asOf)];
}

/** IDs only. What was written stays in the note. */
export function event(
  principal: Principal, tenantId: string, kind: "BUSINESS_CONTROL" | "DATA_ACCESS", action: string, outcome: "SUCCEEDED" | "DENIED",
  about: { type: "CUSTOMER" | "CRM_NOTE" | "CRM_CONTACT" | "CRM_PLANNED_CONTACT"; id: string }, metadata: Record<string, unknown>, correlationId: string | null
): AuditEventInput {
  return {
    scope: "TENANT", tenantId, eventType: kind, action, outcome,
    actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
    resourceType: about.type, resourceId: about.id, sourceModule: "tovaryn-api", correlationId, metadata
  };
}

export function reasonOf(raw: string): string {
  const reason = raw.trim();
  if (reason === "" || reason.length > CRM_REASON_MAX_LENGTH) {
    refuse("crm_reason_invalid", `Say why, in 1 to ${CRM_REASON_MAX_LENGTH} characters.`);
  }
  return reason;
}

export function requireLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > CRM_PAGE_LIMITS.max) throw new RangeError("limit is out of range");
}

export async function activeCodes(client: PoolClient, tenantId: string, list: CrmList): Promise<string[]> {
  const { rows } = await client.query<{ code: string }>(`SELECT code FROM crm_code WHERE tenant_id = $1 AND list = $2 AND status = 'ACTIVE'`, [tenantId, list]);
  return rows.map((row) => row.code);
}

/** The branch a new record is written for. `what` names it, as in "a note". */
export async function branchFor(
  client: PoolClient, principal: Principal, tenantId: string, asked: string | null, what: string
): Promise<string | null> {
  const picked = await pickBranch(client, principal, tenantId, hasPermission(principal, "crm.all_branches"), asked);
  if ("branch" in picked) return picked.branch;
  if (picked.refused === "required") refuse("crm_branch_required", `Say which of your branches ${what} is for.`);
  return refuse("crm_branch_not_allowed", asked === null
    ? `Your profile has no branch, so you cannot record ${what}.`
    : `You cannot record ${what} for that branch.`);
}

export interface CrmStoreOptions {
  pool: Pool;
  /** Names the system that customer numbers belong to. */
  sourceSystem: string;
  /** Null when the core banking system says there is no such customer. Throws when it cannot say. */
  customerInCore: (_tenantId: string, _customerNumber: string) => Promise<CoreCustomer | null>;
  /** Left out while documents are switched off. */
  documents?: DocumentAccess;
}

export type CrmBase = ReturnType<typeof createCrmBase>;

export function createCrmBase({ pool, sourceSystem, customerInCore }: Pick<CrmStoreOptions, "pool" | "sourceSystem" | "customerInCore">) {
  async function answer<T>(work: () => Promise<CrmOutcome<T>>): Promise<CrmOutcome<T>> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CrmRuleError || error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  /** Runs a change once per key. `reload` answers a repeat, and gives null to someone who may not see it. */
  async function change<T>(
    principal: Principal, tenantId: string, key: CaseIdempotency,
    work: (_client: PoolClient) => Promise<{ id: string; value: T }>, reload: (_id: string) => Promise<T | null>,
    missing: CrmError = { code: "crm_note_not_found", message: "The note was not found." }
  ): Promise<CrmOutcome<T>> {
    let made: { value: T } | undefined;
    const outcome = await withIdempotency(pool, claimFor(principal, tenantId, key), async (client) => {
      const done = await work(client);
      made = done;
      return { requestId: null, responseReference: done.id };
    });
    if (outcome.outcome === "created") return { ok: true, value: (made as unknown as { value: T }).value };
    if (outcome.outcome !== "replayed") return { ok: false, error: idempotencyFailure(outcome.outcome) };
    const value = outcome.responseReference === null ? null : await reload(outcome.responseReference);
    return value === null ? { ok: false, error: missing } : { ok: true, value, replayed: true };
  }

  /**
   * Asked before the transaction, so that no lock waits for another system. Null for a
   * customer already on record.
   */
  async function requireKnown(tenantId: string, customerNumber: string): Promise<CoreCustomer | null> {
    if ((await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber)) !== null) return null;
    let seen: CoreCustomer | null;
    try {
      seen = await customerInCore(tenantId, customerNumber);
    } catch {
      refuse("crm_customer_unchecked", "The core banking system did not answer, so nothing was saved. Try again later.");
    }
    if (seen === null) refuse("crm_customer_unknown", "The core banking system has no such customer.");
    return seen;
  }

  async function customerRecord(
    client: PoolClient, tenantId: string, customerNumber: string, seen: CoreCustomer | null, at: string, lock = false
  ): Promise<CustomerRecord> {
    // Two people can record the first thing at the same moment; both use the one record.
    await client.query(
      `INSERT INTO crm_customer (id, tenant_id, source_system, customer_number, created_at, name, name_read_at) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (tenant_id, source_system, customer_number) DO NOTHING`,
      [randomUUID(), tenantId, sourceSystem, customerNumber, new Date(at), ...nameCopy(seen)]
    );
    const found = await readCustomerRecord(client, tenantId, sourceSystem, customerNumber, lock);
    if (found === null) throw new Error("the customer record was not created");
    return found;
  }

  return { answer, change, requireKnown, customerRecord };
}
