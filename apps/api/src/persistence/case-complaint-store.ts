// Complaint facts, contact with the customer, and what stops a case closing (W5.4).
// Rules: docs/11-Build-Packs/case-management/r1/state-machine.md
//
// Callers check that the person can see the case before using anything here.

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

import {
  closingBlockers,
  complaintError,
  contactError,
  type CaseContact,
  type ClosingBlocker,
  type CodeList,
  type Complaint,
  type NewComplaint,
  type RecordContactRequest
} from "../domain/case-closing.js";
import type { CaseState } from "../domain/case.js";
import { CaseRuleError, staffIdFor, type CaseQueryable } from "./case-support.js";

/** The code must be on the institution's list now. Locked, so it cannot be retired at the same moment. */
export async function requireCode(client: PoolClient, tenantId: string, list: CodeList, code: string, field: string): Promise<void> {
  const { rows } = await client.query(
    `SELECT 1 FROM case_code WHERE tenant_id = $1 AND list = $2 AND code = $3 AND status = 'ACTIVE' FOR SHARE`,
    [tenantId, list, code]
  );
  if (rows.length === 0) throw new CaseRuleError({ code: "field_invalid", field, message: "Choose one from your institution's list." });
}

// ── The complaint ────────────────────────────────────────────────────────────

/** Refuses anything wrong with a new complaint, before the case is written. */
export async function checkComplaint(client: PoolClient, tenantId: string, complaint: NewComplaint, at: string): Promise<void> {
  const wrong = complaintError(complaint, at);
  if (wrong !== null) throw new CaseRuleError(wrong);
  await requireCode(client, tenantId, "COMPLAINT_CATEGORY", complaint.category, "complaint.category");
  await requireCode(client, tenantId, "CHANNEL", complaint.channel, "complaint.channel");
}

export async function addComplaint(
  client: PoolClient, tenantId: string, caseId: string, complaint: NewComplaint, acknowledgeDueAt: string | null
): Promise<void> {
  await client.query(
    `INSERT INTO case_complaint (tenant_id, case_id, category, channel, received_at, statement, acknowledge_due_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      tenantId, caseId, complaint.category, complaint.channel, new Date(complaint.receivedAt), complaint.statement,
      acknowledgeDueAt === null ? null : new Date(acknowledgeDueAt)
    ]
  );
}

/** Follows the case: both belong to its present resolution. */
export async function setComplaintOutcome(
  client: PoolClient, tenantId: string, caseId: string,
  outcome: { resolutionCategory: string | null; noAnswerReason: string | null }
): Promise<void> {
  await client.query(
    `UPDATE case_complaint SET resolution_category = $3, no_answer_reason = $4 WHERE tenant_id = $1 AND case_id = $2`,
    [tenantId, caseId, outcome.resolutionCategory, outcome.noAnswerReason]
  );
}

export async function readComplaint(db: CaseQueryable, tenantId: string, caseId: string): Promise<Complaint | null> {
  const { rows } = await db.query(
    `SELECT category, channel, received_at, statement, acknowledge_due_at, resolution_category, no_answer_reason
       FROM case_complaint WHERE tenant_id = $1 AND case_id = $2`,
    [tenantId, caseId]
  );
  const row = rows[0] as {
    category: string; channel: string; received_at: Date; statement: string; acknowledge_due_at: Date | null;
    resolution_category: string | null; no_answer_reason: string | null;
  } | undefined;
  return row === undefined ? null : {
    category: row.category,
    channel: row.channel,
    receivedAt: row.received_at.toISOString(),
    statement: row.statement,
    acknowledgeDueAt: row.acknowledge_due_at?.toISOString() ?? null,
    resolutionCategory: row.resolution_category,
    noAnswerReason: row.no_answer_reason
  };
}

// ── Closing ──────────────────────────────────────────────────────────────────

/** To decide a closing, the case must be locked first: then nothing it counts can change. */
export async function readClosingBlockers(
  db: CaseQueryable, state: CaseState, closer: string, noAnswerReason?: string
): Promise<{ blockers: ClosingBlocker[]; answered: boolean }> {
  const { rows } = await db.query(
    `SELECT (SELECT count(*)::int FROM case_task WHERE tenant_id = $1 AND case_id = $2 AND required AND status = 'OPEN') AS tasks,
            (SELECT count(*)::int FROM case_evidence WHERE tenant_id = $1 AND case_id = $2) AS evidence,
            coalesce(bool_or(kind = 'ACKNOWLEDGEMENT'), false) AS acknowledged,
            coalesce(bool_or(kind = 'FINAL_ANSWER' AND reopen_count = $3), false) AS answered
       FROM case_contact WHERE tenant_id = $1 AND case_id = $2`,
    [state.tenantId, state.caseId, state.reopenCount]
  );
  const facts = rows[0] as { tasks: number; evidence: number; acknowledged: boolean; answered: boolean };
  return {
    blockers: closingBlockers(state, {
      openRequiredTasks: facts.tasks, evidence: facts.evidence, acknowledged: facts.acknowledged, answered: facts.answered
    }, closer, noAnswerReason),
    answered: facts.answered
  };
}

// ── Contact with the customer ────────────────────────────────────────────────

interface ContactRow {
  id: string;
  case_id: string;
  kind: CaseContact["kind"];
  method: string;
  contacted_at: Date;
  note: string;
  recorder: string;
  created_at: Date;
}

/** `more` comes after the conditions for the institution ($1) and the case ($2). */
export async function readContacts(db: CaseQueryable, tenantId: string, caseId: string, more: string, values: unknown[]): Promise<CaseContact[]> {
  const { rows } = await db.query(
    `SELECT k.id, k.case_id, k.kind, k.method, k.contacted_at, k.note, s.external_subject AS recorder, k.created_at
       FROM case_contact k JOIN staff_user s ON s.id = k.recorded_by
      WHERE k.tenant_id = $1 AND k.case_id = $2 ${more}`,
    [tenantId, caseId, ...values]
  );
  return (rows as ContactRow[]).map((row) => ({
    contactId: row.id,
    caseId: row.case_id,
    kind: row.kind,
    method: row.method,
    contactedAt: row.contacted_at.toISOString(),
    note: row.note,
    recordedBySubject: row.recorder,
    recordedAt: row.created_at.toISOString()
  }));
}

/** The case is locked, open and visible, and the caller may change it. */
export async function addContact(
  client: PoolClient, tenantId: string, caseId: string, reopenCount: number, request: RecordContactRequest, subject: string, at: string
): Promise<CaseContact> {
  const complaint = await readComplaint(client, tenantId, caseId);
  if (complaint === null) {
    throw new CaseRuleError({ code: "not_a_complaint", message: "Contact with the customer is recorded only on complaints. Add a comment instead." });
  }
  const wrong = contactError(request, complaint.receivedAt, at);
  if (wrong !== null) throw new CaseRuleError(wrong);
  await requireCode(client, tenantId, "CONTACT_METHOD", request.method, "method");

  const contactId = randomUUID();
  await client.query(
    `INSERT INTO case_contact (id, tenant_id, case_id, kind, method, contacted_at, note, reopen_count, recorded_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      contactId, tenantId, caseId, request.kind, request.method, new Date(request.contactedAt), request.note.trim(),
      reopenCount, await staffIdFor(client, tenantId, subject), new Date(at)
    ]
  );
  return (await readContacts(client, tenantId, caseId, "AND k.id = $3", [contactId]))[0] as CaseContact;
}
