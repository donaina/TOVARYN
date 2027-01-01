// CRM: the customer record, who looks after them, and notes (W5, CRM steps 1 and 2).
// Rules: docs/11-Build-Packs/crm/r1/

import type { Principal } from "../auth/model.js";
import type { AnnotationCursor } from "./case-annotations.js";
import type { CaseIdempotency, CaseServiceError } from "./case.js";

export const NOTE_LEVELS = ["STANDARD", "RESTRICTED"] as const;
export type NoteLevel = (typeof NOTE_LEVELS)[number];

export const CRM_LISTS = ["NOTE_CATEGORY"] as const;
export type CrmList = (typeof CRM_LISTS)[number];

export const NOTE_TEXT_MAX_LENGTH = 4000;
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
    | "crm_already_final";
  message: string;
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
}
