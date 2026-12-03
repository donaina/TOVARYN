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

import {
  REQUEST_WORKFLOW_STATUSES,
  type OutcomeStatus,
  type RequestWorkflowStatus
} from "./request-workflow.js";

export const REQUEST_PAGE_LIMIT_DEFAULT = 25;
export const REQUEST_PAGE_LIMIT_MAX = 100;
export const REQUEST_TYPE_MAX_LENGTH = 120;
export const REQUEST_ASSIGNEE_MAX_LENGTH = 200;

export interface RequestCursor {
  createdAt: string;
  id: string;
}

/**
 * A request as returned by `GET /api/v1/operational-requests/{requestId}`.
 *
 * There is no request_type or version here because the merged
 * `OperationalRequest` schema does not define them. The queue item carries
 * version for command clients. See the B04a.1 issue for the detail-version gap.
 */
export interface RequestDetail {
  requestId: string;
  status: RequestWorkflowStatus;
  outcomeStatus: OutcomeStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  evidenceReference: string | null;
  /** Latest operation, when one exists. Never a CBA payload. */
  operationId: string | null;
  externalReference: string | null;
}

/** The only request fields the queue exposes. No customer/account reference. */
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
}

export interface RequestQueueQuery {
  tenantId: string;
  limit: number;
  cursor?: RequestCursor | null;
  status?: RequestWorkflowStatus;
  requestType?: string;
  assigneeSubject?: string;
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

export function isRequestWorkflowStatus(value: string): value is RequestWorkflowStatus {
  return (REQUEST_WORKFLOW_STATUSES as readonly string[]).includes(value);
}
