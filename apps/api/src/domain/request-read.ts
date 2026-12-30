// Read-only request/approval queue and detail model (ticket B04a.1).
//
// The command state machine is in request-workflow.ts. This module is the other
// half of the B04a contract: what a caller with `request.view` may read. It is
// deliberately separate so the queue projections cannot accidentally expose the
// command/audit payload or a CBA-owned field.
//
// The queue order and cursor follow the contract in
// schemas/openapi/mvp-read-and-status.openapi.json:
//   * order by created_at, then id (oldest first — the pending-work view);
//   * the cursor is opaque to clients and carries only the last sort key;
//   * the page is bounded to 1–100 items, default 25.
//
// Cursors are not signed: forging one can only move a caller within the
// tenant-scoped, already-authorized result set. They never carry a tenant id, so
// a cursor cannot be used to cross tenants.

import { parseStoredCommand } from "./operation-execution.js";
import {
  OUTCOME_STATUSES,
  REQUEST_WORKFLOW_STATUSES,
  type OutcomeStatus,
  type RequestWorkflowStatus
} from "./request-workflow.js";

export const REQUEST_PAGE_LIMIT_DEFAULT = 25;
export const REQUEST_PAGE_LIMIT_MAX = 100;
export const REQUEST_TYPE_MAX_LENGTH = 120;
export const REQUEST_ASSIGNEE_MAX_LENGTH = 200;
export const REQUEST_CUSTOMER_MAX_LENGTH = 200;

export interface RequestCursor {
  createdAt: string;
  id: string;
}

/**
 * A request as returned by `GET /api/v1/operational-requests/{requestId}`.
 *
 * It carries what a checker needs to decide: what was asked for, about whom and
 * by whom. `customerReference` and `command` are customer data, so the route
 * returns them only to a caller who also holds `customer.read`.
 */
export interface RequestDetail {
  requestId: string;
  requestType: string;
  version: number;
  /** Used for the branch check only; never returned. */
  branchReference: string | null;
  makerSubject: string;
  makerName: string;
  customerReference: string | null;
  /** Null when no usable command was stored, so there is nothing to execute. */
  command: RequestCommandSummary | null;
  status: RequestWorkflowStatus;
  outcomeStatus: OutcomeStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  evidenceReference: string | null;
  /** Why the maker asked. Null when it was never recorded. */
  reasonCode: string | null;
  assigneeSubject: string | null;
  /** Latest operation, when one exists. Never a CBA payload. */
  operationId: string | null;
  externalReference: string | null;
  /** True when a colleague recorded the outcome because the core never confirmed it. */
  settledByStaff: boolean;
}

/** The stored command as a checker may see it: snake_case, phone masked. */
export type RequestCommandSummary =
  | { new_phone_masked: string }
  | {
      firstname: string;
      lastname: string;
      active: boolean;
      activation_date: string;
      office_id: number;
      legal_form_id: number;
    }
  | { product_id: number; submitted_on_date: string };

/** Last four digits, and only when enough others stay hidden. */
export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length < 8 ? "*****" : `*****${digits.slice(-4)}`;
}

/**
 * Project the stored command for display. It uses the worker's own parser, so a
 * checker is shown a command only if the worker could execute it.
 */
export function summarizeStoredCommand(
  requestType: string,
  customerReference: string | null,
  payload: unknown
): RequestCommandSummary | null {
  const parsed = parseStoredCommand(requestType, customerReference, payload);
  if (!parsed.ok) return null;
  const c = parsed.command;
  switch (c.kind) {
    case "PHONE_CHANGE":
      return { new_phone_masked: maskPhoneNumber(c.mobileNo) };
    case "ONBOARDING_CLIENT":
      return {
        firstname: c.firstname,
        lastname: c.lastname,
        active: c.active,
        activation_date: c.activationDate,
        office_id: c.officeId,
        legal_form_id: c.legalFormId
      };
    case "SAVINGS_APPLICATION":
      return { product_id: c.productId, submitted_on_date: c.submittedOnDate };
  }
}

/**
 * The only request fields the queue exposes.
 *
 * `customerReference` and `applicantName` are customer data. The route returns
 * them only to a caller with `customer.read`, and only for requests in a branch
 * the caller may open. `branchReference` is used for that check, never returned.
 */
export interface RequestQueueItem {
  requestId: string;
  requestType: string;
  status: RequestWorkflowStatus;
  outcomeStatus: OutcomeStatus;
  version: number;
  assigneeSubject: string | null;
  createdAt: string;
  updatedAt: string;
  slaDueAt: string | null;
  makerSubject: string;
  makerName: string;
  branchReference: string | null;
  customerReference: string | null;
  /** The name on a new-customer request, which has no customer reference yet. */
  applicantName: string | null;
}

export interface RequestQueueQuery {
  tenantId: string;
  limit: number;
  cursor?: RequestCursor | null;
  status?: RequestWorkflowStatus;
  requestType?: string;
  assigneeSubject?: string;
  outcomeStatus?: OutcomeStatus;
  customerReference?: string;
  /** Limit results to these branches, plus requests that name no branch. */
  branchReferences?: readonly string[];
}

export interface RequestQueuePage {
  items: RequestQueueItem[];
  /** The sort key of the last returned row, or null on the last page. */
  nextCursor: RequestCursor | null;
}

/** The read seam. The HTTP route depends on this, not on PostgreSQL. */
export interface RequestReadStore {
  get(_tenantId: string, _requestId: string): Promise<RequestDetail | null>;
  list(_query: RequestQueueQuery): Promise<RequestQueuePage>;
}

const CURSOR_RAW = /^[A-Za-z0-9_-]{1,1024}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export function encodeRequestCursor(cursor: RequestCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt, i: cursor.id }), "utf8").toString("base64url");
}

export function decodeRequestCursor(raw: string): RequestCursor | null {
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
  if (!ISO_UTC.test(t) || !UUID.test(i) || Number.isNaN(Date.parse(t))) return null;

  return { createdAt: t, id: i };
}

export function isOutcomeStatus(value: string): value is OutcomeStatus {
  return (OUTCOME_STATUSES as readonly string[]).includes(value);
}

export function isRequestWorkflowStatus(value: string): value is RequestWorkflowStatus {
  return (REQUEST_WORKFLOW_STATUSES as readonly string[]).includes(value);
}
