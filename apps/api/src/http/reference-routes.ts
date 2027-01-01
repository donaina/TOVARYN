// Lists the request forms choose from (issue #185).
//
//   GET /api/v1/offices
//   GET /api/v1/legal-forms
//   GET /api/v1/tenants/{tenantId}/request-reasons?request_type=
//   GET /api/v1/tenants/{tenantId}/case-types
//   GET /api/v1/tenants/{tenantId}/branches
//   GET /api/v1/tenants/{tenantId}/teams
//
// Offices and legal forms belong to the core banking system and are read through
// the adapter each time. The others belong to the institution and live in TOVARYN.

import type { Express, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { Principal } from "../auth/model.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { CbaAdapter, CbaReferenceItem } from "@tovaryn/contracts";
import { EXECUTABLE_REQUEST_TYPES, type ExecutableRequestType } from "../domain/operation-execution.js";
import type { CaseListStore } from "../domain/case-lists.js";
import type { RequestReasonStore } from "../domain/request-reason.js";
import { handleCbaError } from "./customer-routes.js";
import { tenantContextRequiredError, validationError } from "./errors.js";

export interface ReferenceRoutesOptions {
  verifier: TokenVerifier;
  cbaAdapter: CbaAdapter;
  onAuthDenied?: (_reason: string) => void;
}

export interface RequestReasonRoutesOptions {
  verifier: TokenVerifier;
  store: RequestReasonStore;
  onAuthDenied?: (_reason: string) => void;
}

export interface CaseListRoutesOptions {
  verifier: TokenVerifier;
  store: CaseListStore;
  onAuthDenied?: (_reason: string) => void;
}

export function mountCaseListRoutes(app: Express, options: CaseListRoutesOptions): void {
  const { verifier, store, onAuthDenied } = options;
  const list =
    (read: (_principal: Principal, _tenantId: string) => Promise<unknown[]>): RequestHandler =>
    (req, res, next) => {
      void (async () => {
        const principal = principalOf(res);
        if (principal === null) throw new Error("case list route reached without a principal");
        res.json({ items: await read(principal, req.params.tenantId as string) });
      })().catch(next);
    };
  const guard = protect(verifier, "case.view", { tenantParam: "tenantId", onDenied: onAuthDenied });
  app.get("/api/v1/tenants/:tenantId/case-types", ...guard, (req, res, next) => {
    const tenantId = req.params.tenantId as string;
    Promise.all([store.caseTypes(tenantId), store.codes(tenantId)]).then(([items, codes]) => res.json({ items, codes }), next);
  });
  app.get("/api/v1/tenants/:tenantId/branches", ...guard, list((principal, tenantId) => store.branches(principal, tenantId)));
  app.get("/api/v1/tenants/:tenantId/teams", ...guard, list((principal, tenantId) => store.teams(principal, tenantId)));
}

export function mountReferenceRoutes(app: Express, options: ReferenceRoutesOptions): void {
  const { verifier, cbaAdapter, onAuthDenied } = options;

  const list =
    (read: (_tenantId: string) => Promise<CbaReferenceItem[]>): RequestHandler =>
    (_req, res, next) => {
      void (async () => {
        const principal = principalOf(res);
        if (principal === null) throw new Error("reference route reached without a principal");
        if (principal.tenantId === null) {
          next(tenantContextRequiredError());
          return;
        }
        try {
          const items = await read(principal.tenantId);
          res.json({ items: items.map((item) => ({ id: Number(item.id), name: item.name })) });
        } catch (err) {
          handleCbaError(err, next);
        }
      })().catch(next);
    };

  const guard = protect(verifier, "customer.read", { onDenied: onAuthDenied });
  app.get("/api/v1/offices", ...guard, list((tenantId) => cbaAdapter.listOffices({ tenantId })));
  app.get("/api/v1/legal-forms", ...guard, list((tenantId) => cbaAdapter.listLegalForms({ tenantId })));
}

export function mountRequestReasonRoutes(app: Express, options: RequestReasonRoutesOptions): void {
  const { verifier, store, onAuthDenied } = options;

  const list: RequestHandler = (req, res, next) => {
    void (async () => {
      const type = req.query.request_type;
      if (typeof type !== "string" || !(EXECUTABLE_REQUEST_TYPES as readonly string[]).includes(type)) {
        next(validationError([{
          field: "request_type",
          code: "invalid",
          message: `request_type must be one of ${EXECUTABLE_REQUEST_TYPES.join(", ")}.`
        }]));
        return;
      }
      res.json({ items: await store.list(req.params.tenantId as string, type as ExecutableRequestType) });
    })().catch(next);
  };

  app.get(
    "/api/v1/tenants/:tenantId/request-reasons",
    ...protect(verifier, "request.view", { tenantParam: "tenantId", onDenied: onAuthDenied }),
    list
  );
}
