// Request detail and queue API (ticket B04a.1).
//
// Grounded in the merged B04a contract:
//   GET /api/v1/operational-requests/{requestId}
//   GET /api/v1/tenants/{tenantId}/operational-requests
//
// This is the read-only half. Rejection, withdrawal, approval and creation are
// still deliberately unmounted: the mutation routes require a separate review
// and, for approval, the B15 operation lifecycle.
//
// The route depends on the RequestReadStore seam, not PostgreSQL, so the
// authorization and wire contract can be tested without a database. Both
// responses are explicit projections: a new database column does not become
// visible merely because it exists.

import type { Express, Request, RequestHandler } from "express";

import { branchAllowed, hasPermission } from "../auth/authorize.js";
import { principalOf, protect } from "../auth/middleware.js";
import type { Principal } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  REQUEST_ASSIGNEE_MAX_LENGTH,
  REQUEST_CUSTOMER_MAX_LENGTH,
  REQUEST_PAGE_LIMIT_DEFAULT,
  REQUEST_PAGE_LIMIT_MAX,
  REQUEST_TYPE_MAX_LENGTH,
  decodeRequestCursor,
  encodeRequestCursor,
  isOutcomeStatus,
  isRequestWorkflowStatus,
  type RequestCursor,
  type RequestDetail,
  type RequestQueueItem,
  type RequestQueueQuery,
  type RequestReadStore
} from "../domain/request-read.js";
import {
  branchScopeDeniedError,
  permissionDeniedError,
  requestNotFoundError,
  tenantContextRequiredError,
  validationError
} from "./errors.js";
import type { ErrorDetail } from "./errors.js";

export interface RequestRoutesOptions {
  verifier: TokenVerifier;
  store: RequestReadStore;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUERY_FIELDS = new Set([
  "status",
  "request_type",
  "assignee_subject",
  "outcome_status",
  "customer_reference",
  "limit",
  "cursor"
]);

function singleValue(
  source: Record<string, unknown>,
  name: string,
  details: ErrorDetail[]
): string | undefined {
  const raw = source[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") {
    details.push({ field: name, code: "invalid", message: `${name} must be supplied once, as a string.` });
    return undefined;
  }
  return raw;
}

function parseQueueQuery(req: Request): RequestQueueQuery | ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!QUERY_FIELDS.has(key)) {
      details.push({ field: key, code: "unknown_parameter", message: `${key} is not a supported query parameter.` });
    }
  }

  const tenantId = req.params.tenantId;
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) {
    details.push({ field: "tenantId", code: "invalid_format", message: "tenantId must be a UUID." });
  }

  const limitRaw = singleValue(source, "limit", details);
  let limit = REQUEST_PAGE_LIMIT_DEFAULT;
  if (limitRaw !== undefined) {
    if (!/^\d{1,4}$/.test(limitRaw)) {
      details.push({ field: "limit", code: "invalid", message: "limit must be an integer." });
    } else {
      limit = Number(limitRaw);
      if (limit < 1 || limit > REQUEST_PAGE_LIMIT_MAX) {
        details.push({
          field: "limit",
          code: "out_of_range",
          message: `limit must be between 1 and ${REQUEST_PAGE_LIMIT_MAX}.`
        });
      }
    }
  }

  const statusRaw = singleValue(source, "status", details);
  let status: RequestQueueQuery["status"];
  if (statusRaw !== undefined) {
    if (!isRequestWorkflowStatus(statusRaw)) {
      details.push({ field: "status", code: "not_allowed", message: "status is not a supported value." });
    } else {
      status = statusRaw;
    }
  }

  const requestType = singleValue(source, "request_type", details);
  if (
    requestType !== undefined &&
    (requestType === "" || requestType.length > REQUEST_TYPE_MAX_LENGTH)
  ) {
    details.push({
      field: "request_type",
      code: "invalid",
      message: `request_type must be 1-${REQUEST_TYPE_MAX_LENGTH} characters.`
    });
  }

  const assigneeSubject = singleValue(source, "assignee_subject", details);
  if (
    assigneeSubject !== undefined &&
    (assigneeSubject === "" || assigneeSubject.length > REQUEST_ASSIGNEE_MAX_LENGTH)
  ) {
    details.push({
      field: "assignee_subject",
      code: "invalid",
      message: `assignee_subject must be 1-${REQUEST_ASSIGNEE_MAX_LENGTH} characters.`
    });
  }

  const outcomeRaw = singleValue(source, "outcome_status", details);
  let outcomeStatus: RequestQueueQuery["outcomeStatus"];
  if (outcomeRaw !== undefined) {
    if (!isOutcomeStatus(outcomeRaw)) {
      details.push({ field: "outcome_status", code: "not_allowed", message: "outcome_status is not a supported value." });
    } else {
      outcomeStatus = outcomeRaw;
    }
  }

  const customerReference = singleValue(source, "customer_reference", details);
  if (
    customerReference !== undefined &&
    (customerReference === "" || customerReference.length > REQUEST_CUSTOMER_MAX_LENGTH)
  ) {
    details.push({
      field: "customer_reference",
      code: "invalid",
      message: `customer_reference must be 1-${REQUEST_CUSTOMER_MAX_LENGTH} characters.`
    });
  }

  const cursorRaw = singleValue(source, "cursor", details);
  let cursor: RequestCursor | null = null;
  if (cursorRaw !== undefined) {
    cursor = decodeRequestCursor(cursorRaw);
    if (cursor === null) {
      details.push({ field: "cursor", code: "invalid", message: "cursor is not a valid page cursor." });
    }
  }

  if (details.length > 0) return details;

  return {
    tenantId: tenantId as string,
    limit,
    cursor,
    ...(status === undefined ? {} : { status }),
    ...(requestType === undefined ? {} : { requestType }),
    ...(assigneeSubject === undefined ? {} : { assigneeSubject }),
    ...(outcomeStatus === undefined ? {} : { outcomeStatus }),
    ...(customerReference === undefined ? {} : { customerReference })
  };
}

function detailToWire(detail: RequestDetail, showCustomer: boolean): Record<string, unknown> {
  return {
    id: detail.requestId,
    request_type: detail.requestType,
    version: detail.version,
    maker: { subject: detail.makerSubject, display_name: detail.makerName },
    ...(showCustomer
      ? { customer_reference: detail.customerReference, command: detail.command }
      : {}),
    status: detail.status,
    outcome_status: detail.outcomeStatus,
    reason_code: detail.reasonCode,
    assignee_subject: detail.assigneeSubject,
    settled_by_staff: detail.settledByStaff,
    created_at: detail.createdAt,
    updated_at: detail.updatedAt,
    ...(detail.resolvedAt === null ? {} : { resolved_at: detail.resolvedAt }),
    ...(detail.evidenceReference === null ? {} : { evidence_reference: detail.evidenceReference }),
    ...(detail.operationId === null ? {} : { operation_id: detail.operationId }),
    ...(detail.externalReference === null ? {} : { external_reference: detail.externalReference })
  };
}

function queueItemToWire(item: RequestQueueItem, principal: Principal): Record<string, unknown> {
  const showCustomer =
    hasPermission(principal, "customer.read") &&
    (item.branchReference === null || branchAllowed(principal, item.branchReference));
  return {
    id: item.requestId,
    status: item.status,
    outcome_status: item.outcomeStatus,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    request_type: item.requestType,
    version: item.version,
    assignee_subject: item.assigneeSubject,
    sla_due_at: item.slaDueAt,
    maker: { subject: item.makerSubject, display_name: item.makerName },
    ...(showCustomer ? { customer_reference: item.customerReference, applicant_name: item.applicantName } : {})
  };
}

export function mountRequestRoutes(app: Express, options: RequestRoutesOptions): void {
  const { verifier, store, onAuthDenied } = options;

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const requestId = req.params.requestId;
      if (typeof requestId !== "string" || !UUID.test(requestId)) {
        next(
          validationError([
            { field: "requestId", code: "invalid_format", message: "requestId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("request route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const detail = await store.get(principal.tenantId, requestId);
      if (detail === null) {
        next(requestNotFoundError());
        return;
      }

      if (detail.branchReference !== null && !branchAllowed(principal, detail.branchReference)) {
        next(branchScopeDeniedError());
        return;
      }

      res.json(detailToWire(detail, hasPermission(principal, "customer.read")));
    })().catch(next);
  };

  const readQueue: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseQueueQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("request route reached without a principal");
      if (parsed.customerReference !== undefined) {
        // Matching on a customer reveals the customer, so it needs the same access.
        if (!hasPermission(principal, "customer.read")) {
          next(permissionDeniedError("customer.read"));
          return;
        }
        if (principal.branchIds.length > 0) parsed.branchReferences = principal.branchIds;
      }

      const page = await store.list(parsed);
      res.json({
        items: page.items.map((item) => queueItemToWire(item, principal)),
        next_cursor: page.nextCursor === null ? null : encodeRequestCursor(page.nextCursor)
      });
    })().catch(next);
  };

  app.get(
    "/api/v1/operational-requests/:requestId",
    ...protect(verifier, "request.view", { onDenied: onAuthDenied }),
    readOne
  );
  app.get(
    "/api/v1/tenants/:tenantId/operational-requests",
    ...protect(verifier, "request.view", { tenantParam: "tenantId", onDenied: onAuthDenied }),
    readQueue
  );
}
