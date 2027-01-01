// CRM: the customer record and notes (W5, CRM step 1).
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
  /** The branch that looks after them, or null while nobody does. */
  branch: CrmCode | null;
  /** 0 while TOVARYN has no record of them. */
  version: number;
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
  listNotes(
    _principal: Principal, _tenantId: string, _customerNumber: string, _page: { limit: number; cursor: AnnotationCursor | null }
  ): Promise<CrmOutcome<NotePage>>;
  addNote(_principal: Principal, _tenantId: string, _customerNumber: string, _request: AddNoteRequest, _key: CaseIdempotency): Promise<CrmOutcome<CrmNote>>;
  openNote(_principal: Principal, _tenantId: string, _noteId: string, _correlationId: string | null): Promise<CrmOutcome<CrmNote>>;
  withdrawNote(
    _principal: Principal, _tenantId: string, _noteId: string, _reason: string, _key: CaseIdempotency
  ): Promise<CrmOutcome<{ noteId: string; withdrawnAt: string }>>;
}
