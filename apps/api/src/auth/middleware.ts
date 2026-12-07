// Express authorization middleware (ticket B08a).
//
// Deny by default (docs/06-API/02 §2): a protected route must name the
// permission it needs. `protect()` composes the checks so the safe path is the
// short path and a forgotten check is visible in review.

import type { Request, RequestHandler, Response } from "express";
import { dependencyFailureError, permissionDeniedError, tenantMismatchError, unauthorizedError } from "../http/errors.js";
import { authorize, tenantAllowed } from "./authorize.js";
import { joseErrors } from "./verify.js";
import type { TokenVerifier } from "./verify.js";
import type { IdentityKind, Permission, Principal } from "./model.js";

export const AUTH_SCHEME = "Bearer";

/** Extract a bearer token, or `null` if the header is absent or not a bearer. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const [scheme, ...rest] = header.trim().split(/\s+/);
  if (scheme === undefined || scheme.toLowerCase() !== AUTH_SCHEME.toLowerCase()) return null;
  const token = rest.join("");
  return token === "" ? null : token;
}

export function principalOf(res: Response): Principal | null {
  const value: unknown = res.locals?.principal;
  return value === undefined || value === null ? null : (value as Principal);
}

export interface AuthenticateOptions {
  /** Observes the server-side rejection reason. Never sent to the client. */
  onRejected?: (_reason: string, _req: Request) => void;
}

export function authenticate(verifier: TokenVerifier, options: AuthenticateOptions = {}): RequestHandler {
  return (req, res, next) => {
    const token = bearerToken(req.header("authorization"));
    if (token === null) {
      next(unauthorizedError());
      return;
    }

    verifier.verify(token).then(
      (principal) => {
        res.locals.principal = principal;
        next();
      },
      (error: unknown) => {
        // An unreachable key set is a dependency failure, not a bad credential.
        if (error instanceof joseErrors.JWKSTimeout) {
          options.onRejected?.("jwks_timeout", req);
          next(dependencyFailureError());
          return;
        }
        // The real reason is logged server-side and never disclosed (§13).
        options.onRejected?.(error instanceof Error ? error.name : "unknown_error", req);
        next(unauthorizedError());
      }
    );
  };
}

export function requirePermission(permission: Permission, options: { onDenied?: (_reason: string) => void } = {}): RequestHandler {
  return (_req, res, next) => {
    const principal = principalOf(res);
    if (principal === null) {
      next(unauthorizedError());
      return;
    }
    if (!authorize(principal, { permission }).allowed) {
      options.onDenied?.(`permission:${permission}`);
      next(permissionDeniedError(permission));
      return;
    }
    next();
  };
}

export function requireIdentityKind(kind: IdentityKind): RequestHandler {
  return (_req, res, next) => {
    const principal = principalOf(res);
    if (principal === null) {
      next(unauthorizedError());
      return;
    }
    if (principal.kind !== kind) {
      next(permissionDeniedError());
      return;
    }
    next();
  };
}

/**
 * Tenant isolation (§22): the tenant is read from the request and must match the
 * authenticated principal, so a caller cannot switch tenant by editing the URL.
 */
export function requireTenant(paramName = "tenantId", options: { onDenied?: (_reason: string) => void } = {}): RequestHandler {
  return (req, res, next) => {
    const principal = principalOf(res);
    if (principal === null) {
      next(unauthorizedError());
      return;
    }
    const resourceTenantId = req.params[paramName];
    if (typeof resourceTenantId !== "string" || resourceTenantId === "" || !tenantAllowed(principal, resourceTenantId)) {
      options.onDenied?.("tenant_mismatch");
      next(tenantMismatchError());
      return;
    }
    next();
  };
}

export interface ProtectOptions {
  kind?: IdentityKind;
  tenantParam?: string;
  onRejected?: AuthenticateOptions["onRejected"];
  /** Observes an authorization denial (403). Reason is never sent to the client. */
  onDenied?: (_reason: string) => void;
}

/**
 * Compose authentication + authorization for a protected route.
 *
 *   app.get("/cases", ...protect(verifier, "case.view"), handler);
 */
export function protect(verifier: TokenVerifier, permission: Permission, options: ProtectOptions = {}): RequestHandler[] {
  const handlers: RequestHandler[] = [authenticate(verifier, { onRejected: options.onRejected })];
  if (options.kind !== undefined) handlers.push(requireIdentityKind(options.kind));
  handlers.push(requirePermission(permission, { onDenied: options.onDenied }));
  if (options.tenantParam !== undefined) handlers.push(requireTenant(options.tenantParam, { onDenied: options.onDenied }));
  return handlers;
}
