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

import { authorize } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind, type AuditEventInput } from "../domain/audit.js";
import {
  alreadyTaken,
  authorizeCaseCreate,
  createCase as buildCase,
  cursorOrder,
  handleCaseCommand,
  type CaseCommand,
  type CaseCursor,
  type CaseIdempotency,
  type CaseOrder,
  type CaseQuery,
  type CaseReceipt,
  type CaseService,
  type CaseState,
  type CaseStatus,
  type CaseView,
  type CaseViewOutcome,
  type CaseViewPage,
  type CreateCaseRequest
} from "../domain/case.js";
import { appendAuditEvent } from "./audit-store.js";
import { binder, casesFor, HiddenCaseError, openForReading, ownTeams, readCaseAccess, recordRestrictedAccess, requireVisible } from "./case-access.js";
import { createCaseAnnotationMethods } from "./case-annotation-store.js";
import { addComplaint, checkComplaint, readClosingBlockers, readComplaint, requireCode, setComplaintOutcome } from "./case-complaint-store.js";
import { createCaseHistoryMethods } from "./case-history-store.js";
import { createCaseSummaryMethods } from "./case-summary-store.js";
import { createCaseWorkMethods } from "./case-work-store.js";
import type { CommentPurpose } from "../domain/case-annotations.js";
import { branchForNewCase, escalationTeamFor, isActiveBranch, isActiveTeam, isTeamMember, settingsForType } from "./case-list-store.js";
import type { DocumentAccess } from "./document-access.js";
import {
  CaseRuleError,
  claimFor,
  idempotencyFailure,
  runInTransaction,
  staffIdFor,
  type CaseQueryable
} from "./case-support.js";
import { withIdempotency } from "./idempotency-store.js";
import { enqueueEvent } from "./outbox-store.js";
import { UNKNOWN_ASSIGNEE_MESSAGE } from "../domain/staff.js";
import { findActiveStaff } from "./staff-store.js";

const CASE_COLUMNS = `
  c.id, c.tenant_id, c.case_type, c.status, c.priority, c.summary,
  c.assignee_subject, c.customer_reference, c.resolution_note,
  c.opened_at, c.updated_at, c.sla_due_at, c.resolved_at, c.closed_at, c.version,
  c.first_due_at, c.warning_hours, c.pause_allowed, c.paused_at,
  c.kind, c.restricted, c.branch_code, c.team_id, c.escalated_at, c.visible,
  c.second_person_closes, c.evidence_required, c.acknowledgement_required,
  c.first_resolved_at, c.first_closed_at, c.reopen_count,
  opener.external_subject AS opened_by_subject, resolver.external_subject AS resolved_by_subject`;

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
  first_due_at: Date | null;
  warning_hours: number | null;
  pause_allowed: boolean;
  paused_at: Date | null;
  resolved_at: Date | null;
  closed_at: Date | null;
  version: number;
  kind: string;
  restricted: boolean;
  branch_code: string | null;
  team_id: string | null;
  escalated_at: Date | null;
  visible: boolean;
  second_person_closes: boolean;
  evidence_required: boolean;
  acknowledgement_required: boolean;
  first_resolved_at: Date | null;
  first_closed_at: Date | null;
  reopen_count: number;
  opened_by_subject: string;
  resolved_by_subject: string | null;
}

/** Columns and source for reading cases as this person sees them. */
const selectCases = (principal: Principal, tenantId: string, bind: (_value: unknown) => string): string => `
SELECT ${CASE_COLUMNS}
  FROM ${casesFor(principal, tenantId, bind)} c
  JOIN staff_user opener ON opener.id = c.opened_by
  LEFT JOIN staff_user resolver ON resolver.id = c.resolved_by`;

const INSERT_SQL = `
INSERT INTO case_record
       (id, tenant_id, case_type, status, priority, summary, assignee_subject,
        customer_reference, opened_by, opened_at, updated_at, sla_due_at, version,
        kind, restricted, branch_code, first_due_at, warning_hours, pause_allowed,
        second_person_closes, evidence_required, acknowledgement_required)
VALUES ($1, $2, $3, 'NEW', $4, $5, NULL, $6,
        (SELECT id FROM staff_user WHERE tenant_id = $2 AND external_subject = $7),
        $8, $8, $9, 0, $10, $11, $12, $9, $13, $14, $15, $16, $17)`;

// The compare-and-swap. `version = $3` is the guard; `version + 1` is the new
// lock value.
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
       branch_code      = $12,
       team_id          = $13,
       escalated_at     = $14,
       first_due_at     = $15,
       paused_at        = $16,
       resolved_by      = (SELECT id FROM staff_user WHERE tenant_id = $2 AND external_subject = $17),
       first_resolved_at = $18,
       first_closed_at  = $19,
       reopen_count     = $20,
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
    firstDueAt: iso(row.first_due_at),
    warningHours: row.warning_hours,
    pauseAllowed: row.pause_allowed,
    pausedAt: iso(row.paused_at),
    resolvedAt: iso(row.resolved_at),
    closedAt: iso(row.closed_at),
    version: row.version,
    kind: row.kind as CaseState["kind"],
    restricted: row.restricted,
    branchCode: row.branch_code,
    teamId: row.team_id,
    escalatedAt: iso(row.escalated_at),
    secondPersonCloses: row.second_person_closes,
    evidenceRequired: row.evidence_required,
    acknowledgementRequired: row.acknowledgement_required,
    resolvedBySubject: row.resolved_by_subject,
    firstResolvedAt: iso(row.first_resolved_at),
    firstClosedAt: iso(row.first_closed_at),
    reopenCount: row.reopen_count
  };
}

/** Written exactly as in the index case_record_deadline_idx, or PostgreSQL cannot use it. */
const DUE = "coalesce(c.sla_due_at, 'infinity'::timestamptz)";
const STILL_OPEN = "c.status NOT IN ('RESOLVED', 'CLOSED')";

function cursorAfter(last: CaseState, order: CaseOrder): CaseCursor {
  return order === "deadline" ? { dueAt: last.slaDueAt, id: last.caseId } : { openedAt: last.openedAt, id: last.caseId };
}

interface FoundCase {
  state: CaseState;
  restricted: boolean;
  visible: boolean;
}

/** A case this person may not see comes back with `visible: false`. Callers must check. */
async function findCase(db: CaseQueryable, principal: Principal, tenantId: string, caseId: string): Promise<FoundCase | null> {
  const values: unknown[] = [];
  const bind = binder(values);
  const { rows } = await db.query(`${selectCases(principal, tenantId, bind)} WHERE c.id = ${bind(caseId)}`, values);
  const row = rows[0] as CaseRow | undefined;
  return row === undefined ? null : { state: toState(row), restricted: row.restricted, visible: row.visible };
}

async function linkedRequestIds(db: CaseQueryable, tenantId: string, caseId: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT id FROM operational_request WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at, id`,
    [tenantId, caseId]
  );
  return (rows as { id: string }[]).map((row) => row.id);
}

/** One case with everything its page needs. Only for someone who can see it. */
async function wholeView(db: CaseQueryable, principal: Principal, state: CaseState): Promise<CaseView> {
  return {
    state,
    linkedRequestIds: await linkedRequestIds(db, state.tenantId, state.caseId),
    complaint: state.kind === "COMPLAINT" ? await readComplaint(db, state.tenantId, state.caseId) : null,
    closingBlockers: (await readClosingBlockers(db, state, principal.subject)).blockers
  };
}

type Settled = { view: CaseView } | { view: null; receipt: CaseReceipt };

/**
 * What the caller gets after their own change: the case, or only enough to refer
 * to it when they cannot see it, or can no longer (W5.1).
 */
async function settle(
  db: CaseQueryable, principal: Principal, tenantId: string, caseId: string, receipt: (_state: CaseState) => CaseReceipt
): Promise<Settled | null> {
  const found = await findCase(db, principal, tenantId, caseId);
  if (found === null) return null;
  return found.visible ? { view: await wholeView(db, principal, found.state) } : { view: null, receipt: receipt(found.state) };
}

const openedReceipt = (state: CaseState): CaseReceipt => ({ caseId: state.caseId, caseType: state.caseType, openedAt: state.openedAt });
const changedReceipt = (state: CaseState): CaseReceipt => ({ caseId: state.caseId });

/** Never for a restricted case: the event alone would tell every consumer that it exists. */
async function announceStatus(
  client: PoolClient, state: CaseState, from: CaseStatus | null, correlationId: string | null
): Promise<void> {
  if (state.restricted || state.status === from) return;
  await enqueueEvent(client, {
    tenantId: state.tenantId,
    aggregateType: "CASE",
    aggregateId: state.caseId,
    eventType: "case.status.changed",
    eventVersion: "0.1",
    producer: "tovaryn-api",
    occurredAt: state.updatedAt,
    correlationId: correlationId ?? "none",
    payload: { case_id: state.caseId, kind: state.kind, from_status: from, to_status: state.status }
  });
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

/** A request belongs to one case, and only someone who can see it may link it. */
async function linkRequest(client: PoolClient, principal: Principal, tenantId: string, caseId: string, requestId: string): Promise<void> {
  const { rows } = await client.query<{ branch_reference: string | null; case_id: string | null }>(
    `SELECT branch_reference, case_id FROM operational_request WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
    [requestId, tenantId]
  );
  const found = rows[0];
  if (found === undefined || !authorize(principal, { permission: "request.view", tenantId, branchId: found.branch_reference }).allowed) {
    throw new CaseRuleError({ code: "link_target_not_found", message: "The request to link was not found." });
  }
  if (found.case_id !== null) {
    throw new CaseRuleError({ code: "request_already_linked", message: "That request is already linked to another case." });
  }
  await client.query(`UPDATE operational_request SET case_id = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`, [caseId, requestId, tenantId]);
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
  at: string,
  correlationId: string | null
): Promise<{ caseId: string; result: Settled }> {
  // Defense in depth: the boundary's `protect` already required case.create, but
  // the service may also be called by a worker, so the rule is applied here too
  // from the same pure function.
  const decision = authorizeCaseCreate(principal, tenantId);
  if (!decision.allowed) {
    throw new CaseRuleError({ code: decision.reason, message: "Not authorized to create a case." });
  }

  // The opener must have a staff row: `case_record.opened_by` references one.
  await staffIdFor(client, tenantId, principal.subject);

  const type = await settingsForType(client, tenantId, request.caseType);
  if (type.dueHours !== null && request.slaDueAt != null) {
    throw new CaseRuleError({ code: "deadline_set_by_policy", message: "This type has its own deadline, so leave the deadline empty." });
  }
  const { complaint } = request;
  if ((complaint !== undefined) !== (type.kind === "COMPLAINT")) {
    throw new CaseRuleError({
      code: "field_invalid",
      field: "complaint",
      message: complaint === undefined ? "Say what the customer complained about, how and when." : "This type of case is not a complaint."
    });
  }
  if (complaint !== undefined) await checkComplaint(client, tenantId, complaint, at);
  // For a complaint, every clock starts when it arrived.
  const after = (hours: number): string => new Date(Date.parse(complaint?.receivedAt ?? at) + hours * 3_600_000).toISOString();
  const slaDueAt = type.dueHours === null ? request.slaDueAt ?? null : after(type.dueHours);
  const branchCode = await branchForNewCase(client, principal, tenantId, request.branchCode ?? null);

  const state = buildCase({
    caseId: randomUUID(),
    tenantId,
    caseType: request.caseType,
    summary: request.summary,
    ...(request.priority === undefined ? {} : { priority: request.priority }),
    customerReference: request.customerReference ?? null,
    slaDueAt,
    warningHours: type.warningHours,
    pauseAllowed: type.pauseAllowed,
    openedBySubject: principal.subject,
    kind: type.kind,
    restricted: type.restricted,
    branchCode,
    secondPersonCloses: type.secondPersonCloses,
    evidenceRequired: type.evidenceRequired,
    acknowledgementRequired: type.acknowledgementRequired,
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
    toDate(state.slaDueAt),
    state.kind,
    state.restricted,
    state.branchCode,
    state.warningHours,
    state.pauseAllowed,
    state.secondPersonCloses,
    state.evidenceRequired,
    state.acknowledgementRequired
  ]);

  if (complaint !== undefined) {
    await addComplaint(client, tenantId, state.caseId, complaint, type.acknowledgeHours === null ? null : after(type.acknowledgeHours));
  }

  if (request.requestId != null) {
    await linkRequest(client, principal, tenantId, state.caseId, request.requestId);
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
    correlationId,
    afterState: {
      status: state.status,
      case_type: state.caseType,
      priority: state.priority,
      ...(state.branchCode === null ? {} : { branch_code: state.branchCode })
    },
    metadata: request.requestId == null ? {} : { linked_request_id: request.requestId }
  });

  await announceStatus(client, state, null, correlationId);

  const result = await settle(client, principal, tenantId, state.caseId, openedReceipt);
  if (result === null) throw new Error("the case could not be read back");
  return { caseId: state.caseId, result };
}

/** What each command is called in the audit trail, and what it records besides status and person. */
const EVIDENCE: Record<Exclude<CaseCommand["type"], "transition">, { action: string; also: readonly ("team" | "priority" | "branch" | "deadline")[] }> = {
  assign: { action: "case.assigned", also: [] },
  assign_team: { action: "case.assigned", also: ["team"] },
  take: { action: "case.taken", also: ["team"] },
  priority: { action: "case.priority_changed", also: ["priority"] },
  deadline: { action: "case.deadline_moved", also: ["deadline"] },
  escalate: { action: "case.escalated", also: ["priority", "team"] },
  move_branch: { action: "case.branch_moved", also: ["branch", "team"] }
};

/** Text that comes with a command is kept as an internal comment that says why it was written. */
function wordsKept(cmd: CaseCommand, from: CaseStatus): { purpose: CommentPurpose; body: string } | null {
  switch (cmd.type) {
    case "move_branch":
      return { purpose: "BRANCH_MOVED", body: cmd.reason };
    case "escalate":
      return { purpose: "ESCALATED", body: cmd.reason };
    case "deadline":
      return { purpose: "DEADLINE_MOVED", body: cmd.reason };
    case "transition":
      if (cmd.reason !== undefined) return { purpose: from === "CLOSED" ? "REOPENED" : "SENT_BACK", body: cmd.reason };
      // Reopening clears the case's own copy of these two.
      if (cmd.noAnswerReason !== undefined) return { purpose: "NO_ANSWER", body: cmd.noAnswerReason };
      return cmd.targetStatus === "RESOLVED" && cmd.note !== undefined ? { purpose: "RESOLVED", body: cmd.note } : null;
    default:
      return null;
  }
}

function evidenceFor(cmd: CaseCommand, before: CaseState, after: CaseState, commentId: string | null): Pick<AuditEventInput, "action" | "beforeState" | "afterState" | "metadata"> {
  const { action, also } = cmd.type === "transition"
    ? {
        action: actionForTransition(before.status, after.status),
        // The end of a pause moves the deadline.
        also: before.slaDueAt === after.slaDueAt ? [] : ["deadline"] as const
      }
    : EVIDENCE[cmd.type];
  const has = (what: (typeof also)[number]) => (also as readonly string[]).includes(what);
  const recorded = (s: CaseState) => ({
    status: s.status,
    assignee_subject: s.assigneeSubject,
    ...(has("team") ? { team_id: s.teamId } : {}),
    ...(has("priority") ? { priority: s.priority } : {}),
    ...(has("branch") ? { branch_code: s.branchCode } : {}),
    ...(has("deadline") ? { sla_due_at: s.slaDueAt } : {})
  });
  return {
    action,
    beforeState: recorded(before),
    afterState: {
      ...recorded(after),
      ...(cmd.type === "transition" && cmd.resolutionCategory !== undefined ? { resolution_category: cmd.resolutionCategory } : {})
    },
    // The reason itself stays in the case: the audit trail never holds free text.
    metadata: {
      ...("reason" in cmd && cmd.reason !== undefined ? { reason_given: true } : {}),
      ...(cmd.type === "assign" || cmd.type === "assign_team" ? { reassignment: before.assigneeSubject !== null } : {}),
      ...(commentId === null ? {} : { comment_id: commentId })
    }
  };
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
  cmd: CaseCommand,
  correlationId: string | null
): Promise<Settled> {
  const closing = cmd.type === "transition" && cmd.targetStatus === "CLOSED";
  // Locked first, so that no task or contact can slip in between the check and the closing.
  if (closing) requireVisible(await readCaseAccess(client, principal, tenantId, caseId, "alone"));
  // A hidden case is a missing one, before any rule can say more about it.
  const { state } = requireVisible(await findCase(client, principal, tenantId, caseId));

  // Authorization is re-checked against the stored state, so the rule sees what
  // is actually there rather than what a caller claimed, and so the worker
  // applies exactly the same checks as the boundary (AGENTS.md).
  const decided = handleCaseCommand(
    principal,
    state,
    cmd.type === "escalate" ? { ...cmd, escalationTeamId: await escalationTeamFor(client, tenantId, state.caseType) } : cmd
  );
  if (!decided.ok) {
    throw new CaseRuleError(decided.error);
  }
  const next = decided.state;

  // After the rules, so a refused caller learns nothing about staff.
  if (cmd.type === "assign" && (await findActiveStaff(client, tenantId, cmd.assigneeSubject)) === null) {
    throw new CaseRuleError({ code: "unknown_assignee", message: UNKNOWN_ASSIGNEE_MESSAGE });
  }

  if (closing) {
    const { blockers, answered } = await readClosingBlockers(client, state, principal.subject, cmd.noAnswerReason);
    if (blockers.length > 0) {
      throw new CaseRuleError({ code: "close_blocked", message: `This case cannot close yet. ${blockers.map((b) => b.message).join(" ")}`, blockers });
    }
    if (answered && cmd.noAnswerReason !== undefined) {
      throw new CaseRuleError({ code: "field_invalid", field: "no_answer_reason", message: "A final answer is recorded, so leave this out." });
    }
  }
  if (cmd.type === "transition" && cmd.resolutionCategory !== undefined) {
    await requireCode(client, tenantId, "RESOLUTION_CATEGORY", cmd.resolutionCategory, "resolution_category");
  }

  if (cmd.type === "assign_team" && !(await isActiveTeam(client, tenantId, cmd.teamId))) {
    throw new CaseRuleError({ code: "team_unknown", message: "Choose a team from your institution's list." });
  }

  if (cmd.type === "take") {
    // Whoever takes a case must be someone it could be assigned to.
    if ((await findActiveStaff(client, tenantId, principal.subject)) === null) {
      throw new CaseRuleError({ code: "unknown_actor", message: "The authenticated subject has no active staff record in this tenant." });
    }
    if (state.teamId !== null && !(await isTeamMember(client, tenantId, state.teamId, principal.subject))) {
      throw new CaseRuleError({ code: "not_your_team", message: "This case is waiting for a team you are not in." });
    }
  }

  if (cmd.type === "move_branch" && !(await isActiveBranch(client, tenantId, cmd.branchCode))) {
    throw new CaseRuleError({ code: "branch_unknown", message: "Choose a branch from your institution's list." });
  }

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
    new Date(next.updatedAt).toISOString(),
    next.branchCode,
    next.teamId,
    toDate(next.escalatedAt),
    toDate(next.firstDueAt),
    toDate(next.pausedAt),
    next.resolvedBySubject,
    toDate(next.firstResolvedAt),
    toDate(next.firstClosedAt),
    next.reopenCount
  ]);

  if (rowCount === 0) {
    if (cmd.type === "take") {
      // Someone was first by a moment. Say so, if that is what they did.
      const now = requireVisible(await findCase(client, principal, tenantId, caseId)).state;
      if (now.assigneeSubject !== null) throw new CaseRuleError(alreadyTaken(now, principal.subject));
    }
    throw new CaseRuleError({
      code: "version_conflict",
      message: `Case ${caseId} was changed by someone else; reload and retry.`
    });
  }

  // Closing keeps the category; leaving RESOLVED or CLOSED clears both.
  if (state.kind === "COMPLAINT" && cmd.type === "transition") {
    const category = closing ? (await readComplaint(client, tenantId, caseId))?.resolutionCategory : cmd.resolutionCategory;
    await setComplaintOutcome(client, tenantId, caseId, { resolutionCategory: category ?? null, noAnswerReason: cmd.noAnswerReason ?? null });
  }

  const words = wordsKept(cmd, state.status);
  const commentId = words === null ? null : randomUUID();
  if (words !== null) {
    await client.query(
      `INSERT INTO case_comment (id, tenant_id, case_id, author_id, visibility, purpose, body, created_at)
       VALUES ($1, $2, $3, $4, 'INTERNAL', $5, $6, $7)`,
      [
        commentId, tenantId, caseId, await staffIdFor(client, tenantId, principal.subject),
        words.purpose, words.body, new Date(cmd.at)
      ]
    );
  }

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    outcome: "SUCCEEDED",
    actor: auditActor(principal),
    resourceType: "CASE",
    resourceId: caseId,
    sourceModule: "tovaryn-api",
    correlationId,
    ...evidenceFor(cmd, state, next, commentId)
  });
  await announceStatus(client, next, state.status, correlationId);

  const result = await settle(client, principal, tenantId, caseId, changedReceipt);
  if (result === null) throw new Error("the case could not be read back");
  return result;
}

/** `documents` is present only when documents are switched on (W4.3). */
export function createCaseService(pool: Pool, documents?: DocumentAccess): CaseService {
  async function create(
    principal: Principal,
    tenantId: string,
    request: CreateCaseRequest,
    idempotency?: CaseIdempotency
  ): Promise<CaseViewOutcome> {
    try {
      if (idempotency === undefined) {
        const { result } = await runInTransaction(pool, (client) =>
          createInClient(client, principal, tenantId, request, new Date().toISOString(), null)
        );
        return { ok: true, ...result };
      }

      let created: Settled | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          const { caseId, result } = await createInClient(
            client, principal, tenantId, request, idempotency.at, idempotency.correlationId ?? null
          );
          created = result;
          // The produced record is a case, not an operational request.
          return { requestId: null, responseReference: caseId };
        }
      );

      if (outcome.outcome === "created") {
        if (created !== undefined) return { ok: true, ...created };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        if (outcome.responseReference === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        // Keys belong to a client, not a person, so only the opener gets the
        // receipt for a case they cannot see. It never shows the case as it is now.
        const found = await findCase(pool, principal, tenantId, outcome.responseReference);
        if (found === null || (!found.visible && found.state.openedBySubject !== principal.subject)) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        return found.visible
          ? { ok: true, view: await wholeView(pool, principal, found.state), replayed: true }
          : { ok: true, view: null, receipt: openedReceipt(found.state), replayed: true };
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
        const result = await runInTransaction(pool, (client) =>
          commandInClient(client, principal, tenantId, caseId, cmd, null)
        );
        return { ok: true, ...result };
      }

      let applied: Settled | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          applied = await commandInClient(client, principal, tenantId, caseId, cmd, idempotency.correlationId ?? null);
          return { requestId: null, responseReference: caseId };
        }
      );

      if (outcome.outcome === "created") {
        if (applied !== undefined) return { ok: true, ...applied };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        const settled = await settle(pool, principal, tenantId, caseId, changedReceipt);
        if (settled === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed case was not found." } };
        }
        return { ok: true, ...settled, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      if (error instanceof HiddenCaseError && error.restricted) {
        await recordRestrictedAccess(pool, principal, tenantId, caseId, "DENIED", cmd.type, idempotency?.correlationId ?? null);
      }
      if (error instanceof CaseRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  return {
    create,
    command,

    async get(principal, tenantId, caseId, correlationId = null) {
      const found = await openForReading(
        pool, principal, tenantId, caseId, await findCase(pool, principal, tenantId, caseId), "case", correlationId
      );
      return found === null ? null : wholeView(pool, principal, found.state);
    },

    async list(principal: Principal, query: CaseQuery): Promise<CaseViewPage> {
      if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200) {
        throw new RangeError("case query limit must be between 1 and 200");
      }

      const values: unknown[] = [];
      const bind = binder(values);
      const select = selectCases(principal, query.tenantId, bind);
      const conditions = ["c.visible"];
      const add = (column: string, value: unknown | undefined): void => {
        if (value !== undefined) conditions.push(`${column} = ${bind(value)}`);
      };
      add("c.status", query.status);
      add("c.case_type", query.caseType);
      add("c.assignee_subject", query.assigneeSubject);
      add("c.customer_reference", query.customerReference);
      add("c.branch_code", query.branchCode);
      add("c.priority", query.priority);
      add("c.kind", query.kind);
      if (query.teamId === "mine") {
        conditions.push(`c.team_id IN ${ownTeams(principal, bind(query.tenantId), bind)}`);
      } else {
        add("c.team_id", query.teamId);
      }
      if (query.unassigned) conditions.push("c.assignee_subject IS NULL");
      if (query.escalated) conditions.push("c.escalated_at IS NOT NULL");
      if (query.openedFrom !== undefined) conditions.push(`c.opened_at >= ${bind(new Date(query.openedFrom))}`);
      if (query.openedTo !== undefined) conditions.push(`c.opened_at < ${bind(new Date(query.openedTo))}`);

      const order = query.order ?? "newest";
      if (order === "deadline" || query.late) conditions.push(STILL_OPEN);
      if (query.late) conditions.push(`${DUE} <= now()`, "c.paused_at IS NULL");
      if (query.linkedTo !== undefined) {
        conditions.push(`c.id IN (SELECT l.case_id FROM case_link l
          WHERE l.tenant_id = ${bind(query.tenantId)} AND l.linked_type = ${bind(query.linkedTo.type)}
            AND l.reference = ${bind(query.linkedTo.reference)} AND l.removed_at IS NULL)`);
      }

      const cursor = query.cursor ?? null;
      if (cursor !== null) {
        if (cursorOrder(cursor) !== order) throw new RangeError("the cursor belongs to another order");
        conditions.push("dueAt" in cursor
          ? `(${DUE}, c.id) > (${bind(cursor.dueAt ?? "infinity")}::timestamptz, ${bind(cursor.id)}::uuid)`
          : `(c.opened_at, c.id) < (${bind(new Date(cursor.openedAt))}, ${bind(cursor.id)})`);
      }

      const sql = `${select}
 WHERE ${conditions.join(" AND ")}
 ORDER BY ${order === "deadline" ? `${DUE}, c.id` : "c.opened_at DESC, c.id DESC"}
 LIMIT ${bind(query.limit + 1)}`;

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
        nextCursor: hasMore && last !== undefined ? cursorAfter(last, order) : null
      };
    },

    // B25b. Kept in a sibling module so the lifecycle store does not grow a
    // second concern, but exposed through the same `CaseService` seam.
    ...createCaseAnnotationMethods(pool, documents),
    // W5.3.
    ...createCaseWorkMethods(pool),
    ...createCaseHistoryMethods(pool),
    // W5.4.
    ...createCaseSummaryMethods(pool)
  };
}
