import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ── Helpers ──────────────────────────────────────────────────────────────

const RESTORE_ID_RE = /^b30-restore-\d{8}T\d{6}Z$/;

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), "tovaryn-b30-restore-test-"));
}

function writeRestoreManifest(dir, id, backupId, recoveryMs, extra = {}) {
  const manifest = {
    restore_id: id,
    timestamp: "2026-12-07T21:30:00Z",
    backup_id: backupId,
    backup_file: `${backupId}.sql.gz.enc`,
    target_container: "db-tovaryn",
    target_database: "tovaryn",
    recovery_time_ms: recoveryMs,
    recovery_time_seconds: (recoveryMs / 1000).toFixed(2),
    schema_migrations_count: 14,
    external_links_integrity: "passed",
    expected_tables_present: "passed",
    ticket: "B30",
    ...extra,
  };
  const path = join(dir, `${id}.restore.manifest.json`);
  writeFileSync(path, JSON.stringify(manifest));
  return path;
}

// ── Tests ────────────────────────────────────────────────────────────────

test("restore id follows b30-restore-<timestamp>Z format", () => {
  assert.ok(RESTORE_ID_RE.test("b30-restore-20261207T213000Z"));
  assert.ok(RESTORE_ID_RE.test("b30-restore-20260101T000000Z"));
  assert.ok(!RESTORE_ID_RE.test("b30-restore-20261207"));
  assert.ok(!RESTORE_ID_RE.test("restore-20261207T213000Z"));
});

test("restore manifest contains all required fields with correct types", () => {
  const dir = makeTempDir();
  try {
    const path = writeRestoreManifest(
      dir,
      "b30-restore-20261207T213000Z",
      "b30-20261207T210000Z",
      45000
    );
    const manifest = JSON.parse(readFileSync(path, "utf8"));

    assert.strictEqual(manifest.ticket, "B30");
    assert.ok(RESTORE_ID_RE.test(manifest.restore_id));
    assert.ok(/^b30-\d{8}T\d{6}Z$/.test(manifest.backup_id));
    assert.strictEqual(manifest.target_container, "db-tovaryn");
    assert.strictEqual(manifest.target_database, "tovaryn");
    assert.strictEqual(typeof manifest.recovery_time_ms, "number");
    assert.strictEqual(typeof manifest.recovery_time_seconds, "string");
    assert.strictEqual(manifest.external_links_integrity, "passed");
    assert.strictEqual(manifest.expected_tables_present, "passed");
    assert.strictEqual(typeof manifest.schema_migrations_count, "number");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("recovery time is recorded in milliseconds and seconds", () => {
  const dir = makeTempDir();
  try {
    const path = writeRestoreManifest(
      dir,
      "b30-restore-20261207T213000Z",
      "b30-20261207T210000Z",
      123456
    );
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    assert.strictEqual(manifest.recovery_time_ms, 123456);
    assert.strictEqual(manifest.recovery_time_seconds, "123.46");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("expected tables presence check identifies missing tables", () => {
  const expected = ["tenant", "staff_user", "external_link", "schema_migrations"];
  const actual = ["tenant", "staff_user", "schema_migrations"];

  const missing = expected.filter((t) => !actual.includes(t));
  assert.deepStrictEqual(missing, ["external_link"]);
});

test("all expected tables present when none missing", () => {
  const expected = ["tenant", "staff_user", "external_link"];
  const actual = ["tenant", "staff_user", "external_link", "audit_event"];

  const missing = expected.filter((t) => !actual.includes(t));
  assert.deepStrictEqual(missing, []);
});

test("external_links integrity fails on dangling local reference", () => {
  // Simulated rows: external_link references an operational_request that does not exist.
  const links = [
    { local_entity_type: "operational_request", local_entity_id: "req-1", source_entity_id: "cba-1" },
    { local_entity_type: "case_record", local_entity_id: "case-1", source_entity_id: "cba-2" },
  ];
  const existingRequests = new Set(["req-2"]);
  const existingCases = new Set(["case-1"]);

  const issues = links.filter((link) => {
    if (link.local_entity_type === "operational_request") {
      return !existingRequests.has(link.local_entity_id);
    }
    if (link.local_entity_type === "case_record") {
      return !existingCases.has(link.local_entity_id);
    }
    return true;
  });

  assert.deepStrictEqual(issues, [links[0]]);
});

test("external_links integrity fails on blank source_entity_id", () => {
  const links = [
    { local_entity_type: "operational_request", local_entity_id: "req-1", source_entity_id: "cba-1" },
    { local_entity_type: "operational_request", local_entity_id: "req-2", source_entity_id: "" },
  ];
  const existingRequests = new Set(["req-1", "req-2"]);

  const issues = links.filter((link) => {
    if (link.local_entity_type === "operational_request") {
      return !existingRequests.has(link.local_entity_id) || link.source_entity_id.trim() === "";
    }
    return false;
  });

  assert.deepStrictEqual(issues, [links[1]]);
});

test("restore manifest files are discoverable by restore id", () => {
  const dir = makeTempDir();
  try {
    const id = "b30-restore-20261207T213000Z";
    const path = writeRestoreManifest(dir, id, "b30-20261207T210000Z", 1000);
    assert.strictEqual(path, join(dir, `${id}.restore.manifest.json`));

    const files = readdirSync(dir).filter((f) => f.endsWith(".restore.manifest.json"));
    assert.strictEqual(files.length, 1);
    assert.ok(files[0].includes(id));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
