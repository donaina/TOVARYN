// Dev-only mock token verifier (ticket B11).
//
// B08b (Keycloak realm and OIDC session) is blocked on a running identity
// provider, so this verifier accepts any non-empty bearer token and returns a
// synthetic principal for local development. It must never be used in
// production — the real verifier lands in B08b.
//
//     DO NOT DEPLOY TO PRODUCTION
//
// B16: distinct maker/checker principals so two different staff users can
// complete the end-to-end phone-change journey. The token selects the
// principal:
//
//   dev-token-maker   → request.create + request.view + customer.read
//   dev-token-checker → workflow.approve + request.view + customer.read + operation.view
//   dev-token-123     → kept for backward compatibility (maps to maker)
//   any other token   → maps to maker

import type { Permission, Principal } from "./model.js";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

const nowPlus5Min = (): number => Math.floor(Date.now() / 1000) + 300;

function makePrincipal(subject: string, permissions: readonly Permission[], roles: readonly string[]): Principal {
  return {
    subject,
    clientId: null,
    tenantId: TENANT_ID,
    branchIds: [],
    roles,
    permissions,
    expiresAt: nowPlus5Min(),
    kind: "staff",
  };
}

const DEV_PRINCIPALS: Record<string, Principal> = {
  "dev-token-maker": makePrincipal("dev-staff-maker", ["request.create", "request.view", "customer.read"], [
    "staff.operations_officer",
  ]),
  "dev-token-checker": makePrincipal("dev-staff-checker", ["workflow.approve", "request.view", "customer.read", "operation.view"], [
    "staff.operations_manager",
  ]),
  "dev-token-123": makePrincipal("dev-staff-maker", ["request.create", "request.view", "customer.read"], [
    "staff.operations_officer",
  ]),
};

export function createDevVerifier(): { verify(_token: string): Promise<Principal> } {
  return {
    async verify(token: string): Promise<Principal> {
      if (typeof token !== "string" || token.trim() === "") {
        throw new Error("Dev verifier requires a non-empty bearer token.");
      }
      return DEV_PRINCIPALS[token.trim()] ?? DEV_PRINCIPALS["dev-token-123"];
    },
  };
}
