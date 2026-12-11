// API authentication must be configured explicitly and never fall back to the
// dev stub in production.

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";

import { AuthConfigError, verifierFromEnv } from "../../apps/api/src/auth/verifier-from-env.ts";
import { buildAppOptions, listenHost } from "../../apps/api/src/bootstrap.ts";
import { createApp } from "../../apps/api/src/app.ts";

const ISSUER = "https://id.example.test/realms/tovaryn";
const AUDIENCE = "tovaryn-api";

test("no auth mode configured refuses to start", () => {
  assert.throws(() => verifierFromEnv({}), AuthConfigError);
  assert.throws(() => verifierFromEnv({ TOVARYN_AUTH_MODE: "none" }), AuthConfigError);
});

test("dev mode is refused in production even when requested", () => {
  assert.throws(
    () => verifierFromEnv({ TOVARYN_AUTH_MODE: "dev", NODE_ENV: "production" }),
    /refused when NODE_ENV=production/
  );
  assert.equal(verifierFromEnv({ TOVARYN_AUTH_MODE: "dev", NODE_ENV: "development" }).mode, "dev");
});

test("oidc mode needs an issuer and audience and a TLS key set", () => {
  const base = { TOVARYN_AUTH_MODE: "oidc", OIDC_ISSUER: ISSUER, OIDC_AUDIENCE: AUDIENCE };
  assert.throws(() => verifierFromEnv({ ...base, OIDC_ISSUER: "" }), /OIDC_ISSUER/);
  assert.throws(() => verifierFromEnv({ ...base, OIDC_AUDIENCE: undefined }), /OIDC_AUDIENCE/);
  assert.throws(() => verifierFromEnv({ ...base, OIDC_JWKS_URL: "http://keycloak:8080/certs" }), /https/);
  assert.throws(() => verifierFromEnv({ ...base, OIDC_JWKS_URL: "https://user:pw@id.example.test/certs" }), /credentials/);

  const seen = [];
  const remoteKeySet = (url) => {
    seen.push(url.href);
    return async () => {
      throw new Error("not called");
    };
  };
  assert.equal(verifierFromEnv(base, { remoteKeySet }).mode, "oidc");
  assert.deepEqual(seen, [`${ISSUER}/protocol/openid-connect/certs`]);

  verifierFromEnv(
    { ...base, OIDC_JWKS_URL: "http://keycloak:8080/realms/tovaryn/protocol/openid-connect/certs", OIDC_ALLOW_HTTP_JWKS: "true" },
    { remoteKeySet }
  );
  verifierFromEnv({ ...base, OIDC_JWKS_URL: "http://127.0.0.1:8080/certs" }, { remoteKeySet });
});

test("oidc mode accepts a signed token and rejects the dev stub's tokens", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  const keySet = createLocalJWKSet({ keys: [jwk] });
  const { verifier } = verifierFromEnv(
    { TOVARYN_AUTH_MODE: "oidc", OIDC_ISSUER: ISSUER, OIDC_AUDIENCE: AUDIENCE, NODE_ENV: "production" },
    { remoteKeySet: () => keySet }
  );

  const token = await new SignJWT({ tenant_id: "11111111-1111-1111-1111-111111111111", roles: [] })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject("user:synthetic")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const principal = await verifier.verify(token);
  assert.equal(principal.subject, "user:synthetic");

  await assert.rejects(verifier.verify("dev-token-maker"));
});

test("the API listens on loopback unless a container asks for all interfaces", () => {
  assert.equal(listenHost({}), "127.0.0.1");
  assert.equal(listenHost({ API_HOST: "0.0.0.0" }), "0.0.0.0");
  assert.throws(() => listenHost({ API_HOST: "10.0.0.5" }));
});

test("with a database every route group is mounted behind the same verifier", async () => {
  const pool = { query: async () => ({ rows: [] }) };
  const verifier = { verify: async () => { throw new Error("denied"); } };
  const options = buildAppOptions({ verifier, pool });
  for (const key of [
    "audit", "cases", "dashboard", "notifications", "requests", "requestCommands",
    "onboardingCommands", "savingsCommands", "operations", "operationResolution", "metrics"
  ]) {
    assert.equal(options[key]?.verifier, verifier, `${key} not mounted with the verifier`);
  }

  // A mounted route answers 401 to an anonymous caller instead of 404.
  const server = createServer(createApp({ ...options, logger: { info() {}, warn() {}, error() {} } }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const path of [
      "/api/v1/savings-applications",
      "/api/v1/tenants/11111111-1111-1111-1111-111111111111/operational-requests",
      "/api/v1/tenants/11111111-1111-1111-1111-111111111111/cases"
    ]) {
      const method = path === "/api/v1/savings-applications" ? "POST" : "GET";
      const res = await fetch(base + path, { method });
      assert.equal(res.status, 401, `${method} ${path}`);
    }
    const ready = await fetch(`${base}/health/ready`);
    assert.equal(ready.status, 200);
  } finally {
    server.close();
  }
});
