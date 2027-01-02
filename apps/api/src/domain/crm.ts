// CRM: the customer record, who looks after them, and notes and contact with them (W5, CRM steps 1 to 3).
// Rules: docs/11-Build-Packs/crm/r1/

import type { Principal } from "../auth/model.js";
import type { AnnotationCursor } from "./case-annotations.js";
import type { CaseIdempotency, CaseServiceError } from "./case.js";

export const NOTE_LEVELS = ["STANDARD", "RESTRICTED"] as const;
export type NoteLevel = (typeof NOTE_LEVELS)[number];

export const CRM_LISTS = ["NOTE_CATEGORY", "CONTACT_METHOD"] as const;
export type CrmList = (typeof CRM_LISTS)[number];

export const CONTACT_DIRECTIONS = ["INCOMING", "OUTGOING"] as const;
export type ContactDirection = (typeof CONTACT_DIRECTIONS)[number];

export const PLANNED_OUTCOMES = ["DONE", "MISSED", "CANCELLED"] as const;
export type PlannedOutcome = (typeof PLANNED_OUTCOMES)[number];
export const PLANNED_STATUSES = ["PLANNED", ...PLANNED_OUTCOMES] as const;
export type PlannedStatus = (typeof PLANNED_STATUSES)[number];

export const TIMELINE_TYPES = ["NOTE", "CONTACT", "PLANNED_CONTACT", "RELATIONSHIP", "CASE", "REQUEST", "DOCUMENT"] as const;
export type TimelineType = (typeof TIMELINE_TYPES)[number];

/** For notes and for what was said in a contact. */
export const NOTE_TEXT_MAX_LENGTH = 4000;
export const PLAN_TEXT_MAX_LENGTH = 200;
/** Open at once for one customer. */
export const PLANNED_CONTACTS_MAX = 50;
export const CRM_REASON_MAX_LENGTH = 1000;
export const CRM_PAGE_LIMITS = { standard: 25, max: 100 } as const;

/** The core banking system's number for a customer, as it may appear in an address. */
export const CUSTOMER_NUMBER = /^[A-Za-z0-9._:-]{1,100}$/;

export interface CrmCode {
  code: string;
  label: string;
}

export interface CustomerRelationship {
  customerNumber: string;
  /** False while TOVARYN has no record of them; all the rest is then empty. */
  recorded: boolean;
  /** The branch that looks after them, or null while none does. */
  branch: CrmCode | null;
  managerSubject: string | null;
  /** When the present branch and relationship manager were set. */
  since: string | null;
  /** A copy of the name, and when it was read from the core banking system. It decides nothing. */
  name: string | null;
  nameAsOf: string | null;
  version: number;
}

/** What the core banking system says about a customer, as far as TOVARYN keeps it. */
export interface CoreCustomer {
  name: string;
  asOf: string;
}

export interface AssignManagerRequest {
  /** Null leaves the customer with the branch alone. */
  managerSubject: string | null;
  branchCode: string | null;
  reason: string;
  expectedVersion: number;
}

export interface PortfolioQuery {
  /** Null for the caller's own customers. */
  managerSubject: string | null;
  branchCode: string | null;
  limit: number;
  /** The last record of the page before. Not a name: cursors travel in addresses. */
  after: string | null;
}

/**
 * A note as one person may see it. Its words, category and branch are null when they
 * may not read them, and in lists also when it is restricted: those are opened one at a time.
 */
export interface CrmNote {
  noteId: string;
  customerNumber: string;
  level: NoteLevel;
  category: string | null;
  branchCode: string | null;
  text: string | null;
  authorSubject: string;
  createdAt: string;
  withdrawnBySubject: string | null;
  withdrawnAt: string | null;
  withdrawReason: string | null;
}

export interface AddNoteRequest {
  text: string;
  level: NoteLevel;
  category: string | null;
  branchCode: string | null;
}

export interface NotePage {
  notes: CrmNote[];
  nextCursor: AnnotationCursor | null;
}

/** What staff say happened. TOVARYN sends nothing. */
export interface CrmContact {
  contactId: string;
  customerNumber: string;
  method: string;
  direction: ContactDirection;
  contactedAt: string;
  /** Null, with the reason, when it was withdrawn and this person may not read it. */
  text: string | null;
  branchCode: string | null;
  authorSubject: string;
  createdAt: string;
  withdrawnBySubject: string | null;
  withdrawnAt: string | null;
  withdrawReason: string | null;
}

export interface RecordContactRequest {
  method: string;
  direction: ContactDirection;
  contactedAt: string;
  text: string;
  branchCode: string | null;
}

export interface PlannedContact {
  plannedContactId: string;
  customerNumber: string;
  /** The copy of the name, for lists. */
  customerName: string | null;
  assigneeSubject: string;
  dueAt: string;
  method: string;
  purpose: string;
  place: string | null;
  branchCode: string | null;
  plannedBySubject: string;
  createdAt: string;
  status: PlannedStatus;
  /** Still planned, and its time has passed. Worked out when read. */
  late: boolean;
  finishedBySubject: string | null;
  finishedAt: string | null;
  cancelReason: string | null;
  /** The contact it became. */
  contactId: string | null;
  version: number;
}

export interface PlanContactRequest {
  assigneeSubject: string;
  dueAt: string;
  method: string;
  purpose: string;
  place: string | null;
  branchCode: string | null;
}

export interface ChangePlannedRequest {
  /** Null keeps what it is. */
  dueAt: string | null;
  assigneeSubject: string | null;
  expectedVersion: number;
}

export type FinishPlannedRequest = { expectedVersion: number } & (
  | { outcome: "DONE"; text: string; /** Null for now. */ contactedAt: string | null }
  | { outcome: "MISSED" }
  | { outcome: "CANCELLED"; reason: string }
);

export interface PlannedQuery {
  mine: boolean;
  customerNumber: string | null;
  status: PlannedStatus | null;
  from: string | null;
  /** Not included. */
  to: string | null;
  limit: number;
  cursor: AnnotationCursor | null;
}

/** One thing that happened. Fields that do not apply to its type are null. */
export interface TimelineEntry {
  entryId: string;
  type: TimelineType;
  event: string;
  at: string;
  actorSubject: string;
  /** The note, contact, case, request or document it is about. Null for a relationship change. */
  recordId: string | null;
  /** The category, method, or type of case, request or document. */
  code: string | null;
  restricted: boolean;
  withdrawn: boolean;
  direction: ContactDirection | null;
  /** What was written or planned, or the document's title, when this person may read it here. */
  text: string | null;
  reason: string | null;
  managerSubject: string | null;
  branchCode: string | null;
}

export interface TimelineQuery {
  type: TimelineType | null;
  from: string | null;
  /** Not included. */
  to: string | null;
  actorSubject: string | null;
  limit: number;
  cursor: AnnotationCursor | null;
}

export interface TimelinePage {
  entries: TimelineEntry[];
  nextCursor: AnnotationCursor | null;
  /** Left out because the core banking system did not answer. */
  unavailable: TimelineType[];
}

export interface CrmError {
  code:
    | "crm_permission"
    | "crm_text_invalid"
    | "crm_reason_invalid"
    | "crm_category_required"
    | "crm_code_unknown"
    | "crm_branch_required"
    | "crm_branch_not_allowed"
    | "crm_branch_unknown"
    | "crm_manager_unknown"
    | "crm_unchanged"
    | "crm_customer_unknown"
    | "crm_customer_unchecked"
    | "crm_note_not_found"
    | "crm_already_final"
    | "crm_contact_not_found"
    | "crm_time_invalid"
    | "crm_plan_limit";
  message: string;
  /** What to point at, when it is not the usual field of this refusal. */
  field?: string;
}

/** Idempotency and unknown-staff refusals are the ones cases already have. */
export type CrmOutcome<T> = { ok: true; value: T; replayed?: boolean } | { ok: false; error: CrmError | CaseServiceError };

export interface CrmService {
  codes(_tenantId: string): Promise<Record<CrmList, CrmCode[]>>;
  /** Records that this person looked, before answering. */
  relationship(_principal: Principal, _tenantId: string, _customerNumber: string, _correlationId: string | null): Promise<CrmOutcome<CustomerRelationship>>;
  assignManager(
    _principal: Principal, _tenantId: string, _customerNumber: string, _request: AssignManagerRequest, _key: CaseIdempotency
  ): Promise<CrmOutcome<CustomerRelationship>>;
  portfolio(
    _principal: Principal, _tenantId: string, _query: PortfolioQuery
  ): Promise<CrmOutcome<{ customers: CustomerRelationship[]; next: string | null }>>;
  /** Refreshes the name copy of a customer on record. Does nothing for any other. */
  keepName(_tenantId: string, _customerNumber: string, _seen: CoreCustomer): Promise<void>;
  listNotes(
    _principal: Principal, _tenantId: string, _customerNumber: string, _page: { limit: number; cursor: AnnotationCursor | null }
  ): Promise<CrmOutcome<NotePage>>;
  addNote(_principal: Principal, _tenantId: string, _customerNumber: string, _request: AddNoteRequest, _key: CaseIdempotency): Promise<CrmOutcome<CrmNote>>;
  openNote(_principal: Principal, _tenantId: string, _noteId: string, _correlationId: string | null): Promise<CrmOutcome<CrmNote>>;
  withdrawNote(
    _principal: Principal, _tenantId: string, _noteId: string, _reason: string, _key: CaseIdempotency
  ): Promise<CrmOutcome<{ noteId: string; withdrawnAt: string }>>;
  listContacts(
    _principal: Principal, _tenantId: string, _customerNumber: string, _page: { limit: number; cursor: AnnotationCursor | null }
  ): Promise<CrmOutcome<{ contacts: CrmContact[]; nextCursor: AnnotationCursor | null }>>;
  recordContact(
    _principal: Principal, _tenantId: string, _customerNumber: string, _request: RecordContactRequest, _key: CaseIdempotency
  ): Promise<CrmOutcome<CrmContact>>;
  withdrawContact(
    _principal: Principal, _tenantId: string, _contactId: string, _reason: string, _key: CaseIdempotency
  ): Promise<CrmOutcome<{ contactId: string; withdrawnAt: string }>>;
  planContact(
    _principal: Principal, _tenantId: string, _customerNumber: string, _request: PlanContactRequest, _key: CaseIdempotency
  ): Promise<CrmOutcome<PlannedContact>>;
  listPlannedContacts(
    _principal: Principal, _tenantId: string, _query: PlannedQuery
  ): Promise<CrmOutcome<{ planned: PlannedContact[]; nextCursor: AnnotationCursor | null }>>;
  changePlannedContact(
    _principal: Principal, _tenantId: string, _plannedContactId: string, _request: ChangePlannedRequest, _key: CaseIdempotency
  ): Promise<CrmOutcome<PlannedContact>>;
  finishPlannedContact(
    _principal: Principal, _tenantId: string, _plannedContactId: string, _request: FinishPlannedRequest, _key: CaseIdempotency
  ): Promise<CrmOutcome<PlannedContact>>;
  timeline(_principal: Principal, _tenantId: string, _customerNumber: string, _query: TimelineQuery): Promise<CrmOutcome<TimelinePage>>;
}
