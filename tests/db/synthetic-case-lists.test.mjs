// The made-up lists of scripts/seed-synthetic-case-lists.sh, against a real PostgreSQL.
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readFileSync } from "node:fs";

import { createCaseListStore } from "../../apps/api/src/persistence/case-list-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "./harness.mjs";

const T = "11111111-1111-1111-1111-111111111111";
const sqlOf = (script) => readFileSync(new URL(`../../scripts/${script}`, import.meta.url), "utf8")
  .split("<<'SQL'\n").slice(1).map((s) => s.split("\nSQL\n")[0].replace(/^\\set.*$/m, "").replaceAll(":tenant", `'${T}'`));
const TABLES = ["branch", "staff_team", "staff_team_member", "case_code", "case_type"];

describe("made-up case lists (PostgreSQL)", { skip: !hasDatabase }, () => {
  const DB = "tovaryn_synthetic_lists_test";
  const [check, load] = sqlOf("seed-synthetic-case-lists.sh");
  let pool;
  const everything = async () => {
    const all = {};
    for (const t of TABLES) all[t] = (await pool.query(`SELECT * FROM ${t} ORDER BY 1, 2, 3`)).rows;
    return all;
  };
  const ready = async () => Object.values((await pool.query(check)).rows[0])[0];

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });

  it("loads once, on the synthetic tenant only, and a second run changes nothing", async () => {
    assert.match(await ready(), /synthetic tenant is not in this database/);
    await pool.query(sqlOf("seed-synthetic-identities.sh")[0]);
    assert.equal(await ready(), "ready");

    await pool.query(load);
    const first = await everything();
    assert.deepEqual(TABLES.map((t) => first[t].length), [2, 2, 4, 17, 5]);
    await pool.query(load);
    assert.deepEqual(await everything(), first);

    const { codes, items } = { codes: await createCaseListStore(pool).codes(T), items: await createCaseListStore(pool).caseTypes(T) };
    assert.ok(Object.values(codes).every((list) => list.length > 1));
    assert.deepEqual(items.find((t) => t.code === "ACCOUNT_QUERY").due_hours, null);
    assert.deepEqual(items.filter((t) => t.restricted).map((t) => t.code), ["SUSPECTED_FRAUD"]);
  });

  it("leaves retired entries and people taken out of a team alone", async () => {
    await pool.query("UPDATE branch SET status = 'RETIRED' WHERE code = 'south'");
    await pool.query("UPDATE staff_team_member SET removed_at = now()");
    const changed = await everything();
    await pool.query(load);
    assert.deepEqual(await everything(), changed);
  });
});
