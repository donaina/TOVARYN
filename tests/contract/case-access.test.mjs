// Fails when code reads cases without the shared rule for who can see one (W5.1).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { permissionsFromRoles, PERMISSIONS, PROVISIONAL_ROLES } from "../../apps/api/src/auth/model.ts";
import { binder, casesFor } from "../../apps/api/src/persistence/case-access.ts";

const roots = ["apps/api/src", "packages", "scripts"].map((dir) => fileURLToPath(new URL(`../../${dir}`, import.meta.url)));
const RULE = "case-access.ts";
/** Writes are guarded by the read that comes before them in the same transaction. */
const READS = /\b(?:FROM|JOIN)\s+(?:ONLY\s+)?"?case_(?:record|comment|evidence|task|link|complaint|contact)\b/gi;
/** Files that read what belongs to a case, after checking the case itself. */
const CHECKED = new Map([["case-annotation-store.ts", 2], ["document-work.ts", 1], ["case-store.ts", 1], ["case-work-store.ts", 5], ["case-history-store.ts", 5], ["case-complaint-store.ts", 5], ["case-summary-store.ts", 3]]);

test("only the shared rule reads the case table", () => {
  const found = new Map();
  for (const root of roots) {
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.(ts|mts|js|mjs)$/.test(file) || /node_modules|dist/.test(file) || path.basename(file) === RULE) continue;
      const source = readFileSync(path.join(root, file), "utf8");
      assert.doesNotMatch(source, /\b(?:FROM|JOIN)\s+(?:ONLY\s+)?"?case_record\b/i, `${file} must use casesFor`);
      const count = source.match(READS)?.length ?? 0;
      if (count > 0) found.set(path.basename(file), count);
    }
  }
  assert.deepEqual(found, CHECKED, "a new read of what belongs to a case must check the case first, then be counted here");
});

test("the rule says no unless the profile says yes", () => {
  const sql = (permissions, branchIds = []) => {
    const values = [];
    return [casesFor({ subject: "s", tenantId: "t", branchIds, permissions }, "t", binder(values)), values];
  };
  const [plain, values] = sql([], []);
  assert.match(plain, /branch_code = ANY/);
  assert.match(plain, /NOT r\.restricted/);
  assert.deepEqual(values, ["t", [], "s", "s"], "the subject as the assigned person, and as a team member");
  assert.doesNotMatch(sql(["case.all_branches"])[0], /branch_code/);
  assert.match(sql(["case.all_branches"])[0], /NOT r\.restricted/);
  assert.match(sql(["case.view_restricted"])[0], /branch_code = ANY/);
  assert.match(casesFor({ subject: "s", tenantId: "other", branchIds: [], permissions: [...PERMISSIONS] }, "t", binder([])), /\(false\)/);
});

test("only the administrator and the extra role reach every branch", () => {
  const holders = (permission) => Object.keys(PROVISIONAL_ROLES).filter((role) => permissionsFromRoles([role]).includes(permission));
  assert.deepEqual(holders("case.all_branches"), ["staff.all_branches", "staff.platform_administrator"]);
  assert.deepEqual([...PROVISIONAL_ROLES["staff.all_branches"]], ["case.all_branches", "crm.all_branches"]);
  assert.deepEqual(holders("case.view_restricted"), ["staff.operations_manager", "staff.compliance_officer", "staff.platform_administrator"]);
});
