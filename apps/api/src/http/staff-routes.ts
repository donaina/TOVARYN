// The signed-in person and their colleagues (issue #179).
//
// GET /api/v1/me tells the web app what to offer. It is not an authorization
// input: every route still checks the caller's own token.

import type { Express, RequestHandler } from "express";

import { authenticate, principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { StaffStore } from "../domain/staff.js";

export interface StaffRoutesOptions {
  verifier: TokenVerifier;
  store: StaffStore;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

export function mountStaffRoutes(app: Express, options: StaffRoutesOptions): void {
  const { verifier, store, onAuthDenied } = options;

  const me: RequestHandler = (_req, res, next) => {
    void (async () => {
      const principal = principalOf(res);
      if (principal === null) throw new Error("me route reached without a principal");
      const staff = principal.tenantId === null ? null : await store.get(principal.tenantId, principal.subject);
      res.json({
        subject: principal.subject,
        tenant_id: principal.tenantId,
        display_name: staff?.displayName ?? null,
        permissions: [...principal.permissions]
      });
    })().catch(next);
  };

  const list: RequestHandler = (req, res, next) => {
    void (async () => {
      const staff = await store.list(req.params.tenantId as string);
      res.json({ items: staff.map((s) => ({ subject: s.subject, display_name: s.displayName })) });
    })().catch(next);
  };

  app.get("/api/v1/me", authenticate(verifier), me);
  app.get(
    "/api/v1/tenants/:tenantId/staff",
    ...protect(verifier, "staff.view", { tenantParam: "tenantId", onDenied: onAuthDenied }),
    list
  );
}
