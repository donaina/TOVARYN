// Authorized audit query (ticket B12).
//
// Grounded in docs/07-Database/11-Audit_Data_Model.md §43-§54,
// docs/03-Modules/Audit_and_Compliance_PRD.md BANKOS-AUD-130/131 and
// docs/06-API/04-Pagination_Filtering_and_Sorting.md.
//
// The route is mounted by `createApp` only when its dependencies are supplied,
// because there is no identity provider or database wiring in the API yet
// (B08b). Tests inject both; production wiring must supply the same contract.
//
// Three deliberate properties:
//
//   * Authorization happens before results (§2/§22). `protect` authenticates,
//     requires `audit.view`, and refuses a URL tenant that is not the caller's.
//   * The date range is always bounded and the page size is capped, so no query
//     can become an unbounded scan (§44).
//   * Reading audit evidence is itself evidence (§54). The self-audit is written
//     before the response, and a failure to write it fails the request: an
//     untraceable read of the audit trail is not returned as success.

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  AUDIT_PAGE_LIMIT_DEFAULT,
  AUDIT_PAGE_LIMIT_MAX,
  AUDIT_RANGE_DEFAULT_DAYS,
  AUDIT_RANGE_MAX_DAYS,
  actorTypeForIdentityKind,
  decodeAuditCursor,
  encodeAuditCursor,
  isAuditAction,
  isAuditOutcome,
  isAuditResourceType,
  isIsoTimestamp,
  isSafeAuditId,
  type AuditCursor,
  type AuditEventInput,
  type AuditEventRecord,
  type AuditOutcome,
  type AuditPage,
  type AuditQuery
} from "../domain/audit.js";
import { correlationIdOf, requestIdOf } from "./correlation.js";
import { validationError } from "./errors.js";
import type { ErrorDetail } from "./errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Query capabilities are explicit (docs/06-API/04 API-QUERY-PRN-002). */
const QUERY_FIELDS = new Set([
  "limit",
  "cursor",
  "occurred_from",
  "occurred_to",
  "action",
  "actor_id",
  "resource_type",
  "resource_id",
  "outcome",
  "correlation_id"
]);

export interface AuditRoutesOptions {
  verifier: TokenVerifier;
  query: (_query: AuditQuery) => Promise<AuditPage>;
  /** Standalone append used for the §54 self-audit. */
  record: (_input: AuditEventInput) => Promise<unknown>;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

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

interface ParsedQuery {
  query: AuditQuery;
  filters: Record<string, string>;
}

function parseAuditQuery(req: Request): ParsedQuery | ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!QUERY_FIELDS.has(key)) {
      details.push({ field: key, code: "unknown_parameter", message: `${key} is not a supported query parameter.` });
    }
  }

  const tenantId = req.params.tenantId;
  if (typeof tenantId !== "string" || tenantId === "") {
    details.push({ field: "tenantId", code: "required", message: "tenantId is required." });
  }

  const limitRaw = singleValue(source, "limit", details);
  let limit = AUDIT_PAGE_LIMIT_DEFAULT;
  if (limitRaw !== undefined) {
    if (!/^\d{1,4}$/.test(limitRaw)) {
      details.push({ field: "limit", code: "invalid", message: "limit must be an integer." });
    } else {
      limit = Number(limitRaw);
      if (limit < 1 || limit > AUDIT_PAGE_LIMIT_MAX) {
        details.push({
          field: "limit",
          code: "out_of_range",
          message: `limit must be between 1 and ${AUDIT_PAGE_LIMIT_MAX}.`
        });
      }
    }
  }

  const now = new Date();
  const fromRaw = singleValue(source, "occurred_from", details);
  const toRaw = singleValue(source, "occurred_to", details);

  let occurredTo = now;
  if (toRaw !== undefined) {
    if (!isIsoTimestamp(toRaw)) {
      details.push({
        field: "occurred_to",
        code: "invalid_format",
        message: "occurred_to must be an ISO-8601 UTC timestamp."
      });
    } else {
      occurredTo = new Date(toRaw);
    }
  }

  let occurredFrom = new Date(occurredTo.getTime() - AUDIT_RANGE_DEFAULT_DAYS * DAY_MS);
  if (fromRaw !== undefined) {
    if (!isIsoTimestamp(fromRaw)) {
      details.push({
        field: "occurred_from",
        code: "invalid_format",
        message: "occurred_from must be an ISO-8601 UTC timestamp."
      });
    } else {
      occurredFrom = new Date(fromRaw);
    }
  }

  if (occurredFrom >= occurredTo) {
    details.push({
      field: "occurred_from",
      code: "invalid_range",
      message: "occurred_from must be earlier than occurred_to."
    });
  } else if (occurredTo.getTime() - occurredFrom.getTime() > AUDIT_RANGE_MAX_DAYS * DAY_MS) {
    details.push({
      field: "occurred_from",
      code: "range_too_large",
      message: `The requested range must not exceed ${AUDIT_RANGE_MAX_DAYS} days.`
    });
  }

  const action = singleValue(source, "action", details);
  if (action !== undefined && !isAuditAction(action)) {
    details.push({
      field: "action",
      code: "invalid_format",
      message: "action must be a lowercase dotted verb such as case.created."
    });
  }

  const actorId = singleValue(source, "actor_id", details);
  if (actorId !== undefined && (actorId === "" || actorId.length > 200)) {
    details.push({ field: "actor_id", code: "invalid", message: "actor_id must be 1-200 characters." });
  }

  const resourceType = singleValue(source, "resource_type", details);
  if (resourceType !== undefined && !isAuditResourceType(resourceType)) {
    details.push({
      field: "resource_type",
      code: "invalid_format",
      message: "resource_type must be an uppercase type such as CASE."
    });
  }

  const resourceId = singleValue(source, "resource_id", details);
  if (resourceId !== undefined && (resourceId === "" || resourceId.length > 200)) {
    details.push({ field: "resource_id", code: "invalid", message: "resource_id must be 1-200 characters." });
  }
  if (resourceId !== undefined && resourceType === undefined) {
    // An id without its type cannot use the documented resource index and is
    // ambiguous across resource types.
    details.push({
      field: "resource_type",
      code: "required",
      message: "resource_type is required when resource_id is supplied."
    });
  }

  const outcomeRaw = singleValue(source, "outcome", details);
  let outcome: AuditOutcome | undefined;
  if (outcomeRaw !== undefined) {
    if (!isAuditOutcome(outcomeRaw)) {
      details.push({ field: "outcome", code: "not_allowed", message: "outcome is not a supported value." });
    } else {
      outcome = outcomeRaw;
    }
  }

  const correlationId = singleValue(source, "correlation_id", details);
  if (correlationId !== undefined && !isSafeAuditId(correlationId)) {
    details.push({
      field: "correlation_id",
      code: "invalid_format",
      message: "correlation_id has an invalid format."
    });
  }

  const cursorRaw = singleValue(source, "cursor", details);
  let cursor: AuditCursor | null = null;
  if (cursorRaw !== undefined) {
    cursor = decodeAuditCursor(cursorRaw);
    if (cursor === null) {
      details.push({ field: "cursor", code: "invalid", message: "cursor is not a valid page cursor." });
    }
  }

  if (details.length > 0) return details;

  return {
    query: {
      tenantId: tenantId as string,
      occurredFrom,
      occurredTo,
      limit,
      cursor,
      ...(action === undefined ? {} : { action }),
      ...(actorId === undefined ? {} : { actorId }),
      ...(resourceType === undefined ? {} : { resourceType }),
      ...(resourceId === undefined ? {} : { resourceId }),
      ...(outcome === undefined ? {} : { outcome }),
      ...(correlationId === undefined ? {} : { correlationId })
    },
    filters: {
      ...(action === undefined ? {} : { action }),
      ...(actorId === undefined ? {} : { actor_id: actorId }),
      ...(resourceType === undefined ? {} : { resource_type: resourceType }),
      ...(resourceId === undefined ? {} : { resource_id: resourceId }),
      ...(outcome === undefined ? {} : { outcome }),
      ...(correlationId === undefined ? {} : { correlation_id: correlationId })
    }
  };
}

/** Map the stored record to the wire contract (snake_case, §14). */
function toWire(event: AuditEventRecord): Record<string, unknown> {
  return {
    id: event.id,
    scope: event.scope,
    tenant_id: event.tenantId,
    event_type: event.eventType,
    action: event.action,
    outcome: event.outcome,
    actor: {
      type: event.actor.type,
      id: event.actor.id,
      effective_id: event.actor.effectiveId
    },
    resource_type: event.resourceType,
    resource_id: event.resourceId,
    correlation_id: event.correlationId,
    request_id: event.requestId,
    source_module: event.sourceModule,
    channel: event.channel,
    reason: event.reason,
    workflow_instance_id: event.workflowInstanceId,
    before_state: event.beforeState,
    after_state: event.afterState,
    metadata: event.metadata,
    occurred_at: event.occurredAt,
    recorded_at: event.recordedAt
  };
}

export function mountAuditRoutes(app: Express, options: AuditRoutesOptions): void {
  const handler: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseAuditQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const principal = principalOf(res);
      if (principal === null) {
        // Unreachable after `protect`; kept so the handler never assumes it.
        throw new Error("audit route reached without a principal");
      }

      const page = await options.query(parsed.query);

      // §54 self-audit. Written before the response: if evidence of the access
      // cannot be recorded, the access is not reported as successful.
      await options.record({
        scope: "TENANT",
        tenantId: parsed.query.tenantId,
        eventType: "DATA_ACCESS",
        action: "audit.queried",
        outcome: "SUCCEEDED",
        actor: {
          type: actorTypeForIdentityKind(principal.kind),
          id: principal.subject
        },
        resourceType: "AUDIT_LOG",
        resourceId: parsed.query.tenantId,
        sourceModule: "tovaryn-api",
        correlationId: correlationIdOf(res),
        requestId: requestIdOf(res),
        metadata: {
          filters: parsed.filters,
          occurred_from: parsed.query.occurredFrom.toISOString(),
          occurred_to: parsed.query.occurredTo.toISOString(),
          result_count: page.events.length
        }
      });

      // Echo the effective query context (docs/06-API/04 §54, §55). An empty
      // `data` array and an empty window are very different facts, and a client
      // that cannot see the window it actually received may read one as the
      // other. For evidence this is report-like, which is the case §55 names as
      // justifying a filter echo.
      res.json({
        data: page.events.map(toWire),
        page: {
          limit: parsed.query.limit,
          occurred_from: parsed.query.occurredFrom.toISOString(),
          occurred_to: parsed.query.occurredTo.toISOString(),
          filters: parsed.filters,
          next_cursor: page.nextCursor === null ? null : encodeAuditCursor(page.nextCursor),
          has_more: page.nextCursor !== null
        }
      });
    })().catch(next);
  };

  app.get(
    "/api/v1/tenants/:tenantId/audit-events",
    ...protect(options.verifier, "audit.view", { tenantParam: "tenantId", onDenied: options.onAuthDenied }),
    handler
  );
}
