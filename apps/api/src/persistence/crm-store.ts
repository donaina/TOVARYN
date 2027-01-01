// The customer record and notes (W5, CRM step 1).
// Rules: docs/11-Build-Packs/crm/r1/state-machine.md

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import { hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";
import { actorTypeForIdentityKind, type AuditEventInput } from "../domain/audit.js";
import type { CaseIdempotency } from "../domain/case.js";
import {
  CRM_LISTS,
  CRM_PAGE_LIMITS,
  CRM_REASON_MAX_LENGTH,
  NOTE_TEXT_MAX_LENGTH,
  type AddNoteRequest,
  type CrmCode,
  type CrmError,
  type CrmList,
  type CrmOutcome,
  type CrmService
} from "../domain/crm.js";
import { appendAuditEvent, recordAuditEvent } from "./audit-store.js";
import { pickBranch } from "./case-list-store.js";
import { CaseRuleError, claimFor, idempotencyFailure, staffIdFor } from "./case-support.js";
import { readCustomerRecord, readNoteAccess, readNotes, type NoteAccess } from "./crm-access.js";
import { withIdempotency } from "./idempotency-store.js";

/** A refusal, thrown so that the transaction is undone first. */
class CrmRuleError extends Error {
  /** For the audit trail only; the answer never says it. */
  readonly hidesRestricted: boolean;

  constructor(readonly detail: CrmError, restricted = false) {
    super(detail.message);
    this.hidesRestricted = restricted;
    this.name = "CrmRuleError";
  }
}

function refuse(code: CrmError["code"], message: string): never {
  throw new CrmRuleError({ code, message });
}

/** Checked again here, whatever the route checked. */
function requireAll(principal: Principal, tenantId: string, ...permissions: Permission[]): void {
  if (!tenantAllowed(principal, tenantId) || !permissions.every((permission) => hasPermission(principal, permission))) {
    refuse("crm_permission", "Not authorized for this customer's records.");
  }
}

const NOT_FOUND = "The note was not found.";

function requireVisible(found: NoteAccess | null): NoteAccess {
  if (found?.visible === true) return found;
  throw new CrmRuleError({ code: "crm_note_not_found", message: NOT_FOUND }, found?.restricted === true);
}

/** IDs only. What was written stays in the note. */
function event(
  principal: Principal, tenantId: string, kind: "BUSINESS_CONTROL" | "DATA_ACCESS", action: string, outcome: "SUCCEEDED" | "DENIED",
  about: { type: "CUSTOMER" | "CRM_NOTE"; id: string }, metadata: Record<string, unknown>, correlationId: string | null
): AuditEventInput {
  return {
    scope: "TENANT", tenantId, eventType: kind, action, outcome,
    actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
    resourceType: about.type, resourceId: about.id, sourceModule: "tovaryn-api", correlationId, metadata
  };
}

export interface CrmStoreOptions {
  pool: Pool;
  /** Names the system that customer numbers belong to. */
  sourceSystem: string;
  /** False when the core banking system says there is no such customer. Throws when it cannot say. */
  customerExists: (_tenantId: string, _customerNumber: string) => Promise<boolean>;
}

export function createCrmService({ pool, sourceSystem, customerExists }: CrmStoreOptions): CrmService {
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
    work: (_client: PoolClient) => Promise<{ id: string; value: T }>, reload: (_id: string) => Promise<T | null>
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
    return value === null ? { ok: false, error: { code: "crm_note_not_found", message: NOT_FOUND } } : { ok: true, value, replayed: true };
  }

  const restrictedOpened = (principal: Principal, tenantId: string, noteId: string, outcome: "SUCCEEDED" | "DENIED", correlationId: string | null) =>
    recordAuditEvent(pool, event(
      principal, tenantId, "DATA_ACCESS", "crm.restricted_note_opened", outcome, { type: "CRM_NOTE", id: noteId }, {}, correlationId
    ));

  /** Asked before the transaction, so that no lock waits for another system. */
  async function requireKnown(tenantId: string, customerNumber: string): Promise<void> {
    if ((await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber)) !== null) return;
    let exists: boolean;
    try {
      exists = await customerExists(tenantId, customerNumber);
    } catch {
      refuse("crm_customer_unchecked", "The core banking system did not answer, so nothing was saved. Try again later.");
    }
    if (!exists) refuse("crm_customer_unknown", "The core banking system has no such customer.");
  }

  async function customerRecord(client: PoolClient, tenantId: string, customerNumber: string, at: string): Promise<string> {
    // Two people can write the first note at the same moment; both use the one record.
    await client.query(
      `INSERT INTO crm_customer (id, tenant_id, source_system, customer_number, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, source_system, customer_number) DO NOTHING`,
      [randomUUID(), tenantId, sourceSystem, customerNumber, new Date(at)]
    );
    const found = await readCustomerRecord(client, tenantId, sourceSystem, customerNumber);
    if (found === null) throw new Error("the customer record was not created");
    return found.id;
  }

  async function requireCategory(client: PoolClient, tenantId: string, category: string | null): Promise<void> {
    const { rows } = await client.query<{ code: string }>(
      `SELECT code FROM crm_code WHERE tenant_id = $1 AND list = 'NOTE_CATEGORY' AND status = 'ACTIVE'`, [tenantId]
    );
    if (category === null && rows.length > 0) refuse("crm_category_required", "Choose a category from your institution's list.");
    if (category !== null && !rows.some((row) => row.code === category)) {
      refuse("crm_code_unknown", "Choose a category from your institution's list.");
    }
  }

  async function addNoteIn(
    client: PoolClient, principal: Principal, tenantId: string, customerNumber: string, request: AddNoteRequest, key: CaseIdempotency
  ): Promise<string> {
    const text = request.text.trim();
    if (text === "" || text.length > NOTE_TEXT_MAX_LENGTH) {
      refuse("crm_text_invalid", `Write the note in 1 to ${NOTE_TEXT_MAX_LENGTH} characters.`);
    }
    await requireCategory(client, tenantId, request.category);
    const picked = await pickBranch(client, principal, tenantId, hasPermission(principal, "crm.all_branches"), request.branchCode);
    if ("refused" in picked) {
      if (picked.refused === "required") refuse("crm_branch_required", "Say which of your branches this note is from.");
      refuse("crm_branch_not_allowed", request.branchCode === null
        ? "Your profile has no branch, so you cannot write a note."
        : "You cannot write a note for that branch.");
    }
    const authorId = await staffIdFor(client, tenantId, principal.subject);
    const customerId = await customerRecord(client, tenantId, customerNumber, key.at);
    const noteId = randomUUID();
    await client.query(
      `INSERT INTO crm_note (id, tenant_id, customer_id, level, category, body, branch_code, author_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [noteId, tenantId, customerId, request.level, request.category, text, picked.branch, authorId, new Date(key.at)]
    );
    await appendAuditEvent(client, event(
      principal, tenantId, "BUSINESS_CONTROL", "crm.note_added", "SUCCEEDED", { type: "CRM_NOTE", id: noteId },
      { customer_id: customerNumber, level: request.level }, key.correlationId ?? null
    ));
    return noteId;
  }

  async function withdrawIn(
    client: PoolClient, principal: Principal, tenantId: string, noteId: string, rawReason: string, key: CaseIdempotency
  ): Promise<void> {
    const note = requireVisible(await readNoteAccess(client, principal, tenantId, noteId, true));
    if (!hasPermission(principal, "crm.assign") && !(note.mine && hasPermission(principal, "crm.record"))) {
      refuse("crm_permission", "Only its author or a manager may withdraw a note.");
    }
    if (note.withdrawnAt !== null) refuse("crm_already_final", "This note is already withdrawn.");
    const reason = rawReason.trim();
    if (reason === "" || reason.length > CRM_REASON_MAX_LENGTH) {
      refuse("crm_reason_invalid", `Say why, in 1 to ${CRM_REASON_MAX_LENGTH} characters.`);
    }
    await client.query(
      `UPDATE crm_note SET withdrawn_by = $3, withdrawn_at = $4, withdraw_reason = $5 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, noteId, await staffIdFor(client, tenantId, principal.subject), new Date(key.at), reason]
    );
    await appendAuditEvent(client, event(
      principal, tenantId, "BUSINESS_CONTROL", "crm.note_withdrawn", "SUCCEEDED", { type: "CRM_NOTE", id: noteId }, {}, key.correlationId ?? null
    ));
  }

  return {
    async codes(tenantId) {
      const { rows } = await pool.query<CrmCode & { list: CrmList }>(
        `SELECT list, code, label FROM crm_code WHERE tenant_id = $1 AND status = 'ACTIVE' ORDER BY position, label, code`, [tenantId]
      );
      return Object.fromEntries(CRM_LISTS.map((list) => [
        list, rows.filter((row) => row.list === list).map(({ code, label }) => ({ code, label }))
      ])) as Record<CrmList, CrmCode[]>;
    },

    relationship: (principal, tenantId, customerNumber, correlationId) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      const found = await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber);
      await recordAuditEvent(pool, event(
        principal, tenantId, "DATA_ACCESS", "customer.relationship_opened", "SUCCEEDED", { type: "CUSTOMER", id: customerNumber }, {}, correlationId
      ));
      return { ok: true, value: { customerNumber, branch: found?.branch ?? null, version: found?.version ?? 0 } };
    }),

    listNotes: (principal, tenantId, customerNumber, { limit, cursor }) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      if (!Number.isInteger(limit) || limit < 1 || limit > CRM_PAGE_LIMITS.max) throw new RangeError("limit is out of range");
      const customer = await readCustomerRecord(pool, tenantId, sourceSystem, customerNumber);
      if (customer === null) return { ok: true, value: { notes: [], nextCursor: null } };
      const fetched = await readNotes(pool, principal, tenantId, false, (bind) => `AND n.customer_id = ${bind(customer.id)}
        ${cursor === null ? "" : `AND (n.created_at, n.id) < (${bind(new Date(cursor.at))}, ${bind(cursor.id)})`}
        ORDER BY n.created_at DESC, n.id DESC LIMIT ${bind(limit + 1)}`);
      const notes = fetched.slice(0, limit);
      const last = notes.at(-1);
      return { ok: true, value: { notes, nextCursor: fetched.length > limit && last !== undefined ? { at: last.createdAt, id: last.noteId } : null } };
    }),

    addNote: (principal, tenantId, customerNumber, request, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "crm.record", "customer.read");
      await requireKnown(tenantId, customerNumber);
      const load = async (db: Pool | PoolClient, id: string) => (await readNotes(db, principal, tenantId, false, (bind) => `AND n.id = ${bind(id)}`))[0] ?? null;
      return change(principal, tenantId, key, async (client) => {
        const id = await addNoteIn(client, principal, tenantId, customerNumber, request, key);
        const value = await load(client, id);
        if (value === null) throw new Error("the author cannot see the note they wrote");
        return { id, value };
      }, (id) => load(pool, id));
    }),

    openNote: (principal, tenantId, noteId, correlationId) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      const found = await readNoteAccess(pool, principal, tenantId, noteId);
      // On record before it is shown: if that fails, so does opening it.
      if (found?.restricted === true) {
        await restrictedOpened(principal, tenantId, noteId, found.visible ? "SUCCEEDED" : "DENIED", correlationId);
      }
      requireVisible(found);
      const [note] = await readNotes(pool, principal, tenantId, true, (bind) => `AND n.id = ${bind(noteId)}`);
      // Withdrawn between the two reads.
      if (note === undefined) refuse("crm_note_not_found", NOT_FOUND);
      return { ok: true, value: note };
    }),

    withdrawNote: (principal, tenantId, noteId, reason, key) => answer(async () => {
      requireAll(principal, tenantId, "crm.view", "customer.read");
      try {
        return await change(principal, tenantId, key, async (client) => {
          await withdrawIn(client, principal, tenantId, noteId, reason, key);
          return { id: noteId, value: { noteId, withdrawnAt: key.at } };
        }, async (id) => {
          const note = await readNoteAccess(pool, principal, tenantId, id);
          // The author of a restricted note no longer sees it, but may hear that their request worked.
          return note !== null && note.withdrawnAt !== null && (note.visible || note.mine) ? { noteId: id, withdrawnAt: note.withdrawnAt } : null;
        });
      } catch (error) {
        if (error instanceof CrmRuleError && error.hidesRestricted) await restrictedOpened(principal, tenantId, noteId, "DENIED", key.correlationId ?? null);
        throw error;
      }
    })
  };
}
