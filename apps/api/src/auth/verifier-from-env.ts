// Select the API's token verifier from the environment (issue #130).
//
// Default-deny. The process refuses to start unless TOVARYN_AUTH_MODE is set:
//
//   oidc  verify signed JWTs from the identity provider (createJwtVerifier).
//         Needs OIDC_ISSUER and OIDC_AUDIENCE; the key set defaults to the
//         Keycloak certs endpoint under the issuer, or OIDC_JWKS_URL.
//   dev   the B11 stub that accepts any bearer token as a synthetic maker or
//         checker. Refused when NODE_ENV=production, whatever else is set.
//
// Before this, the API used the dev stub unconditionally, so any deployment
// accepted arbitrary tokens.

import { createRemoteJWKSet } from "jose";
import type { JWTVerifyGetKey } from "jose";

import { createDevVerifier } from "./dev-verifier.js";
import { createJwtVerifier, type TokenVerifier } from "./verify.js";

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

export interface SelectedVerifier {
  mode: "oidc" | "dev";
  verifier: TokenVerifier;
  /** Safe to log: issuer and key-set URL only. */
  description: string;
}

export interface VerifierDeps {
  remoteKeySet?: (_url: URL) => JWTVerifyGetKey;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseUrl(name: string, raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AuthConfigError(`${name} must be an absolute URL.`);
  }
  if (url.username !== "" || url.password !== "") {
    throw new AuthConfigError(`${name} must not carry credentials.`);
  }
  return url;
}

export function verifierFromEnv(env: NodeJS.ProcessEnv, deps: VerifierDeps = {}): SelectedVerifier {
  const mode = env.TOVARYN_AUTH_MODE?.trim();
  const production = env.NODE_ENV === "production";

  if (mode === "dev") {
    if (production) {
      throw new AuthConfigError("TOVARYN_AUTH_MODE=dev is refused when NODE_ENV=production.");
    }
    return { mode: "dev", verifier: createDevVerifier(), description: "dev stub (synthetic principals)" };
  }

  if (mode !== "oidc") {
    throw new AuthConfigError("TOVARYN_AUTH_MODE must be set to oidc (or dev outside production).");
  }

  const issuerRaw = env.OIDC_ISSUER?.trim() ?? "";
  const audience = env.OIDC_AUDIENCE?.trim() ?? "";
  if (issuerRaw === "") throw new AuthConfigError("OIDC_ISSUER is required in oidc mode.");
  if (audience === "") throw new AuthConfigError("OIDC_AUDIENCE is required in oidc mode.");

  const issuer = parseUrl("OIDC_ISSUER", issuerRaw);
  const jwksRaw = env.OIDC_JWKS_URL?.trim() || `${issuerRaw.replace(/\/+$/, "")}/protocol/openid-connect/certs`;
  const jwksUrl = parseUrl("OIDC_JWKS_URL", jwksRaw);

  // Keys must come over TLS, except on loopback or when an operator explicitly
  // allows plain HTTP on a private container network (e.g. http://keycloak:8080).
  const allowHttp = env.OIDC_ALLOW_HTTP_JWKS === "true";
  if (jwksUrl.protocol !== "https:" && !(jwksUrl.protocol === "http:" && (LOOPBACK_HOSTS.has(jwksUrl.hostname) || allowHttp))) {
    throw new AuthConfigError(
      "OIDC_JWKS_URL must use https (plain http only on loopback or with OIDC_ALLOW_HTTP_JWKS=true)."
    );
  }

  const remoteKeySet = deps.remoteKeySet ?? ((url: URL) => createRemoteJWKSet(url));
  const verifier = createJwtVerifier({
    // jose compares the iss claim as a string; keep the configured spelling.
    issuer: issuerRaw,
    audience,
    getKey: remoteKeySet(jwksUrl)
  });
  return { mode: "oidc", verifier, description: `oidc issuer=${issuer.href} jwks=${jwksUrl.href}` };
}
