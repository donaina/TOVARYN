// Shared test fixture: locally generated RS256 keys and a matching local JWKS.
// No Keycloak, no network. `jose` signs the tokens the API must verify.

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

export const ISSUER = "https://identity.test/realms/tovaryn";
export const AUDIENCE = "tovaryn-api";

export async function createSigner() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const foreign = await generateKeyPair("RS256");

  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key-1", alg: "RS256", use: "sig" };
  const jwks = createLocalJWKSet({ keys: [jwk] });

  const sign = (claims, options = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: options.kid ?? "test-key-1" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? AUDIENCE)
      .setSubject(options.subject ?? "staff-1")
      .setIssuedAt()
      .setExpirationTime(options.expiresAt ?? "5m")
      .sign(options.signWith ?? privateKey);

  return {
    jwks,
    sign,
    foreignKey: foreign.privateKey,
    /** An operations manager in tenant-a, scoped to branch-1. */
    staffClaims: {
      tenant_id: "tenant-a",
      branch_ids: ["branch-1"],
      roles: ["staff.operations_manager"]
    }
  };
}
