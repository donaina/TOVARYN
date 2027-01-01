// B08b: the Keycloak realm import must produce tokens the API verifier and
// authorization model accept, and must not weaken the login surface.
// A local Keycloak 26 import and token round-trip were run when this was
// written; this test keeps the file from drifting from the API's contract.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PROVISIONAL_ROLES } from "../../apps/api/src/auth/model.ts";
import { DEFAULT_CLAIM_MAPPING } from "../../apps/api/src/auth/verify.ts";

const realmText = readFileSync(new URL("../../infra/keycloak/import/tovaryn-realm.json", import.meta.url), "utf8");
const realm = JSON.parse(realmText);
const seed = readFileSync(new URL("../../scripts/seed-synthetic-identities.sh", import.meta.url), "utf8");
const client = (id) => realm.clients.find((c) => c.clientId === id);

test("realm roles are exactly the API's provisional roles", () => {
  assert.deepEqual(realm.roles.realm.map((r) => r.name).sort(), Object.keys(PROVISIONAL_ROLES).sort());
});

test("the web client is public, PKCE S256, authorization code only", () => {
  const web = client("tovaryn-web");
  assert.equal(web.publicClient, true);
  assert.equal(web.standardFlowEnabled, true);
  assert.equal(web.implicitFlowEnabled, false);
  assert.equal(web.directAccessGrantsEnabled, false, "no password grant for browsers");
  assert.equal(web.attributes["pkce.code.challenge.method"], "S256");
  assert.ok(web.redirectUris.every((u) => u.startsWith("${TOVARYN_PUBLIC_ORIGIN}/")), "no wildcard origins");
});

test("tokens carry the claims the API verifier reads, with the API audience", () => {
  for (const id of ["tovaryn-web", "tovaryn-e2e"]) {
    const mappers = client(id).protocolMappers;
    const byClaim = Object.fromEntries(mappers.filter((m) => m.config["claim.name"]).map((m) => [m.config["claim.name"], m]));
    for (const claim of [DEFAULT_CLAIM_MAPPING.tenantId, DEFAULT_CLAIM_MAPPING.branchIds, DEFAULT_CLAIM_MAPPING.roles, DEFAULT_CLAIM_MAPPING.kind]) {
      assert.ok(byClaim[claim], `${id} maps ${claim}`);
      assert.equal(byClaim[claim].config["access.token.claim"], "true");
    }
    assert.equal(byClaim.kind.config["claim.value"], "staff");
    const audience = mappers.find((m) => m.protocolMapper === "oidc-audience-mapper");
    assert.equal(audience.config["included.client.audience"], "tovaryn-api");
  }
});

test("the password-grant client is confidential and labelled synthetic-only", () => {
  const e2e = client("tovaryn-e2e");
  assert.equal(e2e.publicClient, false);
  assert.equal(e2e.directAccessGrantsEnabled, true);
  assert.match(e2e.name, /Synthetic E2E only/);
  assert.equal(e2e.secret, "${TOVARYN_E2E_CLIENT_SECRET}");
});

test("no literal secret or password is committed", () => {
  for (const c of realm.clients) {
    if (c.secret !== undefined) assert.match(c.secret, /^\$\{[A-Z0-9_]+\}$/, `${c.clientId} secret is a placeholder`);
  }
  for (const u of realm.users) {
    for (const cred of u.credentials) assert.equal(cred.value, "${TOVARYN_SYNTHETIC_USER_PASSWORD}");
  }
});

test("synthetic users are separate maker, checker and compliance identities seeded with matching subjects", () => {
  const roles = Object.fromEntries(realm.users.map((u) => [u.username, u.realmRoles]));
  assert.deepEqual(roles, {
    "synthetic.maker": ["staff.operations_officer"],
    "synthetic.checker": ["staff.operations_manager", "staff.all_branches"],
    "synthetic.compliance": ["staff.compliance_officer"]
  });
  assert.ok(!realm.users.some((u) => u.realmRoles.includes("staff.platform_administrator")));
  for (const u of realm.users) {
    assert.ok(seed.includes(`'${u.id}'`), `seed creates staff_user for ${u.username}`);
    assert.equal(u.attributes.tenant_id[0], "11111111-1111-1111-1111-111111111111");
    assert.match(u.email, /@example\.test$/);
  }
});

test("login hardening: no self-registration, brute-force protection, short access tokens", () => {
  assert.equal(realm.registrationAllowed, false);
  assert.equal(realm.bruteForceProtected, true);
  assert.ok(realm.accessTokenLifespan <= 300);
  assert.equal(realm.revokeRefreshToken, true);
  assert.match(realm.passwordPolicy, /length\(12\)/);
});

test("the synthetic staff have the branches, and the smoke checks open a case type, that the made-up lists load", () => {
  const read = (path) => readFileSync(new URL(`../../scripts/${path}`, import.meta.url), "utf8");
  const lists = read("seed-synthetic-case-lists.sh");
  const branches = Object.fromEntries(realm.users.map((u) => [u.username, u.attributes.branch_ids]));
  assert.deepEqual(branches, { "synthetic.maker": ["north"], "synthetic.checker": [], "synthetic.compliance": ["north", "south"] });
  for (const u of realm.users.filter((x) => x.attributes.branch_ids.length > 0)) {
    assert.ok(lists.includes(`branches ${u.id} ${u.username} '${JSON.stringify(u.attributes.branch_ids)}'`), u.username);
  }
  for (const script of ["auth-smoke.sh", "web-login-smoke.sh", "journeys-smoke.mjs", "load-probe.mjs", "document-capacity.mjs"]) {
    const types = [...read(`ci/${script}`).matchAll(/"?case_type"?: ?"([A-Z_]+)"/g)].map((m) => m[1]);
    assert.ok(types.length > 0 && types.every((t) => t === "ACCOUNT_QUERY"), `${script}: ${types}`);
  }
});
