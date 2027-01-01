// Case annotations: internal comments and evidence references (ticket B25b).
//
// Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md
//   * BANKOS-CASE-160 — authorized users may add internal case comments.
//   * BANKOS-CASE-161 — customer-facing communication must stay distinguishable;
//     it is not implemented here. Every stored comment is explicitly INTERNAL.
//   * BANKOS-CASE-180 — evidence is referenced through the Enterprise Document
//     platform, not stored in TOVARYN.
//   * BANKOS-CASE-181 — historical evidence shall not be silently replaced. The
//     table is append-only, additions are audited, and the database rejects
//     UPDATE/DELETE/TRUNCATE.
//
// Pure and deterministic, like the lifecycle rules: no I/O and no clock. The
// store resolves the staff identity and supplies the timestamps.

import { authorize } from "../auth/authorize.js";
import type { AuthorizationDecision } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { isIsoTimestamp, type CaseServiceError, type CaseStatus } from "./case.js";

export const COMMENT_BODY_MAX_LENGTH = 4000;
export const EVIDENCE_REFERENCE_MAX_LENGTH = 200;
export const EVIDENCE_TITLE_MAX_LENGTH = 200;
export const EVIDENCE_NOTE_MAX_LENGTH = 2000;
export const ANNOTATION_PAGE_LIMIT_DEFAULT = 50;
export const ANNOTATION_PAGE_LIMIT_MAX = 200;

/** Every MVP comment is internal; customer-facing is B27 (BANKOS-CASE-161). */
export const COMMENT_VISIBILITIES = ["INTERNAL"] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITIES)[number];

/** Why an internal comment was written: by hand, or as the reason for a command (W5). */
export const COMMENT_PURPOSES = ["COMMENT", "ESCALATED", "DEADLINE_MOVED", "BRANCH_MOVED", "SENT_BACK", "REOPENED", "RESOLVED", "NO_ANSWER"] as const;
export type CommentPurpose = (typeof COMMENT_PURPOSES)[number];

export interface AddCaseCommentRequest {
  body: string;
}

export interface AddCaseEvidenceRequest {
  /** A typed reference to a paper kept elsewhere. For a TOVARYN document, its version id. */
  documentReference: string;
  /** One exact version of a TOVARYN document (W4.3), so a later replacement changes nothing here. */
  documentVersionId?: string;
  title: string;
  note?: string | null;
}

/** Keyset position in an annotation thread, ordered oldest first. */
export interface AnnotationCursor {
  at: string;
  id: string;
}

export interface AnnotationQuery {
  tenantId: string;
  caseId: string;
  limit: number;
  cursor: AnnotationCursor | null;
  correlationId?: string | null;
}

export interface CaseComment {
  commentId: string;
  tenantId: string;
  caseId: string;
  visibility: CommentVisibility;
  purpose: CommentPurpose;
  body: string;
  authorSubject: string;
  createdAt: string;
}

export interface CaseEvidence {
  evidenceId: string;
  tenantId: string;
  caseId: string;
  documentReference: string;
  documentId: string | null;
  documentVersionId: string | null;
  title: string;
  note: string | null;
  addedBySubject: string;
  addedAt: string;
}

export interface CaseCommentPage {
  comments: CaseComment[];
  nextCursor: AnnotationCursor | null;
}

export interface CaseEvidencePage {
  evidence: CaseEvidence[];
  nextCursor: AnnotationCursor | null;
}

export type CaseCommentOutcome =
  | { ok: true; comment: CaseComment; replayed?: boolean }
  | { ok: false; error: CaseServiceError };

export type CaseEvidenceOutcome =
  | { ok: true; evidence: CaseEvidence; replayed?: boolean }
  | { ok: false; error: CaseServiceError };

// ── Authorization ────────────────────────────────────────────────────────────
// Comments and evidence are separate capabilities so an investigator can record
// context without also being able to change the case's state. The provisional
// grants match the reviewed B25b decision and remain subject to the institutional
// role-matrix review.

/**
 * The fields the annotation rules need. Deliberately narrower than `CaseState`:
 * a comment does not depend on the summary, SLA or version, and loading less
 * keeps the annotation store honest about what it reads.
 */
export interface AnnotationTarget {
  tenantId: string;
  status: CaseStatus;
}

export function authorizeCaseComment(
  principal: Principal,
  target: AnnotationTarget
): AuthorizationDecision {
  return authorize(principal, { permission: "case.comment", tenantId: target.tenantId });
}

export function authorizeCaseEvidence(
  principal: Principal,
  target: AnnotationTarget
): AuthorizationDecision {
  return authorize(principal, { permission: "case.evidence", tenantId: target.tenantId });
}

/**
 * Closure freezes the record (reviewed decision). Adding material afterwards
 * would change a closed case silently; reopening is the audited path and keeps
 * the prior closure in append-only audit evidence (BANKOS-CASE-241).
 */
export function annotationClosureError(target: AnnotationTarget): CaseServiceError | null {
  if (target.status !== "CLOSED") return null;
  return {
    code: "case_closed",
    message: "This case is CLOSED; reopen it before adding comments or evidence."
  };
}

// ── Validation ───────────────────────────────────────────────────────────────
// The boundary checks shapes; these checks are the invariants the store and any
// future worker both rely on. They return the same CaseServiceError shape as the
// service rules so the route has one mapping.

function blank(value: string): boolean {
  return value.trim() === "";
}

export function commentBodyError(body: string): CaseServiceError | null {
  if (blank(body)) {
    return { code: "comment_body_invalid", message: "A comment body is required." };
  }
  if (body.length > COMMENT_BODY_MAX_LENGTH) {
    return {
      code: "comment_body_invalid",
      message: `A comment body must be at most ${COMMENT_BODY_MAX_LENGTH} characters.`
    };
  }
  return null;
}

export function evidenceInputError(input: AddCaseEvidenceRequest): CaseServiceError | null {
  if (blank(input.documentReference)) {
    return {
      code: "evidence_reference_invalid",
      message: "A document reference is required."
    };
  }
  if (input.documentReference.length > EVIDENCE_REFERENCE_MAX_LENGTH) {
    return {
      code: "evidence_reference_invalid",
      message: `A document reference must be at most ${EVIDENCE_REFERENCE_MAX_LENGTH} characters.`
    };
  }
  if (blank(input.title)) {
    return { code: "evidence_title_invalid", message: "An evidence title is required." };
  }
  if (input.title.length > EVIDENCE_TITLE_MAX_LENGTH) {
    return {
      code: "evidence_title_invalid",
      message: `An evidence title must be at most ${EVIDENCE_TITLE_MAX_LENGTH} characters.`
    };
  }
  if (input.note != null) {
    if (blank(input.note)) {
      return {
        code: "evidence_note_invalid",
        message: "An evidence note must not be blank when supplied; omit it instead."
      };
    }
    if (input.note.length > EVIDENCE_NOTE_MAX_LENGTH) {
      return {
        code: "evidence_note_invalid",
        message: `An evidence note must be at most ${EVIDENCE_NOTE_MAX_LENGTH} characters.`
      };
    }
  }
  return null;
}

// ── Cursors ──────────────────────────────────────────────────────────────────
// Same opaque, unsigned keyset cursor as the case list (§44). Forging one can
// only move a caller within a thread it is already authorized to read.

const CURSOR_RAW = /^[A-Za-z0-9_-]{1,1024}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeAnnotationCursor(cursor: AnnotationCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.at, i: cursor.id }), "utf8").toString("base64url");
}

export function decodeAnnotationCursor(raw: string): AnnotationCursor | null {
  if (!CURSOR_RAW.test(raw)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object") return null;
  const { t, i } = parsed as { t?: unknown; i?: unknown };
  if (typeof t !== "string" || typeof i !== "string") return null;
  if (!isIsoTimestamp(t) || !UUID.test(i)) return null;

  return { at: t, id: i };
}
