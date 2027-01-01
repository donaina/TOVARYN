// TOVARYN API skeleton (ticket B07).
//
// Assembled here so it can be constructed and exercised in tests without
// binding a port. Responsibilities: request/correlation ids, body limits,
// structured redacted access logs, health/readiness, and the standard error
// envelope for every failure path.
//
// No database, identity provider or CBA is required, and none is contacted.
// The generated-contract check is deferred to B04a.

import express from "express";
import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import type { CbaAdapter } from "@tovaryn/contracts";
import { mountAuditRoutes } from "./http/audit-routes.js";
import type { AuditRoutesOptions } from "./http/audit-routes.js";
import { mountCaseRoutes } from "./http/case-routes.js";
import type { CaseRoutesOptions } from "./http/case-routes.js";
import { mountDashboardRoutes } from "./http/dashboard-routes.js";
import type { DashboardRoutesOptions } from "./http/dashboard-routes.js";
import { mountDocumentRoutes } from "./http/document-routes.js";
import type { DocumentRoutesOptions } from "./http/document-routes.js";
import { mountCustomerRoutes } from "./http/customer-routes.js";
import type { CustomerRoutesOptions } from "./http/customer-routes.js";
import { mountCrmRoutes } from "./http/crm-routes.js";
import type { CrmRoutesOptions } from "./http/crm-routes.js";
import { mountStaffRoutes } from "./http/staff-routes.js";
import type { StaffRoutesOptions } from "./http/staff-routes.js";
import { mountSavingsProductRoutes } from "./http/savings-product-routes.js";
import type { SavingsProductRoutesOptions } from "./http/savings-product-routes.js";
import { mountCaseListRoutes, mountReferenceRoutes, mountRequestReasonRoutes } from "./http/reference-routes.js";
import type { CaseListRoutesOptions, ReferenceRoutesOptions, RequestReasonRoutesOptions } from "./http/reference-routes.js";
import { mountNotificationRoutes } from "./http/notification-routes.js";
import type { NotificationRoutesOptions } from "./http/notification-routes.js";
import { mountRequestRoutes } from "./http/request-routes.js";
import type { RequestRoutesOptions } from "./http/request-routes.js";
import { mountRequestCommandRoutes } from "./http/request-command-routes.js";
import type { RequestCommandRoutesOptions } from "./http/request-command-routes.js";
import { mountOnboardingCommandRoutes } from "./http/onboarding-command-routes.js";
import type { OnboardingCommandRoutesOptions } from "./http/onboarding-command-routes.js";
import { mountSavingsCommandRoutes } from "./http/savings-command-routes.js";
import type { SavingsCommandRoutesOptions } from "./http/savings-command-routes.js";
import { mountOperationRoutes } from "./http/operation-routes.js";
import type { OperationRoutesOptions } from "./http/operation-routes.js";
import { mountOperationResolutionRoutes } from "./http/operation-resolution-routes.js";
import type { OperationResolutionRoutesOptions } from "./http/operation-resolution-routes.js";
import { mountMetricsRoutes } from "./http/metrics-routes.js";
import type { MetricsRoutesOptions } from "./http/metrics-routes.js";
import { AuthDenialCounter } from "./domain/metrics.js";
import { correlationIdOf, requestContext, requestIdOf } from "./http/correlation.js";
import { normalizeError, notFoundError, toEnvelope } from "./http/errors.js";
import { createLogger } from "./http/logging.js";
import type { Logger } from "./http/logging.js";

const BODY_LIMIT = "64kb";
const COMPONENT = "tovaryn-api";

export interface ReadinessState {
  ready: boolean;
  reason?: string;
}

export interface AppOptions {
  logger?: Logger;
  readiness?: () => ReadinessState | Promise<ReadinessState>;
  /**
   * Issue #6. Injected vendor-neutral CBA adapter.
   * Observed for dependency health in `/health/ready`.
   */
  cbaAdapter?: CbaAdapter;
  /**
   * B12. The audit query route is mounted only when a verifier and an audit
   * store are supplied. There is no identity provider or database wiring in the
   * API yet (B08b), so leaving this out is the honest default rather than a
   * route that cannot authorize or persist.
   */
  audit?: AuditRoutesOptions;
  /**
   * B25a. The case routes are mounted only when a case service is supplied — the
   * same honest default as `audit`: without an identity provider and a database
   * (B08b) a mounted route could neither authorize nor persist.
   */
  cases?: CaseRoutesOptions;
  /**
   * B26. The dashboard counts route is mounted only when a case service is
   * supplied, for the same reason: without an identity provider and a database
   * (B08b) a mounted route could neither authorize nor aggregate.
   */
  dashboard?: DashboardRoutesOptions;
  /**
   * B10. The customer read routes are mounted only when a CBA adapter is
   * supplied. Without B08b there is no identity provider, so the routes cannot
   * authorize; leaving them unmounted is the honest default.
   */
  customers?: CustomerRoutesOptions;
  /** W5. What the institution records about a customer. Needs a database and a CBA adapter. */
  crm?: CrmRoutesOptions;
  /** W4.1. Documents, mounted only when TOVARYN_DOCUMENTS=on. */
  documents?: DocumentRoutesOptions;
  /** Issue #179. The signed-in person and the staff directory. */
  staff?: StaffRoutesOptions;
  /**
   * Issue #141. Savings product catalogue reads, mounted only with a CBA adapter.
   */
  savingsProducts?: SavingsProductRoutesOptions;
  /** Issue #185. Offices and legal forms, mounted only with a CBA adapter. */
  reference?: ReferenceRoutesOptions;
  /** Issue #185. The institution's own reasons for a request. */
  requestReasons?: RequestReasonRoutesOptions;
  /** W5.1. The institution's own case types and branches. */
  caseLists?: CaseListRoutesOptions;
  /**
   * B27a. The notification routes are mounted only when a notification service
   * is supplied, for the same reason as audit and cases: without an identity
   * provider and a database (B08b) a mounted route could neither authorize nor
   * persist.
   */
  notifications?: NotificationRoutesOptions;
  /**
   * B04a.1. The read-only request detail and queue routes are mounted only when
   * a read store is supplied. No mutation route is mounted by this option.
   */
  requests?: RequestRoutesOptions;
  /**
   * B04a.2. Maker withdrawal is mounted only when a command service is supplied.
   * Rejection and approval remain unmounted.
   */
  requestCommands?: RequestCommandRoutesOptions;
  /**
   * B19. Onboarding command routes (create/approve/reject/assign/withdraw).
   * Mounted only when a command service is supplied.
   */
  onboardingCommands?: OnboardingCommandRoutesOptions;
  /**
   * B22. Savings application command routes (create/approve/reject/assign/withdraw).
   * Mounted only when a command service is supplied.
   */
  savingsCommands?: SavingsCommandRoutesOptions;
  /**
   * Read-only operation status route (GET /api/v1/operations/{operationId}).
   */
  operations?: OperationRoutesOptions;
  /**
   * B17. Operator enquiry and resolution of operations stuck in UNKNOWN status.
   * Mounted only when a verifier and a pool-backed resolution service are
   * supplied; without them the route cannot authorize or persist.
   */
  operationResolution?: OperationResolutionRoutesOptions;
  /**
   * B28. The internal metrics view is mounted only when a verifier and a
   * database pool are supplied. It is read-only: tenant-scoped, authorized with
   * `metrics.view`, and calls neither the CBA nor any external provider.
   */
  metrics?: MetricsRoutesOptions;
}

/** Exported so route modules and tests can build apps with the same envelope. */
export function errorHandler(logger: Logger): (_err: unknown, _req: Request, _res: Response, _next: NextFunction) => void {
  return (err, _req, res, _next) => {
    const apiError = normalizeError(err);
    if (apiError.category === "internal_error") {
      logger.error("request_failed", {
        code: apiError.code,
        correlation_id: correlationIdOf(res),
        request_id: requestIdOf(res)
      });
    }
    res.status(apiError.status).json(toEnvelope(apiError, correlationIdOf(res)));
  };
}

export function createApp(options: AppOptions = {}): Express {
  const logger = options.logger ?? createLogger();
  const readiness =
    options.readiness ?? ((): ReadinessState => ({ ready: false, reason: "database and identity are not configured" }));

  const app = express();
  app.disable("x-powered-by");
  app.locals.cbaAdapter = options.cbaAdapter;
  app.use(requestContext);
  app.use(express.json({ limit: BODY_LIMIT }));

  // Shared authorization-denial counter, wired into every protected route and
  // reported by the metrics view (B28).
  const authDenials = new AuthDenialCounter();
  const onAuthDenied = authDenials.increment.bind(authDenials);

  const accessLog: RequestHandler = (req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      logger.info("http_request", {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Date.now() - startedAt,
        correlation_id: correlationIdOf(res),
        request_id: requestIdOf(res)
      });
    });
    next();
  };
  app.use(accessLog);

  app.get("/health/live", (_req, res) => {
    res.json({ status: "up", component: COMPONENT });
  });

  app.get("/health/ready", async (_req, res, next) => {
    try {
      const state = await readiness();
      if (!state.ready) {
        res.status(503).json({ status: "not-ready", reason: state.reason ?? "dependencies are not ready" });
        return;
      }
      if (options.cbaAdapter !== undefined) {
        const cbaHealth = await options.cbaAdapter.health();
        if (cbaHealth.status === "down") {
          res.status(503).json({ status: "not-ready", reason: "core banking dependency is down" });
          return;
        }
        if (cbaHealth.status === "unconfigured") {
          res.status(503).json({ status: "not-ready", reason: "core banking dependency is unconfigured" });
          return;
        }
      }
      res.json({ status: "ready", component: COMPONENT });
    } catch (err) {
      next(err);
    }
  });

  if (options.audit !== undefined) {
    mountAuditRoutes(app, { ...options.audit, onAuthDenied });
  }

  if (options.cases !== undefined) {
    mountCaseRoutes(app, { ...options.cases, onAuthDenied });
  }

  if (options.dashboard !== undefined) {
    mountDashboardRoutes(app, { ...options.dashboard, onAuthDenied });
  }

  if (options.customers !== undefined) {
    mountCustomerRoutes(app, { ...options.customers, onAuthDenied });
  }

  if (options.crm !== undefined) {
    mountCrmRoutes(app, { ...options.crm, onAuthDenied });
  }

  if (options.documents !== undefined) {
    mountDocumentRoutes(app, { logger, ...options.documents, onAuthDenied });
  }

  if (options.staff !== undefined) {
    mountStaffRoutes(app, { ...options.staff, onAuthDenied });
  }

  if (options.savingsProducts !== undefined) {
    mountSavingsProductRoutes(app, { ...options.savingsProducts, onAuthDenied });
  }

  if (options.reference !== undefined) {
    mountReferenceRoutes(app, { ...options.reference, onAuthDenied });
  }

  if (options.requestReasons !== undefined) {
    mountRequestReasonRoutes(app, { ...options.requestReasons, onAuthDenied });
  }

  if (options.caseLists !== undefined) {
    mountCaseListRoutes(app, { ...options.caseLists, onAuthDenied });
  }

  if (options.notifications !== undefined) {
    mountNotificationRoutes(app, { ...options.notifications, onAuthDenied });
  }

  if (options.requests !== undefined) {
    mountRequestRoutes(app, { ...options.requests, onAuthDenied });
  }

  if (options.requestCommands !== undefined) {
    mountRequestCommandRoutes(app, { ...options.requestCommands, onAuthDenied });
  }

  if (options.onboardingCommands !== undefined) {
    mountOnboardingCommandRoutes(app, { ...options.onboardingCommands, onAuthDenied });
  }

  if (options.savingsCommands !== undefined) {
    mountSavingsCommandRoutes(app, { ...options.savingsCommands, onAuthDenied });
  }

  if (options.operations !== undefined) {
    mountOperationRoutes(app, { ...options.operations, onAuthDenied });
  }

  if (options.operationResolution !== undefined) {
    mountOperationResolutionRoutes(app, { ...options.operationResolution, onAuthDenied });
  }

  if (options.metrics !== undefined) {
    mountMetricsRoutes(app, { ...options.metrics, onAuthDenied, authDenials: options.metrics.authDenials ?? authDenials });
  }

  app.use((_req, _res, next) => {
    next(notFoundError());
  });

  app.use(errorHandler(logger));

  return app;
}
