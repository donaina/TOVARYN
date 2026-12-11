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

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { CbaAdapter } from "@tovaryn/contracts";
import {
  customerSearchPageToResult,
  customerSummaryToWire,
  customerDetailToWire,
  accountSummaryToWire
} from "../domain/customer.js";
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

  const readCustomer: RequestHandler = (req, res, next) => {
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
        const detail = await cbaAdapter.readCustomer({
          tenantId: principal.tenantId,
          customerId
        });
        if (detail === null) {
          next(notFoundError());
          return;
        }
        res.json(customerDetailToWire(detail));
      } catch (err) {
        handleCbaError(err, next);
      }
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
    ...protect(verifier, "customer.read"),
    readCustomer
  );
  app.get(
    "/api/v1/customers/:customerId/accounts",
    ...protect(verifier, "customer.read"),
    listCustomerAccounts
  );
}
