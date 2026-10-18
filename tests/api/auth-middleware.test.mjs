import test from "node:test";
import assert from "node:assert/strict";

import express from "express";

import { errorHandler } from "../../apps/api/src/app.ts";
import { bearerToken, protect } from "../../apps/api/src/auth/middleware.ts";
import { createJwtVerifier } from "../../apps/api/src/auth/verify.ts";
import { requestContext } from "../../apps/api/src/http/correlation.ts";
import { notFoundError } from "../../apps/api/src/http/errors.ts";
import { AUDIENCE, ISSUER, createSigner } from "./token-fixture.mjs";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function buildApp(verifier) {
  const app = express();
  app.use(requestContext);
  app.get("/cases", ...protect(verifier, "case.view", { kind: "staff" }), (_req, res) => {
    res.json({ ok: true });
  });
  app.get(
    "/tenants/:tenantId/cases",
    ...protect(verifier, "case.view", { tenantParam: "tenantId" }),
    (_req, res) => {
      res.json({ ok: true });
    }
  );
  app.use((_req, _res, next) => {
    next(notFoundError());
  });
  app.use(errorHandler(silentLogger));
  return app;
}

async function withServer(verifier, run) {
  const server = buildApp(verifier).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function setup() {
  const { jwks, sign, staffClaims } = await createSigner();
  const verifier = createJwtVerifier({ issuer: ISSUER, audience: AUDIENCE, getKey: jwks });
  return { verifier, sign, staffClaims };
}

test("bearerToken accepts only the bearer scheme", () => {
  assert.equal(bearerToken(undefined), null);
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken("Bearer   "), null);
  assert.equal(bearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assert.equal(bearerToken("bearer abc"), "abc");
});

test("a missing token is 401 with the standard envelope", async () => {
  const { verifier } = await setup();
  await withServer(verifier, async (base) => {
    const res = await fetch(`${base}/cases`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_INVALID_TOKEN");
    assert.equal(body.error.category, "authentication");
    assert.equal(body.error.correlation_id, res.headers.get("x-correlation-id"));
  });
});

test("an invalid token is 401 and the reason is not disclosed", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign(staffClaims, { audience: "someone-else" });
    const res = await fetch(`${base}/cases`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_INVALID_TOKEN");
    assert.ok(!JSON.stringify(body).includes("audience"));
  });
});

test("an authenticated caller without the permission is 403", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign({ ...staffClaims, roles: [] }); // authenticated, no permissions
    const res = await fetch(`${base}/cases`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    assert.equal(body.error.category, "authorization");
    assert.equal(body.error.details[0].message, "Permission required: case.view.");
  });
});

test("a caller with the permission is allowed", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign(staffClaims);
    const res = await fetch(`${base}/cases`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });
});

test("tenant isolation: a caller cannot switch tenant via the URL", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign(staffClaims);

    const ownTenant = await fetch(`${base}/tenants/tenant-a/cases`, {
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(ownTenant.status, 200);

    const otherTenant = await fetch(`${base}/tenants/tenant-b/cases`, {
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(otherTenant.status, 403);
    const body = await otherTenant.json();
    assert.equal(body.error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });
});

test("an expired token is 401", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign(staffClaims, { expiresAt: Math.floor(Date.now() / 1000) - 120 });
    const res = await fetch(`${base}/cases`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 401);
  });
});

test("a non-staff identity kind is refused on a staff route", async () => {
  const { verifier, sign, staffClaims } = await setup();
  await withServer(verifier, async (base) => {
    const token = await sign({ ...staffClaims, kind: "partner" });
    const res = await fetch(`${base}/cases`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.category, "authorization");
  });
});
