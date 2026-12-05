// Dev-only mock token verifier (ticket B11).
//
// B08b (Keycloak realm and OIDC session) is blocked on a running identity
// provider, so this verifier accepts any non-empty bearer token and returns a
// synthetic principal for local development. It must never be used in
// production — the real verifier lands in B08b.
//
//     DO NOT DEPLOY TO PRODUCTION

import type { Principal } from "./model.js";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

const DEV_PRINCIPAL: Principal = {
  subject: "dev-staff-1",
  clientId: null,
  tenantId: TENANT_ID,
  branchIds: [],
  roles: ["staff.operations_manager"],
  permissions: ["customer.read"],
  expiresAt: Math.floor(Date.now() / 1000) + 300,
  kind: "staff",
};

export function createDevVerifier(): { verify(_token: string): Promise<Principal> } {
  return {
    async verify(token: string): Promise<Principal> {
      if (typeof token !== "string" || token.trim() === "") {
        throw new Error("Dev verifier requires a non-empty bearer token.");
      }
      return { ...DEV_PRINCIPAL };
    },
  };
}
