import test from "node:test";
import assert from "node:assert/strict";

import { createJwtVerifier } from "../../apps/api/src/auth/verify.ts";
import { AUDIENCE, ISSUER, createSigner } from "./token-fixture.mjs";

function verifierFor(jwks) {
  return createJwtVerifier({ issuer: ISSUER, audience: AUDIENCE, getKey: jwks });
}

test("a valid token yields a principal with role-derived permissions", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  const principal = await verifierFor(jwks).verify(await sign(staffClaims));

  assert.equal(principal.subject, "staff-1");
  assert.equal(principal.tenantId, "tenant-a");
  assert.deepEqual(principal.branchIds, ["branch-1"]);
  assert.equal(principal.kind, "staff");
  assert.ok(principal.permissions.includes("workflow.approve"));
  assert.ok(principal.permissions.includes("case.assign"));
  assert.ok(typeof principal.expiresAt === "number");
});

test("explicit permissions are unioned with role-derived ones", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  const principal = await verifierFor(jwks).verify(
    await sign({ ...staffClaims, roles: [], permissions: ["case.view", "not.a.permission"] })
  );
  assert.deepEqual(principal.permissions, ["case.view"]);
});

test("a token from another issuer is rejected", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  await assert.rejects(async () => verifierFor(jwks).verify(await sign(staffClaims, { issuer: "https://evil.test" })));
});

test("a token for another audience is rejected", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  await assert.rejects(async () => verifierFor(jwks).verify(await sign(staffClaims, { audience: "other-api" })));
});

test("an expired token is rejected", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  const expired = Math.floor(Date.now() / 1000) - 120;
  await assert.rejects(async () => verifierFor(jwks).verify(await sign(staffClaims, { expiresAt: expired })));
});

test("a token signed by a foreign key is rejected", async () => {
  const { jwks, sign, staffClaims, foreignKey } = await createSigner();
  await assert.rejects(async () => verifierFor(jwks).verify(await sign(staffClaims, { signWith: foreignKey })));
});

test("a token with no subject is rejected", async () => {
  const { jwks, sign, staffClaims } = await createSigner();
  await assert.rejects(async () => verifierFor(jwks).verify(await sign(staffClaims, { subject: "" })));
});

test("claim names are configurable", async () => {
  const { jwks, sign } = await createSigner();
  const verifier = createJwtVerifier({
    issuer: ISSUER,
    audience: AUDIENCE,
    getKey: jwks,
    claimMapping: { tenantId: "bank_id", roles: "realm_roles" }
  });
  const principal = await verifier.verify(
    await sign({ bank_id: "tenant-z", realm_roles: ["staff.compliance_officer"] })
  );
  assert.equal(principal.tenantId, "tenant-z");
  assert.ok(principal.permissions.includes("document.verify"));
});
