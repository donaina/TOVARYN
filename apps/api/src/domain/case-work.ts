// Tasks, linked records and history of a case (W5.3).
// Rules: docs/11-Build-Packs/case-management/r1/state-machine.md
//
// Pure: no I/O and no clock. The store supplies both.

import type { AnnotationCursor } from "./case-annotations.js";
import type { CaseServiceError, CaseStatus } from "./case.js";

export const TASK_TITLE_MAX_LENGTH = 200;
export const LINK_REFERENCE_MAX_LENGTH = 100;
export const OPEN_TASKS_MAX = 50;
export const LINKS_MAX = 50;

// ── Tasks ────────────────────────────────────────────────────────────────────

export const TASK_OUTCOMES = ["DONE", "CANCELLED"] as const;
export type TaskOutcome = (typeof TASK_OUTCOMES)[number];

export interface AddCaseTaskRequest {
  title: string;
  assigneeSubject?: string | null;
  dueAt?: string | null;
  required: boolean;
}

export interface FinishCaseTaskRequest {
  outcome: TaskOutcome;
  /** Needed to cancel, and refused otherwise. */
  reason?: string;
}

export interface CaseTask {
  taskId: string;
  caseId: string;
  title: string;
  assigneeSubject: string | null;
  dueAt: string | null;
  required: boolean;
  status: "OPEN" | TaskOutcome;
  createdBySubject: string;
  createdAt: string;
  finishedBySubject: string | null;
  finishedAt: string | null;
  cancelReason: string | null;
}

// ── Links ────────────────────────────────────────────────────────────────────

export const REFERENCE_TYPES = ["ACCOUNT", "TRANSACTION"] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];
export const LINK_TYPES = ["CASE", ...REFERENCE_TYPES] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export interface AddCaseLinkRequest {
  linkedType: LinkType;
  /** Another case's ID, or a reference typed by staff. */
  reference: string;
}

export interface CaseLink {
  linkId: string;
  linkedType: LinkType;
  reference: string;
  /** For a linked case: enough to recognise it. Never sent for a case the reader cannot see. */
  linkedCase: { caseType: string; status: CaseStatus; summary: string } | null;
  addedBySubject: string;
  addedAt: string;
}

/**
 * Looks like a payment card number: 13 to 19 digits, a first digit card schemes
 * use, and a correct check digit. An account number can match by chance, about
 * one in ten of those this long that start the same way. Refusing it is the
 * safer mistake.
 */
export function looksLikeCardNumber(value: string): boolean {
  const digits = value.replace(/[\s.-]/g, "");
  if (!/^[2-6]\d{12,18}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = i % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

/** The message never repeats what was typed. */
export function referenceError(reference: string): CaseServiceError | null {
  if (reference === "" || reference !== reference.trim() || reference.length > LINK_REFERENCE_MAX_LENGTH) {
    return { code: "link_reference_invalid", message: `Give a reference of 1 to ${LINK_REFERENCE_MAX_LENGTH} characters.` };
  }
  return looksLikeCardNumber(reference)
    ? { code: "link_reference_invalid", message: "This looks like a card number. Card numbers cannot be kept here." }
    : null;
}

// ── History ──────────────────────────────────────────────────────────────────

/** Audit actions shown in a case's history. Anything else stays in the audit trail only. */
export const HISTORY_ACTIONS = [
  "case.created",
  "case.assigned",
  "case.taken",
  "case.priority_changed",
  "case.escalated",
  "case.deadline_moved",
  "case.branch_moved",
  "case.status_changed",
  "case.resolved",
  "case.closed",
  "case.reopened",
  "case.comment_added",
  "case.evidence_added",
  "case.task_added",
  "case.task_done",
  "case.task_cancelled",
  "case.link_added",
  "case.link_removed",
  "case.acknowledgement_recorded",
  "case.final_answer_recorded"
] as const;
export type HistoryAction = (typeof HISTORY_ACTIONS)[number];

/** The recorded facts a reader may be shown. Unknown ones are left out, not passed through. */
export const HISTORY_FACTS = ["status", "assignee_subject", "team_id", "priority", "branch_code", "sla_due_at", "resolution_category"] as const;
export type HistoryFacts = Partial<Record<(typeof HISTORY_FACTS)[number], string | null>>;

export interface CaseHistoryEntry {
  entryId: string;
  action: HistoryAction;
  at: string;
  actorSubject: string;
  before: HistoryFacts;
  after: HistoryFacts;
  /** A comment, a reason, or how it was resolved. */
  text: string | null;
  /** The task, evidence or linked record it is about. */
  about: string | null;
}

export function historyFacts(recorded: unknown): HistoryFacts {
  const facts: HistoryFacts = {};
  if (recorded === null || typeof recorded !== "object") return facts;
  for (const name of HISTORY_FACTS) {
    const value = (recorded as Record<string, unknown>)[name];
    if (value === null || typeof value === "string") facts[name] = value;
  }
  return facts;
}

export interface CasePart<T> {
  items: T[];
  nextCursor: AnnotationCursor | null;
}

export type CasePartOutcome<T> = { ok: true; value: T; replayed?: boolean } | { ok: false; error: CaseServiceError };
