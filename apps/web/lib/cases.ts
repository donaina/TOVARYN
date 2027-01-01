// What belongs to a case, every change to one, and the summary (W5.5).

import { request, type CasePage, type CaseReceipt, type CaseWire } from "@/lib/api";

export interface CaseCommentWire {
  id: string;
  /** Other than COMMENT, it is the reason given for a change, such as ESCALATED. */
  purpose: string;
  body: string;
  author_subject: string;
  created_at: string;
}

export interface CaseEvidenceWire {
  id: string;
  /** Both null when the evidence is kept outside TOVARYN. */
  document_id: string | null;
  document_version_id: string | null;
  document_reference: string;
  title: string;
  note: string | null;
  added_by_subject: string;
  added_at: string;
}

export interface CaseTaskWire {
  id: string;
  title: string;
  assignee_subject: string | null;
  due_at: string | null;
  /** Must be finished before the case can close. */
  required: boolean;
  status: "OPEN" | "DONE" | "CANCELLED";
  created_by_subject: string;
  created_at: string;
  finished_by_subject: string | null;
  finished_at: string | null;
  cancel_reason: string | null;
}

export type ContactKind = "ACKNOWLEDGEMENT" | "FINAL_ANSWER";

export interface CaseContactWire {
  id: string;
  kind: ContactKind;
  method: string;
  contacted_at: string;
  note: string;
  recorded_by_subject: string;
  recorded_at: string;
}

export type ReferenceType = "ACCOUNT" | "TRANSACTION";

export interface CaseLinkWire {
  id: string;
  linked_type: "CASE" | ReferenceType;
  /** The other case's ID, or a number typed by staff and never checked. */
  reference: string;
  linked_case: { case_type: string; status: string; summary: string } | null;
  added_by_subject: string;
  added_at: string;
}

export interface CaseHistoryWire {
  id: string;
  action: string;
  at: string;
  actor_subject: string;
  before: Record<string, string | null>;
  after: Record<string, string | null>;
  text: string | null;
  about: string | null;
}

/** Every part is oldest first, except the timeline. */
export interface CaseParts {
  comments: CaseCommentWire;
  evidence: CaseEvidenceWire;
  tasks: CaseTaskWire;
  contacts: CaseContactWire;
  links: CaseLinkWire;
  timeline: CaseHistoryWire;
}

interface Versioned { expected_version: number }

/** What each change sends, and what comes back. */
export interface CaseChanges {
  assign: [({ assignee_subject: string } | { team_id: string }) & Versioned, CaseWire | CaseReceipt];
  take: [Versioned, CaseWire | CaseReceipt];
  priority: [{ priority: string } & Versioned, CaseWire | CaseReceipt];
  escalate: [{ reason: string } & Versioned, CaseWire | CaseReceipt];
  deadline: [{ due_at: string; reason: string } & Versioned, CaseWire | CaseReceipt];
  branch: [{ branch_code: string; reason: string } & Versioned, CaseWire | CaseReceipt];
  status: [{ status: string; note?: string; reason?: string; resolution_category?: string } & Versioned, CaseWire | CaseReceipt];
  close: [{ no_answer_reason?: string } & Versioned, CaseWire | CaseReceipt];
  reopen: [{ reason: string } & Versioned, CaseWire | CaseReceipt];
}

export interface CaseAdditions {
  comments: [{ body: string }, CaseCommentWire];
  evidence: [({ document_reference: string } | { document_version_id: string }) & { title: string; note?: string }, CaseEvidenceWire];
  tasks: [{ title: string; required: boolean; assignee_subject?: string; due_at?: string }, CaseTaskWire];
  [finish: `tasks/${string}/finish`]: [{ outcome: "DONE" } | { outcome: "CANCELLED"; reason: string }, CaseTaskWire];
  contacts: [{ kind: ContactKind; method: string; contacted_at: string; note: string }, CaseContactWire];
  links: [{ linked_type: CaseLinkWire["linked_type"]; reference: string }, CaseLinkWire];
  [remove: `links/${string}/remove`]: [Record<string, never>, { id: string }];
}

export type CaseActions = CaseChanges & CaseAdditions;

const tenantPath = (tenantId: string) => `/api/v1/tenants/${encodeURIComponent(tenantId)}`;
const casePath = (tenantId: string, caseId: string, part: string) => `${tenantPath(tenantId)}/cases/${encodeURIComponent(caseId)}/${part}`;

const post = <T>(path: string, body: object, idempotencyKey?: string): Promise<T> => request<T>(path, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(idempotencyKey === undefined ? {} : { "Idempotency-Key": idempotencyKey }) },
  body: JSON.stringify(body)
});

export const sendCaseAction = <A extends keyof CaseActions>(
  tenantId: string, caseId: string, action: A, body: CaseActions[A][0], idempotencyKey: string
): Promise<CaseActions[A][1]> => post(casePath(tenantId, caseId, action), body, idempotencyKey);

export interface CasePartPage<T> {
  items: T[];
  next_cursor: string | null;
}

interface Envelope<T> {
  data: T[];
  page: { next_cursor: string | null; has_more: boolean };
}

export async function listCasePart<K extends keyof CaseParts>(
  tenantId: string, caseId: string, part: K, cursor: string | null = null
): Promise<CasePartPage<CaseParts[K]>> {
  const params = new URLSearchParams({ limit: "50" });
  if (cursor !== null) params.set("cursor", cursor);
  const body = await request<Envelope<CaseParts[K]>>(`${casePath(tenantId, caseId, part)}?${params}`);
  return { items: body.data, next_cursor: body.page.next_cursor };
}

/** Exact match only. Sent in the body, so the number stays out of addresses and logs. */
export async function findCasesByReference(
  tenantId: string, search: { linked_type: ReferenceType; reference: string }, cursor?: string
): Promise<CasePage> {
  const body = await post<Envelope<CaseWire>>(`${tenantPath(tenantId)}/case-search`, { ...search, ...(cursor ? { cursor } : {}) });
  return { items: body.data, next_cursor: body.page.next_cursor, has_more: body.page.has_more, filters: {} };
}

// ── Summary ──────────────────────────────────────────────────────────────────

/** A null code is a case with none. */
export interface Counted {
  code: string | null;
  count: number;
}

export type Timeliness = Record<"on_time" | "late" | "waiting" | "not_given" | "no_deadline", number>;

export interface CaseSummaryWire {
  from: string;
  to: string;
  computed_at: string;
  open: {
    total: number;
    late: number;
    by_status: Counted[];
    by_type: Counted[];
    by_branch: Counted[];
    by_team: Counted[];
    by_age: Record<"0_24h" | "1_7d" | "7d_plus", number>;
  };
  period: {
    opened: number;
    resolved: number;
    resolved_with_deadline: number;
    resolved_on_time: number;
    resolved_by_first_deadline: number;
    median_hours_to_resolve: number | null;
    resolved_not_known: number;
    reopened: number;
  };
  complaints: { total: number; by_category: Counted[]; acknowledged: Timeliness; answered: Timeliness };
}

export const getCaseSummary = (tenantId: string, from: string, to: string) =>
  request<CaseSummaryWire>(`${tenantPath(tenantId)}/case-summary?${new URLSearchParams({ from, to })}`);
