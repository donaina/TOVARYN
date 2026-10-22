import test from "node:test";
import assert from "node:assert/strict";

import { authorize, branchAllowed, isSelfApproval, tenantAllowed } from "../../apps/api/src/auth/authorize.ts";
import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: "tenant-a",
    branchIds: [],
    roles: [],
    permissions: ["case.view"],
    expiresAt: 0,
    kind: "staff",
    ...overrides
  };
}

test("deny by default: a missing permission is refused", () => {
  const decision = authorize(principal(), { permission: "case.close" });
  assert.deepEqual(decision, { allowed: false, reason: "missing_permission" });
});

test("an explicitly granted permission is allowed", () => {
  assert.deepEqual(authorize(principal(), { permission: "case.view" }), { allowed: true });
});

test("tenant isolation: another tenant's object is refused", () => {
  const decision = authorize(principal(), { permission: "case.view", tenantId: "tenant-b" });
  assert.deepEqual(decision, { allowed: false, reason: "tenant_mismatch" });
});

test("a tenant-less principal needs platform.cross_tenant to cross tenants", () => {
  const platform = principal({ tenantId: null });
  assert.equal(tenantAllowed(platform, "tenant-b"), false);

  const privileged = principal({ tenantId: null, permissions: ["case.view", "platform.cross_tenant"] });
  assert.equal(tenantAllowed(privileged, "tenant-b"), true);
  assert.deepEqual(authorize(privileged, { permission: "case.view", tenantId: "tenant-b" }), { allowed: true });
});

test("branch scope restricts only when a scope is declared", () => {
  assert.equal(branchAllowed(principal(), "branch-9"), true);
  const scoped = principal({ branchIds: ["branch-1"] });
  assert.equal(branchAllowed(scoped, "branch-9"), false);
  assert.deepEqual(authorize(scoped, { permission: "case.view", branchId: "branch-9" }), {
    allowed: false,
    reason: "out_of_scope_branch"
  });
});

test("permission is checked before tenant and branch", () => {
  const decision = authorize(principal({ permissions: [] }), {
    permission: "case.close",
    tenantId: "tenant-b",
    branchId: "branch-9"
  });
  assert.equal(decision.reason, "missing_permission");
});

test("roles expand into permissions", () => {
  const manager = permissionsFromRoles(["staff.operations_manager"]);
  assert.ok(manager.includes("workflow.approve"));
  assert.ok(manager.includes("request.assign"));
  assert.deepEqual(permissionsFromRoles(["not.a.role"]), []);
});

test("maker and checker must be different people", () => {
  assert.equal(isSelfApproval("staff-1", "staff-1"), true);
  assert.equal(isSelfApproval("staff-1", "staff-2"), false);
});
