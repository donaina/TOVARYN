// Savings product catalogue read API (issue #141).
//
// Grounded in the MVP OpenAPI contract:
//   GET /api/v1/savings-products
//   GET /api/v1/savings-products/{productId}
//   GET /api/v1/savings-products/{productId}/eligibility?clientId=
//   GET /api/v1/offices/{officeId}/savings-products
//
// Read-only and backed by the CBA adapter. Product definitions stay in the CBA;
// TOVARYN reads them so a maker can choose an allowed product (J3). Eligibility
// is an enquiry only and creates or reserves nothing. The CBA returns the whole
// catalogue at once, so pages are cut here with an opaque cursor.

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { CbaAdapter, CbaSavingsProduct, CbaSourceAttribution } from "@tovaryn/contracts";
import { handleCbaError } from "./customer-routes.js";
import { tenantContextRequiredError, validationError } from "./errors.js";

export interface SavingsProductRoutesOptions {
  verifier: TokenVerifier;
  cbaAdapter: CbaAdapter;
  onAuthDenied?: (_reason: string) => void;
}

export const PRODUCT_PAGE_LIMIT_DEFAULT = 25;
export const PRODUCT_PAGE_LIMIT_MAX = 100;
const ID_PATTERN = /^[1-9][0-9]{0,17}$/;

const ELIGIBILITY_REASONS = {
  eligible: "The customer is active and the core banking system accepts applications for this product.",
  customer_not_active: "The core banking system accepts savings applications only for active customers."
} as const;

function invalid(field: string, message: string): ReturnType<typeof validationError> {
  return validationError([{ field, code: "invalid", message }]);
}

function sourceToWire(source: CbaSourceAttribution): Record<string, unknown> {
  return { system: source.system, as_of: source.as_of, stale: source.stale ?? false };
}

export function savingsProductToWire(p: CbaSavingsProduct): Record<string, unknown> {
  const wire: Record<string, unknown> = {
    id: Number(p.id),
    name: p.name,
    shortName: p.short_name,
    currency: p.currency,
    isActive: p.is_active,
    activationPolicy: p.activation_policy,
    source: sourceToWire(p.source)
  };
  if (p.interest_rate !== undefined) wire.interestRate = p.interest_rate;
  return wire;
}

export function encodeProductCursor(offset: number): string {
  return Buffer.from(`o:${offset}`, "utf8").toString("base64url");
}

export function decodeProductCursor(cursor: string): number | undefined {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(cursor)) return undefined;
  const match = /^o:(\d{1,6})$/.exec(Buffer.from(cursor, "base64url").toString("utf8"));
  return match ? Number(match[1]) : undefined;
}

type PageQuery = { limit: number; offset: number };

function parsePage(req: Request): PageQuery | ReturnType<typeof validationError> {
  const q = req.query as Record<string, unknown>;
  let limit = PRODUCT_PAGE_LIMIT_DEFAULT;
  if (q.limit !== undefined) {
    if (typeof q.limit !== "string" || !/^\d{1,3}$/.test(q.limit)) return invalid("limit", "limit must be 1–100.");
    limit = Number(q.limit);
    if (limit < 1 || limit > PRODUCT_PAGE_LIMIT_MAX) return invalid("limit", "limit must be 1–100.");
  }
  let offset = 0;
  if (q.cursor !== undefined) {
    const decoded = typeof q.cursor === "string" ? decodeProductCursor(q.cursor) : undefined;
    if (decoded === undefined) return invalid("cursor", "cursor is not a value this API returned.");
    offset = decoded;
  }
  return { limit, offset };
}

function page(products: CbaSavingsProduct[], { limit, offset }: PageQuery): Record<string, unknown> {
  const sorted = [...products].sort((a, b) => Number(a.id) - Number(b.id));
  const items = sorted.slice(offset, offset + limit);
  const next = offset + limit < sorted.length ? encodeProductCursor(offset + limit) : null;
  return { items: items.map(savingsProductToWire), next_cursor: next };
}

function tenantOf(res: Parameters<RequestHandler>[1]): string | Error {
  const principal = principalOf(res);
  if (principal === null) return new Error("savings product route reached without a principal");
  if (principal.tenantId === null) return tenantContextRequiredError();
  return principal.tenantId;
}

export function mountSavingsProductRoutes(app: Express, options: SavingsProductRoutesOptions): void {
  const { verifier, cbaAdapter, onAuthDenied } = options;

  const list =
    (officeFrom: "query" | "path"): RequestHandler =>
    (req, res, next) => {
      void (async () => {
        const raw = officeFrom === "path" ? req.params.officeId : (req.query as Record<string, unknown>).officeId;
        let officeId: string | undefined;
        if (raw !== undefined) {
          if (typeof raw !== "string" || !ID_PATTERN.test(raw)) {
            next(invalid("officeId", "officeId must be a positive integer."));
            return;
          }
          officeId = raw;
        }
        const parsed = parsePage(req);
        if (!("limit" in parsed)) {
          next(parsed);
          return;
        }
        const tenantId = tenantOf(res);
        if (tenantId instanceof Error) {
          next(tenantId);
          return;
        }
        try {
          const products = await cbaAdapter.listSavingsProducts({ tenantId, officeId });
          res.json(page(products, parsed));
        } catch (err) {
          handleCbaError(err, next);
        }
      })().catch(next);
    };

  const read: RequestHandler = (req, res, next) => {
    void (async () => {
      const productId = req.params.productId;
      if (typeof productId !== "string" || !ID_PATTERN.test(productId)) {
        next(invalid("productId", "productId must be a positive integer."));
        return;
      }
      const tenantId = tenantOf(res);
      if (tenantId instanceof Error) {
        next(tenantId);
        return;
      }
      try {
        res.json(savingsProductToWire(await cbaAdapter.readSavingsProduct({ tenantId, productId })));
      } catch (err) {
        handleCbaError(err, next);
      }
    })().catch(next);
  };

  const eligibility: RequestHandler = (req, res, next) => {
    void (async () => {
      const productId = req.params.productId;
      const clientId = (req.query as Record<string, unknown>).clientId;
      if (typeof productId !== "string" || !ID_PATTERN.test(productId)) {
        next(invalid("productId", "productId must be a positive integer."));
        return;
      }
      if (typeof clientId !== "string" || !ID_PATTERN.test(clientId)) {
        next(invalid("clientId", "clientId is required and must be a positive integer."));
        return;
      }
      const tenantId = tenantOf(res);
      if (tenantId instanceof Error) {
        next(tenantId);
        return;
      }
      try {
        const result = await cbaAdapter.checkSavingsEligibility({ tenantId, productId, customerId: clientId });
        res.json({
          productId: Number(productId),
          clientId: Number(clientId),
          eligible: result.eligible,
          reason: ELIGIBILITY_REASONS[result.reason_code]
        });
      } catch (err) {
        handleCbaError(err, next);
      }
    })().catch(next);
  };

  const guard = protect(verifier, "customer.read", { onDenied: onAuthDenied });
  app.get("/api/v1/savings-products", ...guard, list("query"));
  app.get("/api/v1/savings-products/:productId", ...guard, read);
  app.get("/api/v1/savings-products/:productId/eligibility", ...guard, eligibility);
  app.get("/api/v1/offices/:officeId/savings-products", ...guard, list("path"));
}
