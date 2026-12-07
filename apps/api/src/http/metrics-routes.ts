// Metrics API (ticket B28).
//
// Grounded in docs/03-Modules/Observability_and_Monitoring_PRD.md:
//   BANKOS-OBS-120 — service metrics; BANKOS-OBS-160 — dependency health.
//
// Returns an internal, tenant-scoped, staff-authorized metrics view. Read-only
// projection: no state is mutated, no CBA is called, and no production customer
// data appears in metrics.
//
// Authorized with `metrics.view`; the tenant comes from the URL path and is
// re-checked by `protect`. The auth-denial counter is shared with the middleware
// (see `AuthDenialCounter` and `protect`'s `onDenied` hook) so denials on any
// protected route are observable here.
//
// Mounted only when a verifier and a database pool are supplied, the same honest
// default as the other routes: without them the route cannot authorize or
// aggregate. The core-banking dependency probe and the denial counter are
// optional; when absent the view reports no probe and zero denials.

import type { Express, Request, RequestHandler } from "express";
import type { Pool } from "pg";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import { collectDatabaseMetrics } from "../persistence/metrics-store.js";
import type { AuthDenialCounter, CbaHealthMetric, MetricsView } from "../domain/metrics.js";
import { validationError } from "./errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUERY_FIELDS = new Set<string>([]);

function parseMetricsQuery(req: Request): { limit?: number } | { field: string; code: string; message: string }[] {
  const details: { field: string; code: string; message: string }[] = [];
  const source = req.query as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (!QUERY_FIELDS.has(key)) {
      details.push({ field: key, code: "unknown_parameter", message: `${key} is not a supported query parameter.` });
    }
  }

  if (details.length > 0) return details;
  return {};
}

export interface MetricsRoutesOptions {
  verifier: TokenVerifier;
  pool: Pool;
  /** Optional core-banking dependency health probe. Omitted = not configured. */
  cbaHealth?: () => Promise<CbaHealthMetric>;
  /** Optional shared authorization-denial counter. Omitted = zero denials. */
  authDenials?: AuthDenialCounter;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

export function mountMetricsRoutes(app: Express, options: MetricsRoutesOptions): void {
  const { verifier, pool, cbaHealth, authDenials } = options;

  const readMetrics: RequestHandler = (req, res, next) => {
    void (async () => {
      const tenantId = req.params.tenantId;
      if (typeof tenantId !== "string" || !UUID.test(tenantId)) {
        next(validationError([{ field: "tenantId", code: "invalid_format", message: "tenantId must be a UUID." }]));
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("metrics route reached without a principal");
      if (principal.tenantId === null) {
        next(validationError([{ field: "tenantId", code: "required", message: "A tenant context is required." }]));
        return;
      }

      const parsed = parseMetricsQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const [databaseMetrics, health] = await Promise.all([
        collectDatabaseMetrics(pool, tenantId),
        cbaHealth === undefined ? Promise.resolve({ status: "OK" as const, probes: [] }) : cbaHealth()
      ]);

      const recordedAt = new Date().toISOString();

      const view: MetricsView = {
        tenantId,
        recordedAt,
        outboxBacklog: databaseMetrics.outboxBacklog,
        unknownOutcomes: databaseMetrics.unknownOutcomes,
        failures: databaseMetrics.failures,
        authDenials: authDenials === undefined ? { count: 0, byReason: {} } : authDenials.getSnapshot(),
        cbaHealth: health
      };

      res.json({
        tenant_id: view.tenantId,
        recorded_at: view.recordedAt,
        outbox_backlog: {
          pending: view.outboxBacklog.pending,
          claimed: view.outboxBacklog.claimed,
          failed: view.outboxBacklog.failed,
          oldest_pending_age_seconds: view.outboxBacklog.oldestPendingAgeSeconds
        },
        unknown_outcomes: {
          count: view.unknownOutcomes.count,
          oldest_unknown_age_seconds: view.unknownOutcomes.oldestUnknownAgeSeconds
        },
        failures: {
          failed_attempts: view.failures.failedAttempts,
          failed_receipts: view.failures.failedReceipts,
          failed_outbox_events: view.failures.failedOutboxEvents
        },
        auth_denials: {
          count: view.authDenials.count,
          by_reason: view.authDenials.byReason
        },
        core_banking_health: {
          status: view.cbaHealth.status,
          probes: view.cbaHealth.probes
        }
      });
    })().catch(next);
  };

  app.get(
    "/api/v1/tenants/:tenantId/metrics",
    ...protect(verifier, "metrics.view", { tenantParam: "tenantId" }),
    readMetrics
  );
}
