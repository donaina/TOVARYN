// Pure authorization decisions. No I/O, no Express — so every rule is directly
// testable and can be re-used by the worker (AGENTS.md: re-check authorization
// in the worker, not only at the API boundary).

import type { Permission, Principal } from "./model.js";

export interface AuthorizationRequirement {
  permission: Permission;
  /** Tenant the target object belongs to, when known. */
  tenantId?: string | null;
  /** Branch the action targets, when known. */
  branchId?: string | null;
}

export type AuthorizationDenialReason = "missing_permission" | "tenant_mismatch" | "out_of_scope_branch";

export type AuthorizationDecision = { allowed: true } | { allowed: false; reason: AuthorizationDenialReason };

export function hasPermission(principal: Principal, permission: Permission): boolean {
  return principal.permissions.includes(permission);
}

/**
 * Tenant isolation (§22): the caller's tenant must match the object's tenant.
 * A tenant-less principal may only cross tenants with the explicit §23 capability.
 */
export function tenantAllowed(principal: Principal, resourceTenantId: string): boolean {
  if (principal.tenantId === null) return hasPermission(principal, "platform.cross_tenant");
  return principal.tenantId === resourceTenantId;
}

/**
 * Branch scope (§20). An empty scope means "this principal declares no branch
 * restriction"; the default is therefore allow, and the restriction is opt-in.
 */
export function branchAllowed(principal: Principal, branchId: string): boolean {
  return principal.branchIds.length === 0 || principal.branchIds.includes(branchId);
}

/** Deny by default (§2): everything must be explicitly granted. */
export function authorize(principal: Principal, requirement: AuthorizationRequirement): AuthorizationDecision {
  if (!hasPermission(principal, requirement.permission)) {
    return { allowed: false, reason: "missing_permission" };
  }
  if (requirement.tenantId != null && !tenantAllowed(principal, requirement.tenantId)) {
    return { allowed: false, reason: "tenant_mismatch" };
  }
  if (requirement.branchId != null && !branchAllowed(principal, requirement.branchId)) {
    return { allowed: false, reason: "out_of_scope_branch" };
  }
  return { allowed: true };
}

/** Maker and checker must be different people (AGENTS.md; B08/B13). */
export function isSelfApproval(makerSubject: string, checkerSubject: string): boolean {
  return makerSubject === checkerSubject;
}
