// Fails when code reads customer records without the shared rule for who can see one (W5, CRM steps 1 to 3).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { permissionsFromRoles, PROVISIONAL_ROLES } from "../../apps/api/src/auth/model.ts";
import { binder } from "../../apps/api/src/persistence/case-access.ts";
import { notesFor } from "../../apps/api/src/persistence/crm-access.ts";

const roots = ["apps", "packages", "scripts"].map((dir) => fileURLToPath(new URL(`../../${dir}`, import.meta.url)));

test("only the shared rule reads notes, contacts and customer records", () => {
  let seen = 0;
  for (const root of roots) {
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.(ts|tsx|mts|js|mjs)$/.test(file) || /node_modules|dist|\.next/.test(file)) continue;
      const reads = readFileSync(path.join(root, file), "utf8").match(/\b(?:FROM|JOIN|USING)\s+(?:ONLY\s+)?"?crm_(?:note|contact|planned_contact|customer|assignment)\b/gi) ?? [];
      if (path.basename(file) === "crm-access.ts") seen += reads.length;
      else assert.deepEqual(reads, [], `${file} must use crm-access.ts`);
    }
  }
  assert.equal(seen, 16, "a new read in crm-access.ts must be checked against permissions.md, then counted here");
});

test("the rule says no unless the profile says yes", () => {
  const base = ["crm.view", "customer.read"];
  const sql = (permissions, tenantId = "t") => notesFor({ subject: "s", tenantId, branchIds: [], permissions }, "t", binder([]));
  assert.match(sql(base), /\(true AND \(NOT EXISTS/);
  for (const missing of base) assert.match(sql(base.filter((p) => p !== missing)), /\(false AND/, `without ${missing}`);
  assert.match(sql([...base, "crm.all_branches", "crm.view_restricted"], "other"), /\(false\) AS visible, \(false\) AS readable/);
  assert.match(sql([...base, "crm.all_branches"]), /r\.level = 'STANDARD'/, "every branch is not every note");
  assert.match(sql([...base, "crm.view_restricted"]), /branch_code = ANY/, "restricted notes are still of one's branches");
});

test("each role holds what the owner accepted", () => {
  const holders = (permission) => Object.keys(PROVISIONAL_ROLES).filter((role) => permissionsFromRoles([role]).includes(permission));
  const [officer, manager, all, admin] = ["staff.operations_officer", "staff.operations_manager", "staff.all_branches", "staff.platform_administrator"];
  assert.deepEqual(holders("crm.view"), [officer, manager, admin]);
  assert.deepEqual(holders("crm.record"), [officer, manager, admin]);
  assert.deepEqual(holders("crm.assign"), [manager, admin]);
  assert.deepEqual(holders("crm.view_restricted"), [manager, admin]);
  assert.deepEqual(holders("crm.all_branches"), [all, admin]);
});
