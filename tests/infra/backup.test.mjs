import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ── Helpers ──────────────────────────────────────────────────────────────

const BACKUP_ID_RE = /^b30-\d{8}T\d{6}Z$/;
const CHECKSUM_RE = /^sha256:[0-9a-f]+$/;

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), "tovaryn-b30-backup-test-"));
}

function encryptDecryptRoundTrip(key, plaintext) {
  const dir = makeTempDir();
  try {
    const keyFile = join(dir, "key");
    writeFileSync(keyFile, key);
    const plainFile = join(dir, "data.sql");
    writeFileSync(plainFile, plaintext);
    const encFile = join(dir, "data.sql.enc");
    const decFile = join(dir, "data.dec.sql");

    execSync(
      `openssl enc -aes-256-cbc -pbkdf2 -salt -in "${plainFile}" -out "${encFile}" -pass file:"${keyFile}"`
    );
    execSync(
      `openssl enc -d -aes-256-cbc -pbkdf2 -in "${encFile}" -out "${decFile}" -pass file:"${keyFile}"`
    );
    return readFileSync(decFile, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeManifest(dir, id, timestamp, extra = {}) {
  const manifest = {
    backup_id: id,
    timestamp,
    source_container: "db-tovaryn",
    source_database: "tovaryn",
    encrypted_file: `${id}.sql.gz.enc`,
    plaintext_checksum: "sha256:a1b2c3d4e5f67890",
    encrypted_checksum: "sha256:0fedcba987654321",
    encryption_method: "openssl-aes-256-cbc-pbkdf2",
    size_bytes: 1234,
    compression: "gzip",
    schema_migrations_count: 14,
    retention_expires_at: "2026-12-31T21:00:00Z",
    ticket: "B30",
    ...extra,
  };
  const path = join(dir, `${id}.manifest.json`);
  writeFileSync(path, JSON.stringify(manifest));
  writeFileSync(join(dir, `${id}.sql.gz.enc`), "encrypted-bytes");
  return path;
}

// ── Tests ────────────────────────────────────────────────────────────────

test("openssl encrypt/decrypt round-trip preserves plaintext", () => {
  const key = "test-backup-key-do-not-use-in-production-32bytes";
  const plaintext = "COPY tenant (id, code, display_name) FROM stdin;\n";
  const decrypted = encryptDecryptRoundTrip(key, plaintext);
  assert.strictEqual(decrypted, plaintext);
});

test("openssl decryption fails with wrong key", () => {
  const dir = makeTempDir();
  try {
    const keyFile = join(dir, "key");
    writeFileSync(keyFile, "correct-key");
    const plainFile = join(dir, "data.sql");
    writeFileSync(plainFile, "sensitive data");
    const encFile = join(dir, "data.sql.enc");
    execSync(
      `openssl enc -aes-256-cbc -pbkdf2 -salt -in "${plainFile}" -out "${encFile}" -pass file:"${keyFile}"`
    );
    writeFileSync(join(dir, "wrong.key"), "wrong-key");
    assert.throws(() =>
      execSync(
        `openssl enc -d -aes-256-cbc -pbkdf2 -in "${encFile}" -out "${dir}/dec.out" -pass file:"${dir}/wrong.key"`
      )
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backup id follows b30-<timestamp>Z format", () => {
  assert.ok(BACKUP_ID_RE.test("b30-20261207T210000Z"));
  assert.ok(BACKUP_ID_RE.test("b30-20260101T000000Z"));
  assert.ok(!BACKUP_ID_RE.test("b30-20261207"));
  assert.ok(!BACKUP_ID_RE.test("backup-20261207T210000Z"));
});

test("plaintext checksum uses sha256: hex prefix", () => {
  assert.ok(CHECKSUM_RE.test("sha256:a1b2c3d4e5f67890"));
  assert.ok(!CHECKSUM_RE.test("md5:abc"));
  assert.ok(!CHECKSUM_RE.test("sha256:not-hex!"));
});

test("backup manifest contains all required fields with correct types", () => {
  const dir = makeTempDir();
  try {
    const path = writeManifest(dir, "b30-20261207T210000Z", "2026-12-07T21:00:00Z");
    const manifest = JSON.parse(readFileSync(path, "utf8"));

    assert.strictEqual(manifest.ticket, "B30");
    assert.ok(BACKUP_ID_RE.test(manifest.backup_id));
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(manifest.timestamp));
    assert.strictEqual(manifest.source_container, "db-tovaryn");
    assert.strictEqual(manifest.source_database, "tovaryn");
    assert.ok(CHECKSUM_RE.test(manifest.plaintext_checksum));
    assert.ok(CHECKSUM_RE.test(manifest.encrypted_checksum));
    assert.strictEqual(manifest.encryption_method, "openssl-aes-256-cbc-pbkdf2");
    assert.strictEqual(typeof manifest.size_bytes, "number");
    assert.strictEqual(typeof manifest.schema_migrations_count, "number");
    assert.strictEqual(manifest.compression, "gzip");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("retention pruning keeps the N most recent backups", () => {
  const dir = makeTempDir();
  try {
    const retentionCount = 3;
    const timestamps = [
      "2026-12-01T10:00:00Z",
      "2026-12-02T10:00:00Z",
      "2026-12-03T10:00:00Z",
      "2026-12-04T10:00:00Z",
      "2026-12-05T10:00:00Z",
    ];
    for (const ts of timestamps) {
      const id = `b30-${ts.replace(/[-:T]/g, "")}`;
      writeManifest(dir, id, ts);
    }

    const manifests = readdirSync(dir)
      .filter((f) => f.endsWith(".manifest.json"))
      .sort()
      .reverse();

    assert.strictEqual(manifests.length, 5);
    const toKeep = manifests.slice(0, retentionCount);
    const toPrune = manifests.slice(retentionCount);

    assert.strictEqual(toKeep.length, 3);
    assert.strictEqual(toPrune.length, 2);
    assert.ok(toKeep[0].includes("20261205100000Z"));
    assert.ok(toPrune.some((f) => f.includes("20261201100000Z")));
    assert.ok(toPrune.some((f) => f.includes("20261202100000Z")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("manifest filename matches its backup_id", () => {
  const dir = makeTempDir();
  try {
    const id = "b30-20261207T210000Z";
    const path = writeManifest(dir, id, "2026-12-07T21:00:00Z");
    assert.strictEqual(path, join(dir, `${id}.manifest.json`));
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    assert.strictEqual(manifest.backup_id, id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
