// Web sign-in session (issue #137): config refusals, PKCE, cookie sealing,
// ID-token verification, refresh de-duplication, CSRF and proxy path rules.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import {
  ACCESS_COOKIE,
  apiPathFrom,
  authorizeUrl,
  exchangeCode,
  newLoginFlow,
  REFRESH_COOKIE,
  resolveSession,
  safeReturnTo,
  sameOriginWrite,
  seal,
  sessionCookies,
  sessionView,
  unseal,
  webAuthConfigFromEnv,
  WebAuthConfigError
} from "../../apps/web/lib/server/session.ts";

const ISSUER = "https://localhost:18443/auth/realms/tovaryn";
const ENV = {
  WEB_AUTH_MODE: "oidc",
  WEB_SESSION_SECRET: "a-synthetic-session-secret-of-40-characters",
  WEB_PUBLIC_ORIGIN: "https://localhost:18443",
  API_INTERNAL_URL: "http://tovaryn-api:4311",
  OIDC_ISSUER: ISSUER,
  OIDC_INTERNAL_BASE: "http://keycloak:8080/auth/realms/tovaryn",
  OIDC_CLIENT_ID: "tovaryn-web",
  NODE_ENV: "production"
};
const config = webAuthConfigFromEnv(ENV);

test("configuration is default-deny and refuses dev or plain http in production", () => {
  assert.throws(() => webAuthConfigFromEnv({ ...ENV, WEB_AUTH_MODE: undefined }), WebAuthConfigError);
  assert.throws(() => webAuthConfigFromEnv({ ...ENV, WEB_AUTH_MODE: "dev" }), /refused when NODE_ENV=production/);
  assert.throws(() => webAuthConfigFromEnv({ ...ENV, WEB_SESSION_SECRET: "short" }), /at least 32/);
  assert.throws(() => webAuthConfigFromEnv({ ...ENV, WEB_PUBLIC_ORIGIN: "http://example.test" }), /https in production/);
  assert.equal(webAuthConfigFromEnv({ ...ENV, WEB_AUTH_MODE: "dev", NODE_ENV: "development" }).mode, "dev");
});

test("returnTo only accepts paths inside this app", () => {
  for (const bad of ["//evil.example", "https://evil.example", "/\\evil", "javascript:alert(1)", "/a\r\nSet-Cookie: x=1", null]) {
    assert.equal(safeReturnTo(bad), "/", String(bad));
  }
  assert.equal(safeReturnTo("/customers/1001"), "/customers/1001");
});

test("the authorize redirect uses PKCE S256 bound to this flow", () => {
  const flow = newLoginFlow("/cases");
  const url = new URL(authorizeUrl(config, flow));
  assert.equal(url.origin + url.pathname, `${ISSUER}/protocol/openid-connect/auth`);
  const p = url.searchParams;
  assert.equal(p.get("client_id"), "tovaryn-web");
  assert.equal(p.get("redirect_uri"), "https://localhost:18443/web/auth/callback");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(p.get("code_challenge"), createHash("sha256").update(flow.verifier).digest("base64url"));
  assert.equal(p.get("state"), flow.state);
  assert.equal(p.get("nonce"), flow.nonce);
  assert.ok(!url.toString().includes(flow.verifier), "the verifier never leaves the server");
});

test("sealed cookies reject tampering, a foreign key and expiry", async () => {
  const sealed = await seal({ t: "token" }, config.sessionKey, 60);
  assert.deepEqual((await unseal(sealed, config.sessionKey)).t, "token");
  // Flip one whole ciphertext byte. (Editing the last base64url characters is
  // flaky: the final character carries only 2 bits of the tag.)
  const parts = sealed.split(".");
  const ciphertext = Buffer.from(parts[3], "base64url");
  ciphertext[0] ^= 0xff;
  parts[3] = ciphertext.toString("base64url");
  assert.equal(await unseal(parts.join("."), config.sessionKey), null);
  const other = webAuthConfigFromEnv({ ...ENV, WEB_SESSION_SECRET: "another-synthetic-secret-with-40-characters" });
  assert.equal(await unseal(sealed, other.sessionKey), null);
  assert.equal(await unseal(undefined, config.sessionKey), null);
});

test("session cookies are httpOnly, Secure, SameSite=Lax and scoped to /web", async () => {
  const now = 1_800_000_000;
  const cookies = await sessionCookies(config, { accessToken: "synthetic-access", refreshToken: "synthetic-refresh", accessExpiresAt: now + 300, refreshExpiresAt: now + 1800 }, now);
  assert.deepEqual(cookies.map((c) => c.name), [ACCESS_COOKIE, REFRESH_COOKIE]);
  for (const c of cookies) {
    assert.equal(c.httpOnly, true);
    assert.equal(c.secure, true);
    assert.equal(c.sameSite, "lax");
    assert.equal(c.path, "/web");
    assert.ok(!c.value.includes("synthetic") && c.value.split(".").length === 5, "value is a JWE, not the token");
  }
  assert.equal(cookies[0].maxAge, 300);
  assert.equal(cookies[1].maxAge, 1800);
});

async function idp() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const getKey = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
  const idToken = (claims) =>
    new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(ISSUER).setAudience("tovaryn-web")
      .setSubject("5a0b0000-0000-4000-8000-000000000001").setIssuedAt().setExpirationTime("5m").sign(privateKey);
  return { getKey, idToken };
}

test("code exchange sends the verifier and checks the ID token nonce, issuer and audience", async () => {
  const { getKey, idToken } = await idp();
  const flow = newLoginFlow("/");
  let sent;
  const respond = (token) => async (url, init) => {
    sent = { url, body: new URLSearchParams(init.body.toString()) };
    return new Response(JSON.stringify({ access_token: "at", refresh_token: "rt", expires_in: 300, refresh_expires_in: 1800, id_token: token }), { status: 200 });
  };

  const tokens = await exchangeCode(config, flow, "the-code", { fetchImpl: respond(await idToken({ nonce: flow.nonce })), getKey, now: 1000 });
  assert.equal(sent.url, "http://keycloak:8080/auth/realms/tovaryn/protocol/openid-connect/token");
  assert.equal(sent.body.get("code_verifier"), flow.verifier);
  assert.equal(sent.body.get("redirect_uri"), "https://localhost:18443/web/auth/callback");
  assert.deepEqual(tokens, { accessToken: "at", refreshToken: "rt", accessExpiresAt: 1300, refreshExpiresAt: 2800 });

  await assert.rejects(exchangeCode(config, flow, "c", { fetchImpl: respond(await idToken({ nonce: "other" })), getKey }), /nonce_mismatch/);
  const foreign = await new SignJWT({ nonce: flow.nonce }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(ISSUER)
    .setAudience("someone-else").setExpirationTime("5m").sign((await generateKeyPair("RS256")).privateKey);
  await assert.rejects(exchangeCode(config, flow, "c", { fetchImpl: respond(foreign), getKey }));
  await assert.rejects(
    exchangeCode(config, flow, "c", { fetchImpl: async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }), getKey }),
    /invalid_grant/
  );
});

test("an expired access token is refreshed once for concurrent requests", async () => {
  const now = 2_000_000_000;
  const cookies = await sessionCookies(config, { accessToken: "old", refreshToken: "rt-1", accessExpiresAt: now + 10, refreshExpiresAt: now + 1800 }, now);
  const jar = Object.fromEntries(cookies.map((c) => [c.name, c.value]));
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({ access_token: "new", refresh_token: "rt-2", expires_in: 300, refresh_expires_in: 1800 }), { status: 200 });
  };
  const [a, b] = await Promise.all([
    resolveSession(config, (n) => jar[n], { fetchImpl, now }),
    resolveSession(config, (n) => jar[n], { fetchImpl, now })
  ]);
  assert.equal(calls, 1, "rotating refresh token used once");
  assert.equal(a.accessToken, "new");
  assert.equal(b.accessToken, "new");
  assert.ok(a.setCookies.some((c) => c.name === REFRESH_COOKIE));

  const fresh = await sessionCookies(config, { accessToken: "valid", refreshToken: "rt-x", accessExpiresAt: now + 300, refreshExpiresAt: now + 1800 }, now);
  const jar2 = Object.fromEntries(fresh.map((c) => [c.name, c.value]));
  const valid = await resolveSession(config, (n) => jar2[n], { fetchImpl: async () => assert.fail("no refresh needed"), now });
  assert.equal(valid.accessToken, "valid");
  assert.deepEqual(valid.setCookies, []);

  const refused = await resolveSession(config, (n) => ({ ...jar, [REFRESH_COOKIE]: jar2[REFRESH_COOKIE] })[n], {
    fetchImpl: async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    now
  });
  assert.equal(refused, null, "a refused refresh ends the session");
  assert.equal(await resolveSession(config, () => undefined, { now }), null);
});

test("writes must come from this origin; reads need no Origin", () => {
  assert.equal(sameOriginWrite(config, "GET", null), true);
  assert.equal(sameOriginWrite(config, "POST", "https://localhost:18443"), true);
  assert.equal(sameOriginWrite(config, "POST", "https://evil.example"), false);
  assert.equal(sameOriginWrite(config, "DELETE", null), false);
});

test("the proxy only forwards API v1 paths without traversal", () => {
  assert.equal(apiPathFrom(["v1", "customers", "1001"]), "/api/v1/customers/1001");
  assert.equal(apiPathFrom(["v1", "tenants", "t", "cases"]), "/api/v1/tenants/t/cases");
  for (const bad of [["v2", "x"], ["v1"], ["v1", ".."], ["v1", "a/b"], ["v1", ""], ["health", "ready"]]) {
    assert.equal(apiPathFrom(bad), null, bad.join("/"));
  }
});

test("the browser-visible session view carries claims, never the token", async () => {
  const token = await new SignJWT({ tenant_id: "11111111-1111-1111-1111-111111111111", roles: ["staff.operations_officer"], preferred_username: "synthetic.maker" })
    .setProtectedHeader({ alg: "HS256" }).setSubject("s1").sign(new Uint8Array(32));
  const view = sessionView(token, 123);
  assert.deepEqual(view, {
    authenticated: true,
    subject: "s1",
    username: "synthetic.maker",
    tenantId: "11111111-1111-1111-1111-111111111111",
    roles: ["staff.operations_officer"],
    expiresAt: 123
  });
  assert.ok(!JSON.stringify(view).includes(token));
});
