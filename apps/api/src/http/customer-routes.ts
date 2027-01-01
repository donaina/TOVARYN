// Customer read API (ticket B10).
//
// Grounded in the MVP OpenAPI contract:
//   GET /api/v1/customers
//   GET /api/v1/customers/{customerId}
//   GET /api/v1/customers/{customerId}/accounts
//
// All routes are read-only and backed by the CBA adapter (B09). Tenant context
// is derived from the authenticated principal; no direct CBA calls from the
// browser. Masked account numbers and source attribution come from the adapter.

import type { Express, Request, RequestHandler } from "express";

import { authenticate, principalOf, protect } from "../auth/middleware.js";
import { authorize } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { CbaAdapter } from "@tovaryn/contracts";
import {
  customerSearchPageToResult,
  customerSummaryToWire,
  customerDetailToWire,
  accountSummaryToWire
} from "../domain/customer.js";
import { actorTypeForIdentityKind, type AuditEventInput, type AuditOutcome } from "../domain/audit.js";
import { CUSTOMER_NUMBER } from "../domain/crm.js";
import { correlationIdOf } from "./correlation.js";
import {
  ApiError,
  dependencyFailureError,
  internalError,
  notFoundError,
  permissionDeniedError,
  tenantContextRequiredError,
  unauthorizedError,
  validationError
} from "./errors.js";

export interface CustomerRoutesOptions {
  verifier: TokenVerifier;
  cbaAdapter: CbaAdapter;
  /**
   * Puts on record who opened a customer, before they are shown. Without a database
   * there is nowhere to record it, so no customer can be opened.
   */
  record?: (_event: AuditEventInput) => Promise<unknown>;
  /** Refreshes TOVARYN's copy of the name of a customer it has a record of (W5, CRM step 2). */
  keepName?: (_tenantId: string, _customerId: string, _seen: { name: string; asOf: string }) => Promise<void>;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const SEARCH_LIMIT_DEFAULT = 20;
const SEARCH_LIMIT_MAX = 100;

function parseSearchQuery(
  req: Request
): { q: string; limit: number; cursor: string | null } | undefined {
  const source = req.query as Record<string, unknown>;
  const qRaw = source.q;
  if (typeof qRaw !== "string" || qRaw === "") {
    return undefined;
  }

  let limit = SEARCH_LIMIT_DEFAULT;
  const limitRaw = source.limit;
  if (limitRaw !== undefined) {
    if (typeof limitRaw !== "string" || !/^\d{1,4}$/.test(limitRaw)) {
      return undefined;
    }
    limit = Number(limitRaw);
    if (limit < 1 || limit > SEARCH_LIMIT_MAX) {
      return undefined;
    }
  }

  const cursorRaw = source.cursor;
  let cursor: string | null = null;
  if (cursorRaw !== undefined) {
    if (typeof cursorRaw !== "string") {
      return undefined;
    }
    cursor = cursorRaw;
  }

  return { q: qRaw, limit, cursor };
}

/**
 * Map a CBA adapter error to a standard TOVARYN ApiError.
 *
 * The adapter error `type` is a neutral classification (B09). We map it onto
 * the documented BANKOS_* codes without leaking vendor specifics.
 */
export function cbaAdapterErrorToApiError(error: unknown): ApiError {
  const err = error as {
    type?: string;
    status?: number;
    code?: string;
    message?: string;
  };
  switch (err.type) {
    case "validation":
      return validationError([
        {
          field: "q",
          code: "invalid",
          message: err.message ?? "The request contains invalid fields."
        }
      ]);
    case "authentication":
      return unauthorizedError();
    case "authorization":
      return permissionDeniedError();
    case "not_found":
      return notFoundError();
    case "conflict":
      return new ApiError(
        "BANKOS_RESOURCE_VERSION_CONFLICT",
        "conflict",
        409,
        err.message ?? "The resource version conflicts with the current state."
      );
    case "rate_limited":
      return new ApiError(
        "BANKOS_RATE_LIMITED",
        "rate_limited",
        429,
        err.message ?? "Too many requests."
      );
    case "transport_error":
    case "server_error":
      return dependencyFailureError();
    default:
      return internalError();
  }
}

export function handleCbaError(error: unknown, next: (_err: unknown) => void): void {
  if (error instanceof ApiError) {
    next(error);
    return;
  }
  next(cbaAdapterErrorToApiError(error));
}

export function mountCustomerRoutes(app: Express, options: CustomerRoutesOptions): void {
  const { verifier, cbaAdapter, onAuthDenied } = options;

  const searchCustomers: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseSearchQuery(req);
      if (parsed === undefined) {
        next(
          validationError([
            {
              field: "q",
              code: "invalid",
              message: "q is required and must be a non-empty string."
            }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) {
        next(new Error("customer route reached without a principal"));
        return;
      }
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      try {
        const page = await cbaAdapter.searchCustomers({
          tenantId: principal.tenantId,
          query: parsed.q,
          limit: parsed.limit,
          cursor: parsed.cursor ?? undefined
        });
        const result = customerSearchPageToResult(page);
        res.json({
          items: result.items.map(customerSummaryToWire),
          next_cursor: result.nextCursor
        });
      } catch (err) {
        handleCbaError(err, next);
      }
    })().catch(next);
  };

  /** Each opening, refused and failed ones too. Throws when it cannot be recorded. */
  async function recordOpening(
    principal: Principal, tenantId: string, customerId: string, outcome: AuditOutcome, result: string, correlationId: string | null
  ): Promise<void> {
    try {
      if (options.record === undefined) throw new Error("no audit trail is configured");
      await options.record({
        scope: "TENANT", tenantId, eventType: "DATA_ACCESS", action: "customer.opened", outcome,
        actor: { type: actorTypeForIdentityKind(principal.kind), id: principal.subject },
        resourceType: "CUSTOMER", resourceId: customerId, sourceModule: "tovaryn-api", correlationId, metadata: { result }
      });
    } catch {
      throw dependencyFailureError();
    }
  }

  // Checks the permission itself, because a refusal is recorded against the customer.
  const readCustomer: RequestHandler = (req, res, next) => {
    void (async () => {
      const principal = principalOf(res);
      if (principal === null) throw new Error("customer route reached without a principal");
      const customerId = req.params.customerId;
      if (typeof customerId !== "string" || !CUSTOMER_NUMBER.test(customerId)) {
        throw validationError([{ field: "customerId", code: "invalid_format", message: "customerId is not a customer number." }]);
      }
      const allowed = authorize(principal, { permission: "customer.read" }).allowed;
      const { tenantId } = principal;
      const correlationId = correlationIdOf(res) ?? null;
      if (!allowed) {
        onAuthDenied?.("permission:customer.read");
        if (tenantId !== null) await recordOpening(principal, tenantId, customerId, "DENIED", "missing_permission", correlationId);
        throw permissionDeniedError("customer.read");
      }
      if (tenantId === null) throw tenantContextRequiredError();

      let detail;
      try {
        detail = await cbaAdapter.readCustomer({ tenantId, customerId });
      } catch (error) {
        const result = (error as { type?: unknown } | null)?.type === "not_found" ? "not_found" : "not_read";
        await recordOpening(principal, tenantId, customerId, "FAILED", result, correlationId);
        handleCbaError(error, next);
        return;
      }
      if (detail === null) {
        await recordOpening(principal, tenantId, customerId, "FAILED", "not_found", correlationId);
        throw notFoundError();
      }
      // The core also finds a customer by "042"; the record names who was shown.
      await recordOpening(principal, tenantId, detail.id, "SUCCEEDED", "shown", correlationId);
      res.json(customerDetailToWire(detail));
      // After the answer: the copy is a convenience, and its date shows when it is old.
      options.keepName?.(tenantId, detail.id, { name: detail.display_name, asOf: detail.source.as_of }).catch(() => {});
    })().catch(next);
  };

  const listCustomerAccounts: RequestHandler = (req, res, next) => {
    void (async () => {
      const customerId = req.params.customerId;
      if (typeof customerId !== "string" || customerId === "") {
        next(
          validationError([
            {
              field: "customerId",
              code: "invalid_format",
              message: "customerId is required."
            }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) {
        next(new Error("customer route reached without a principal"));
        return;
      }
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      try {
        const accounts = await cbaAdapter.listAccounts({
          tenantId: principal.tenantId,
          customerId
        });
        res.json({
          items: accounts.map(accountSummaryToWire)
        });
      } catch (err) {
        handleCbaError(err, next);
      }
    })().catch(next);
  };

  app.get(
    "/api/v1/customers",
    ...protect(verifier, "customer.read", { onDenied: onAuthDenied }),
    searchCustomers
  );
  app.get(
    "/api/v1/customers/:customerId",
    authenticate(verifier),
    readCustomer
  );
  app.get(
    "/api/v1/customers/:customerId/accounts",
    ...protect(verifier, "customer.read"),
    listCustomerAccounts
  );
}
