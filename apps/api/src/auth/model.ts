// Authorization model (ticket B08a).
//
// Grounded in docs/06-API/02-Authentication_and_Authorization.md:
//   §2  deny by default; authorization is enforced server-side, not in the UI
//   §3  identity categories
//   §17 RBAC + scope + tenant context + resource context
//   §18 permissions map to business capabilities
//   §19 roles group permissions
//   §20–23 scope, object-level authorization, tenant isolation, cross-tenant admin
//
// This is TOVARYN's own contract surface. It lives in the API today because
// nothing imports `@tovaryn/contracts` yet and there are no TypeScript project
// references, so promoting it there would make `typecheck` depend on a prior
// build of that package. Promotion is recorded as a follow-up.

export const IDENTITY_KINDS = ["staff", "service", "partner", "customer"] as const;
export type IdentityKind = (typeof IDENTITY_KINDS)[number];

/**
 * Permission catalog. `case.*`, `workflow.approve`, `partner.suspend` and
 * `document.verify` are the examples named in §18; the rest are the domain verbs
 * the operational workflow tickets require. `platform.cross_tenant` encodes the
 * explicitly privileged capability described in §23.
 */
export const PERMISSIONS = [
  "case.view",
  "case.create",
  "case.update",
  "case.comment",
  "case.evidence",
  "case.assign",
  "case.take",
  "case.deadline",
  "case.close",
  "case.view_restricted",
  "case.all_branches",
  "workflow.approve",
  "request.view",
  "request.create",
  "request.assign",
  "operation.view",
  "operation.execute",
  "operation.enquire",
  "operation.resolve",
  "notification.view",
  "notification.send",
  "customer.read",
  "customer.update",
  "crm.view",
  "crm.record",
  "crm.assign",
  "crm.view_restricted",
  "crm.all_branches",
  "staff.view",
  "audit.view",
  "audit.export",
  "document.view",
  "document.view_restricted",
  "document.upload",
  "document.link",
  "document.verify",
  "metrics.view",
  "partner.suspend",
  "report.generate",
  "platform.cross_tenant"
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * PROVISIONAL role groupings.
 *
 * §19 gives exactly one worked example (an Operations Manager); the other three
 * are named after the staff identities in §3. THIS IS NOT AN APPROVED ROLE
 * MATRIX and must be reviewed with the institution before any real use.
 *
 * Enforcement reads `Principal.permissions`. Roles are only a way to derive them.
 */
export const PROVISIONAL_ROLES = {
  "staff.operations_officer": ["case.view", "case.create", "case.take", "case.update", "case.comment", "case.evidence", "request.view", "request.create", "notification.view", "notification.send", "customer.read", "crm.view", "crm.record", "staff.view", "metrics.view", "document.view", "document.upload", "document.link"],
  "staff.operations_manager": ["case.view", "case.assign", "case.take", "case.deadline", "case.update", "case.comment", "case.evidence", "case.close", "case.view_restricted", "workflow.approve", "request.view", "request.assign", "customer.read", "crm.view", "crm.record", "crm.assign", "crm.view_restricted", "operation.view", "operation.enquire", "operation.resolve", "notification.view", "notification.send", "staff.view", "metrics.view", "document.view", "document.view_restricted", "document.upload", "document.link", "document.verify"],
  "staff.compliance_officer": ["case.view", "case.comment", "case.evidence", "case.view_restricted", "document.view", "document.view_restricted", "document.verify", "audit.view", "notification.view", "staff.view", "metrics.view"],
  // Given beside another role. It widens where that role applies and adds no action.
  "staff.all_branches": ["case.all_branches", "crm.all_branches"],
  "staff.platform_administrator": PERMISSIONS
} as const;

export type RoleName = keyof typeof PROVISIONAL_ROLES;

export interface Principal {
  /** Identity-provider subject (`sub`). */
  subject: string;
  /**
   * OIDC `azp` — the client that obtained the token, or null when the token does
   * not carry one. Used as the §7 idempotency scope so two applications sharing a
   * key cannot collide (§39). It is not an authorization input.
   */
  clientId: string | null;
  /** Active tenant; `null` only for platform-level principals. */
  tenantId: string | null;
  /** Branch scope. Empty means the principal declares no branch restriction. */
  branchIds: readonly string[];
  roles: readonly string[];
  permissions: readonly Permission[];
  /** Token expiry (epoch seconds), retained for logging. */
  expiresAt: number;
  kind: IdentityKind;
}

const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

/** Expand role names into the permissions they grant (§19). */
export function permissionsFromRoles(roles: readonly string[]): Permission[] {
  const granted = new Set<Permission>();
  const catalog: Record<string, readonly Permission[] | undefined> = PROVISIONAL_ROLES;
  for (const role of roles) {
    for (const permission of catalog[role] ?? []) granted.add(permission);
  }
  return [...granted];
}
