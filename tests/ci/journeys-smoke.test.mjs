// Static guards for the VPS journey runner and the synthetic CBA seed (issue #140).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const RUNNER = readFileSync(new URL("../../scripts/ci/journeys-smoke.mjs", import.meta.url), "utf8");
const SEED = readFileSync(new URL("../../scripts/seed-synthetic-fineract.mjs", import.meta.url), "utf8");

test("the journey runner makes no CBA write unless --writes is given", () => {
  assert.ok(RUNNER.includes('const WRITES = process.argv.includes("--writes");'));
  // Without --writes every maker-checker request is rejected before approval.
  const noWrites = RUNNER.indexOf("if (!WRITES) {");
  const approve = RUNNER.indexOf('"Synthetic journey run with CBA writes"');
  assert.ok(noWrites > 0 && approve > noWrites, "the reject branch returns before any approval");
});

test("the journey runner only targets this host's loopback ingress and prints no secret", () => {
  assert.ok(RUNNER.includes('hostname !== "127.0.0.1"'));
  assert.ok(!/console\.(log|error)\([^)]*(SECRET|PASSWORD|access_token|Bearer)/.test(RUNNER));
});

test("the CBA seed uses the API only, synthetic records, and is rerunnable", () => {
  assert.ok(!/postgres|psql|jdbc|mysql/i.test(SEED), "never touches the database");
  assert.ok(SEED.includes("redirect: \"error\""));
  for (const marker of ["tovaryn-synth-c001", "+2348000000101", 'shortName: "TVSY"']) assert.ok(SEED.includes(marker));
  // Matches existing records before creating.
  assert.ok(SEED.includes("clients?externalId=") && SEED.includes("p.shortName === PRODUCT.shortName"));
  // No money movement, approval or activation of accounts.
  assert.ok(!/command=(approve|activate|deposit)|transactions/.test(SEED));
  assert.ok(!/console\.log\([^)]*auth/.test(SEED) && !SEED.includes("stdout.write(auth"));
});
