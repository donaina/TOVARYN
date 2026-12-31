// Dashboard counts API (ticket B26).
//
// Grounded in docs/06-API/16-Case_Management.md (case wire format including
// `status`, `sla_state` and `age_ms`) and docs/03-Modules/Case_and_Complaint_Management_PRD.md
// §29 (case backlog, unassigned-case count, core queues observable).
//
// Returns aggregated, tenant-scoped counts for the operations dashboard:
// cases by status, cases by SLA state, cases by age bucket. Counts are
// computed server-side from the case list so they agree with the underlying
// rows.
//
// Authorized with `case.view`; the tenant comes from the URL path and is
// re-checked by `protect`. Read-only projection — no state is mutated.
//
// The route is mounted by `createApp` only when a `dashboard` option is
// supplied, the same honest default as the case and audit routes: without an
// identity provider and a database (B08b) a mounted route could neither
// authorize nor aggregate.

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { CaseService, CaseView } from "../domain/case.js";
import { caseAgeMs, caseSlaState } from "../domain/case.js";
import type { RequestReadStore } from "../domain/request-read.js";
import { REQUEST_PAGE_LIMIT_MAX } from "../domain/request-read.js";
import { REQUEST_WORKFLOW_STATUSES } from "../domain/request-workflow.js";
import { validationError } from "./errors.js";
import type { ErrorDetail } from "./errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUERY_FIELDS = new Set(["limit", "cursor"]);

const MS_PER_DAY = 24 * 3_600_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

const CASE_STATUSES = [
  "NEW",
  "ASSIGNED",
  "IN_PROGRESS",
  "PENDING_EXTERNAL_INPUT",
  "RESOLVED",
  "CLOSED"
] as const;

const SLA_STATES = ["ON_TRACK", "BREACHED", "COMPLETED"] as const;

const AGE_BUCKETS = ["0_24h", "1_7d", "7d_plus"] as const;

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

interface ParsedCountsQuery {
  limit: number;
}

function parseCountsQuery(req: Request): ParsedCountsQuery | ErrorDetail[] {
  const details: ErrorDetail[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!QUERY_FIELDS.has(key)) {
      details.push({ field: key, code: "unknown_parameter", message: `${key} is not a supported query parameter.` });
    }
  }

  const limitRaw = singleValue(source, "limit", details);
  let limit = 200;
  if (limitRaw !== undefined) {
    if (!/^\d{1,4}$/.test(limitRaw)) {
      details.push({ field: "limit", code: "invalid", message: "limit must be an integer." });
    } else {
      limit = Number(limitRaw);
      if (limit < 1 || limit > 200) {
        details.push({ field: "limit", code: "out_of_range", message: "limit must be between 1 and 200." });
      }
    }
  }

  if (details.length > 0) return details;
  return { limit };
}

function ageBucket(ageMs: number): (typeof AGE_BUCKETS)[number] {
  if (ageMs < MS_PER_DAY) return "0_24h";
  if (ageMs < MS_PER_WEEK) return "1_7d";
  return "7d_plus";
}

function zeroRecord<T extends string>(keys: readonly T[]): Record<T, number> {
  const record: Record<T, number> = {} as Record<T, number>;
  for (const key of keys) record[key] = 0;
  return record;
}

export interface DashboardRoutesOptions {
  verifier: TokenVerifier;
  caseService: CaseService;
  requestReadStore?: RequestReadStore;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

export function mountDashboardRoutes(app: Express, options: DashboardRoutesOptions): void {
  const { verifier, caseService, requestReadStore, onAuthDenied } = options;

  const readCounts: RequestHandler = (req, res, next) => {
    void (async () => {
      const tenantId = req.params.tenantId;
      if (typeof tenantId !== "string" || !UUID.test(tenantId)) {
        next(validationError([{ field: "tenantId", code: "invalid_format", message: "tenantId must be a UUID." }]));
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("dashboard route reached without a principal");
      if (principal.tenantId === null) {
        next(validationError([{ field: "tenantId", code: "required", message: "A tenant context is required." }]));
        return;
      }

      const parsed = parseCountsQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const now = new Date().toISOString();

      // Fetch all cases for the tenant, paging through the full list.
      const cases: CaseView[] = [];
      let cursor: { openedAt: string; id: string } | null = null;
      let hasMore = true;
      while (hasMore) {
        const page = await caseService.list(principal, {
          tenantId,
          limit: parsed.limit,
          cursor: cursor as { openedAt: string; id: string } | null
        });
        cases.push(...page.cases);
        cursor = page.nextCursor as { openedAt: string; id: string } | null;
        hasMore = page.nextCursor !== null;
      }

      const byStatus = zeroRecord(CASE_STATUSES);
      const bySlaState = zeroRecord([...SLA_STATES, "null"]);
      const byAgeBucket = zeroRecord(AGE_BUCKETS);

      for (const view of cases) {
        const s = view.state;
        byStatus[s.status as (typeof CASE_STATUSES)[number]] += 1;

        const sla = caseSlaState(s, now);
        if (sla === null) {
          bySlaState["null"] += 1;
        } else {
          bySlaState[sla] += 1;
        }

        const age = caseAgeMs(s, now);
        byAgeBucket[ageBucket(age)] += 1;
      }

      // Operational-request counts by status, paged through the full queue.
      const requestStatuses = REQUEST_WORKFLOW_STATUSES;
      const byRequestStatus = zeroRecord(requestStatuses);
      if (requestReadStore !== undefined) {
        let reqCursor: { createdAt: string; id: string } | null = null;
        let reqHasMore = true;
        while (reqHasMore) {
          const reqPage = await requestReadStore.list({
            tenantId,
            // The request store pages at most REQUEST_PAGE_LIMIT_MAX rows; the
            // dashboard's default of 200 made it throw (500) once wired to the
            // real store (issue #140).
            limit: Math.min(parsed.limit, REQUEST_PAGE_LIMIT_MAX),
            cursor: reqCursor as { createdAt: string; id: string } | null
          });
          for (const item of reqPage.items) {
            byRequestStatus[item.status as (typeof requestStatuses)[number]] += 1;
          }
          reqCursor = reqPage.nextCursor as { createdAt: string; id: string } | null;
          reqHasMore = reqPage.nextCursor !== null;
        }
      }

      const requestTotal = Object.values(byRequestStatus).reduce((sum, n) => sum + n, 0);

      res.json({
        tenant_id: tenantId,
        computed_at: now,
        cases: {
          total: cases.length,
          by_status: byStatus,
          by_sla_state: bySlaState,
          by_age_bucket: byAgeBucket
        },
        operational_requests: {
          total: requestTotal,
          by_status: byRequestStatus
        }
      });
    })().catch(next);
  };

  app.get(
    "/api/v1/tenants/:tenantId/dashboard/counts",
    ...protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied }),
    readCounts
  );
}
