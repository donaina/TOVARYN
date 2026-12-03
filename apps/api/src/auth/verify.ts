// Token verification (ticket B08a).
//
// docs/06-API/02 §13 requires validating signature, issuer, audience, expiry,
// not-before, token type and required claims. That is exactly what a vetted JWT
// library does, so `jose` performs the cryptographic and claim checks and this
// module only maps the verified claims onto a `Principal`.
//
// The signing keys are resolved through an injected getter: a remote JWKS in
// deployment, a local JWKS in tests. Keycloak is NOT required to run this, and
// the real realm/claim shape lands in B08b.

import { errors, jwtVerify } from "jose";
import type { JWTVerifyGetKey, JWTPayload } from "jose";
import { IDENTITY_KINDS, isPermission, permissionsFromRoles } from "./model.js";
import type { IdentityKind, Permission, Principal } from "./model.js";

export interface TokenVerifier {
  verify(_token: string): Promise<Principal>;
}

/**
 * PROVISIONAL claim names. The Keycloak realm is not defined yet (B08b), so
 * these are the names this module expects and they must be confirmed or mapped
 * when the realm exists.
 */
export interface ClaimMapping {
  tenantId: string;
  branchIds: string;
  roles: string;
  permissions: string;
  kind: string;
}

export const DEFAULT_CLAIM_MAPPING: ClaimMapping = {
  tenantId: "tenant_id",
  branchIds: "branch_ids",
  roles: "roles",
  permissions: "permissions",
  kind: "kind"
};

/** A token that verified cryptographically but cannot form a usable principal. */
export class TokenValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenValidationError";
  }
}

export interface JwtVerifierConfig {
  issuer: string;
  audience: string;
  getKey: JWTVerifyGetKey;
  clockToleranceSeconds?: number;
  claimMapping?: Partial<ClaimMapping>;
  /** Applied only when the token carries no usable identity-kind claim. */
  defaultKind?: IdentityKind;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string");
  if (typeof value === "string" && value.trim() !== "") return value.trim().split(/\s+/);
  return [];
}

function toPrincipal(payload: JWTPayload, mapping: ClaimMapping, defaultKind: IdentityKind): Principal {
  const subject = payload.sub;
  if (typeof subject !== "string" || subject === "") {
    throw new TokenValidationError("Token has no subject");
  }
  if (typeof payload.exp !== "number") {
    throw new TokenValidationError("Token has no expiry");
  }

  const kindClaim = payload[mapping.kind];
  const kind =
    typeof kindClaim === "string" && (IDENTITY_KINDS as readonly string[]).includes(kindClaim)
      ? (kindClaim as IdentityKind)
      : defaultKind;

  const roles = asStringArray(payload[mapping.roles]);
  // Explicit permissions and role-derived permissions are unioned (§19).
  const explicit = asStringArray(payload[mapping.permissions]).filter(isPermission);
  const permissions = [...new Set<Permission>([...explicit, ...permissionsFromRoles(roles)])];

  const tenantClaim = payload[mapping.tenantId];
  const clientClaim = payload.azp;

  return {
    subject,
    clientId: typeof clientClaim === "string" && clientClaim !== "" ? clientClaim : null,
    tenantId: typeof tenantClaim === "string" && tenantClaim !== "" ? tenantClaim : null,
    branchIds: asStringArray(payload[mapping.branchIds]),
    roles,
    permissions,
    expiresAt: payload.exp,
    kind
  };
}

export function createJwtVerifier(config: JwtVerifierConfig): TokenVerifier {
  const mapping: ClaimMapping = { ...DEFAULT_CLAIM_MAPPING, ...config.claimMapping };
  const defaultKind = config.defaultKind ?? "staff";

  return {
    async verify(token: string): Promise<Principal> {
      const { payload } = await jwtVerify(token, config.getKey, {
        issuer: config.issuer,
        audience: config.audience,
        clockTolerance: config.clockToleranceSeconds ?? 5,
        // Algorithm allow-list: never let a token pick its own algorithm.
        algorithms: ["RS256", "ES256"]
      });
      return toPrincipal(payload, mapping, defaultKind);
    }
  };
}

export { errors as joseErrors };
