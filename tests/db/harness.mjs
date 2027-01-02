// Shared harness for the database-backed tests (ticket B13b).
//
// These tests need a real PostgreSQL: the whole point of the store is a
// compare-and-swap, and a fake would prove nothing about it. They are therefore
// NOT part of `npm test`; run them with `npm run test:db` and a DATABASE_URL.
//
// Each run creates its own scratch database, applies the real migrations from
// db/migrations in filename order, and drops it afterwards. The name always ends
// in `_test` so it matches the destructive-reset guard in scripts/db.sh.
//
// Nothing here is production. Point DATABASE_URL at a disposable server only.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const { Client, Pool } = pg;

export const DATABASE_URL = process.env.DATABASE_URL ?? null;
export const hasDatabase = DATABASE_URL !== null;

const MIGRATIONS_DIR = fileURLToPath(new URL("../../db/migrations/", import.meta.url));

/** Refuse to build identifiers out of anything but a safe literal. */
function safeIdentifier(name) {
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`scratch database name must be lowercase [a-z0-9_] and end in _test: ${name}`);
  }
  return name;
}

/** The maintenance database on the same server, used to create/drop scratch DBs. */
function adminConnectionString() {
  const url = new URL(DATABASE_URL);
  url.pathname = "/postgres";
  return url.toString();
}

function connectionStringFor(name) {
  const url = new URL(DATABASE_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

async function withAdmin(fn) {
  const client = new Client({ connectionString: adminConnectionString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Create an empty scratch database and return a pool connected to it. */
export async function createScratchDatabase(name) {
  const safe = safeIdentifier(name);
  await withAdmin(async (client) => {
    // WITH (FORCE) so a previous failed run cannot wedge the next one.
    await client.query(`DROP DATABASE IF EXISTS ${safe} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${safe}`);
  });
  return new Pool({ connectionString: connectionStringFor(safe) });
}

export async function dropScratchDatabase(name) {
  const safe = safeIdentifier(name);
  await withAdmin(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${safe} WITH (FORCE)`);
  });
}

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

/**
 * Reset the TOVARYN tables between tests.
 *
 * `audit_event` refuses TRUNCATE (§38/§39), and `TRUNCATE tenant … CASCADE`
 * reaches it through its foreign keys. These tests run as the table owner, which
 * can disable the guard for fixture setup — exactly the owner-level capability
 * production must withhold (see 0006). The guard is restored immediately, and
 * the scratch database is dropped at the end of the run.
 *
 * `tables` is a fixed, test-authored list; the pattern check keeps it that way.
 */
/**
 * Append-only tables whose mutation triggers would otherwise block a test reset.
 * `ALTER TABLE IF EXISTS` keeps this working when a test stops before the table
 * has been created (the migration test runs subsets of the migrations).
 */
const APPEND_ONLY_TABLES = [
  "audit_event",
  "branch",
  "case_type",
  "staff_team",
  "staff_team_member",
  "case_task",
  "case_link",
  "case_code",
  "case_complaint",
  "case_contact",
  "crm_code",
  "crm_assignment",
  "crm_contact",
  "crm_planned_contact",
  "crm_customer",
  "crm_note",
  "case_comment",
  "case_evidence",
  "document",
  "document_version",
  "document_link",
  "notification_delivery",
  "notification_receipt",
  "notification_template_version",
  "retention_policy_version",
  "retention_hold"
];

export async function truncateAll(pool, tables) {
  if (!/^[a-z_]+(\s*,\s*[a-z_]+)*$/.test(tables)) {
    throw new Error(`refusing to truncate an unexpected table list: ${tables}`);
  }

  for (const table of APPEND_ONLY_TABLES) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} DISABLE TRIGGER USER`);
  }
  try {
    await pool.query(`TRUNCATE ${tables} CASCADE`);
  } finally {
    for (const table of APPEND_ONLY_TABLES) {
      await pool.query(`ALTER TABLE IF EXISTS ${table} ENABLE TRIGGER USER`);
    }
  }
}

/**
 * Apply migrations in filename order. `only` filters them, which is how the
 * migration test reproduces "a database that already has 0001 data".
 */
export async function applyMigrations(pool, only = null) {
  const applied = [];
  for (const file of migrationFiles()) {
    if (only !== null && !only(file)) continue;
    await pool.query(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    applied.push(file);
  }
  return applied;
}
