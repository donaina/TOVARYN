// Complaints, and what must be true before a case closes (W5.4).
// Rules: docs/11-Build-Packs/case-management/r1/state-machine.md
//
// Pure: no I/O and no clock. The store supplies both.

import type { CaseServiceError, CaseState } from "./case.js";

export const CODE_LISTS = ["COMPLAINT_CATEGORY", "CHANNEL", "RESOLUTION_CATEGORY", "CONTACT_METHOD"] as const;
export type CodeList = (typeof CODE_LISTS)[number];

/** How every code is written, whoever supplies it. */
export const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

export const STATEMENT_MAX_LENGTH = 4000;
export const CONTACT_NOTE_MAX_LENGTH = 4000;

// ── Complaints ───────────────────────────────────────────────────────────────

export interface NewComplaint {
  category: string;
  channel: string;
  receivedAt: string;
  /** The customer's words. They can never be edited. */
  statement: string;
}

export interface Complaint extends NewComplaint {
  acknowledgeDueAt: string | null;
  resolutionCategory: string | null;
  noAnswerReason: string | null;
}

export const CONTACT_KINDS = ["ACKNOWLEDGEMENT", "FINAL_ANSWER"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/** Staff record that they told the customer. Nothing is sent. */
export interface RecordContactRequest {
  kind: ContactKind;
  method: string;
  contactedAt: string;
  note: string;
}

export interface CaseContact extends RecordContactRequest {
  contactId: string;
  caseId: string;
  recordedBySubject: string;
  recordedAt: string;
}

export function complaintError(complaint: NewComplaint, at: string): CaseServiceError | null {
  if (complaint.statement.trim() === "" || complaint.statement.length > STATEMENT_MAX_LENGTH) {
    return { code: "field_invalid", field: "complaint.statement", message: `Give the customer's words, in 1 to ${STATEMENT_MAX_LENGTH} characters.` };
  }
  return Date.parse(complaint.receivedAt) > Date.parse(at)
    ? { code: "field_invalid", field: "complaint.received_at", message: "The complaint cannot have arrived in the future." }
    : null;
}

export function contactError(contact: RecordContactRequest, receivedAt: string, at: string): CaseServiceError | null {
  if (contact.note.trim() === "" || contact.note.length > CONTACT_NOTE_MAX_LENGTH) {
    return { code: "field_invalid", field: "note", message: `Say what the customer was told, in 1 to ${CONTACT_NOTE_MAX_LENGTH} characters.` };
  }
  const when = Date.parse(contact.contactedAt);
  if (when > Date.parse(at)) {
    return { code: "field_invalid", field: "contacted_at", message: "Record a contact after it has happened." };
  }
  return when < Date.parse(receivedAt)
    ? { code: "field_invalid", field: "contacted_at", message: "The customer cannot have been told before the complaint arrived." }
    : null;
}

// ── Closing ──────────────────────────────────────────────────────────────────

export interface ClosingFacts {
  openRequiredTasks: number;
  evidence: number;
  acknowledged: boolean;
  /** Since the case was last reopened. */
  answered: boolean;
}

export const CLOSING_BLOCKERS = [
  "NOT_RESOLVED", "REQUIRED_TASK_OPEN", "EVIDENCE_MISSING", "ACKNOWLEDGEMENT_MISSING", "FINAL_ANSWER_MISSING", "SECOND_PERSON_NEEDED"
] as const;
export interface ClosingBlocker {
  code: (typeof CLOSING_BLOCKERS)[number];
  message: string;
}

/** Every rule this person would break by closing the case now. Empty for a closed case. */
export function closingBlockers(state: CaseState, facts: ClosingFacts, closer: string, noAnswerReason?: string): ClosingBlocker[] {
  if (state.status === "CLOSED") return [];
  const unmet: ClosingBlocker[] = [];
  const add = (code: ClosingBlocker["code"], message: string): void => void unmet.push({ code, message });

  const resolved = state.status === "RESOLVED";
  if (!resolved) add("NOT_RESOLVED", "Resolve it first.");
  if (facts.openRequiredTasks > 0) add("REQUIRED_TASK_OPEN", "Finish the required tasks.");
  if (state.evidenceRequired && facts.evidence === 0) add("EVIDENCE_MISSING", "Add at least one piece of evidence.");
  if (state.kind === "COMPLAINT") {
    if (state.acknowledgementRequired && !facts.acknowledged) {
      add("ACKNOWLEDGEMENT_MISSING", "Record that the customer was told the complaint arrived.");
    }
    if (!facts.answered && noAnswerReason === undefined) {
      add("FINAL_ANSWER_MISSING", "Record the final answer given to the customer, or say why there is none.");
    }
  }
  if (state.secondPersonCloses && resolved) {
    if (state.resolvedBySubject === null) {
      add("SECOND_PERSON_NEEDED", "It is not known who resolved it. Send it back and resolve it again.");
    } else if (state.resolvedBySubject === closer) {
      add("SECOND_PERSON_NEEDED", "You resolved it, so someone else must close it.");
    }
  }
  return unmet;
}

// ── Summary ──────────────────────────────────────────────────────────────────

export const SUMMARY_MAX_DAYS = 366;

export interface SummaryQuery {
  tenantId: string;
  /** From this moment, up to but not including `to`. */
  from: string;
  to: string;
}

/** `null` is a case with none. */
export interface Counted {
  code: string | null;
  count: number;
}

/** Complaints by whether the customer was told in time. They add up to all of them. */
export interface Timeliness {
  on_time: number;
  /** Told late, or not yet told and the time has passed. */
  late: number;
  waiting: number;
  /** Closed without it. */
  not_given: number;
  no_deadline: number;
}

/** Counted when asked, from the cases this person can see. Names are as sent. */
export interface CaseSummary {
  computed_at: string;
  open: {
    total: number;
    late: number;
    by_status: Counted[];
    by_type: Counted[];
    by_branch: Counted[];
    by_team: Counted[];
    by_age: { "0_24h": number; "1_7d": number; "7d_plus": number };
  };
  period: {
    opened: number;
    /** Resolved for the first time. */
    resolved: number;
    resolved_with_deadline: number;
    resolved_on_time: number;
    /** Against the deadline each case had first, which moving it does not change. */
    resolved_by_first_deadline: number;
    median_hours_to_resolve: number | null;
    /** Resolved before TOVARYN kept the first time, so in none of the figures above. */
    resolved_not_known: number;
    /** Times a case was reopened, not cases. */
    reopened: number;
  };
  /** Complaints opened in the period. */
  complaints: {
    total: number;
    by_category: Counted[];
    acknowledged: Timeliness;
    answered: Timeliness;
  };
}
