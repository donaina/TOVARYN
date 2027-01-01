// Guards on the real backup and restore scripts (issue #144).

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RESTORE = readFileSync(new URL("../../scripts/restore.sh", import.meta.url), "utf8");
const BACKUP = readFileSync(new URL("../../scripts/backup.sh", import.meta.url), "utf8");
const code = (script) => script.split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n");

test("restore never touches the running stack", () => {
  const body = code(RESTORE);
  assert.ok(!/docker compose|docker-compose|compose /.test(body), "no Docker Compose");
  assert.ok(!body.includes("db-tovaryn"), "never names the live database service");
  assert.ok(!/DROP SCHEMA|DROP DATABASE/i.test(body), "never drops a schema");
  assert.ok(body.includes("--network none"), "the restore target has no network");
  const run = body.slice(body.indexOf("docker run"), body.indexOf('"$IMAGE"'));
  assert.ok(run.length > 0 && !/\s-p\s|--publish|-P\b/.test(run), "publishes no port");
  assert.ok(body.includes('docker rm -f "$CONTAINER"'), "removes the throwaway container");
});

test("restore checks every table's row count, not just the first", () => {
  const body = code(RESTORE);
  // A `docker exec -i` inside the read loop swallowed the table list (issue #144).
  assert.match(body, /rscalar\(\) \{ docker exec "\$CONTAINER" [^\n]*<\/dev\/null; \}/);
  assert.ok(body.includes('"$TABLES_CHECKED" -ne "$EXPECTED_TABLE_COUNT"'));
  assert.ok(body.includes('"$LOADED_MIGRATIONS" != "$EXPECTED_MIGRATIONS"'));
  assert.ok(body.includes('"sha256:$(sha256 "$DECRYPTED")" != "$(manifest plaintext_checksum)"'));
  assert.ok(body.includes('"$ENC_SHA" != "$(manifest encrypted_checksum)"'));
});

test("restore compares row counts before newer migrations add rows", () => {
  const body = code(RESTORE);
  // Counted afterwards, an older backup was reported as a failed restore (issue #217).
  const at = (text) => {
    assert.equal(body.split(text).length, 2, `once: ${text}`);
    return body.indexOf(text);
  };
  const order = [
    'gzip -dc "$DECRYPTED" | rpsql',
    '"$LOADED_MIGRATIONS" != "$EXPECTED_MIGRATIONS"',
    '"$got" != "$expected"',
    '"$TABLES_CHECKED" -ne "$EXPECTED_TABLE_COUNT"',
    "for file in db/migrations/*.sql",
    "for table in $EXPECTED_TABLES",
    'DANGLING="$(rscalar'
  ].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("restore stays portable to macOS bash 3.2", () => {
  const body = code(RESTORE);
  assert.ok(!/mapfile|readarray|declare -A|\$\{[A-Za-z_]+,,\}|date \+%s%N|sha256sum "\$1" \| awk '\{print \$1\}'; \}$/m.test(body));
  assert.ok(!/\$\(awk "BEGIN/.test(body), "no escaped-quote awk inside $(...)");
  execFileSync("/bin/bash", ["-n", new URL("../../scripts/restore.sh", import.meta.url).pathname]);
});

test("restore records do not use up the number of backups kept", () => {
  const body = code(BACKUP);
  assert.ok(body.includes('"$BACKUP_DIR"/b30-[0-9]*.manifest.json'), "b30-restore-* records are not backups");
  assert.ok(!/mapfile/.test(body), "runs on macOS bash 3.2");
});

test("document backup copies the database first, and the drill stays apart from the running stack", () => {
  const files = readFileSync(new URL("../../scripts/document-files.sh", import.meta.url), "utf8");
  const part = (name) => files.slice(files.indexOf(`\n${name}() {`), files.indexOf("\n}\n", files.indexOf(`\n${name}() {`)));
  assert.ok(part("backup").indexOf("scripts/backup.sh") < part("backup").indexOf('backup /backup'));
  assert.ok(!part("drill").includes("compose "), "the drill never uses Compose");
  assert.ok(part("drill").includes("--internal") && !/docker run[^\n]* -p |--publish/.test(part("drill")));
  assert.ok(part("drill").includes('"$folder:/backup:ro"'), "the backup is read only");
  const setup = readFileSync(new URL("../../scripts/document-setup.sh", import.meta.url), "utf8");
  assert.ok(setup.includes('if [ -s "$1" ]; then echo "  kept'), "an existing key is never replaced");
  for (const name of ["document-files", "document-setup", "document-store-test"]) {
    execFileSync("/bin/bash", ["-n", new URL(`../../scripts/${name}.sh`, import.meta.url).pathname]);
  }
});

test("backup records per-table row counts and no key location", () => {
  const body = code(BACKUP);
  assert.ok(body.includes('"table_row_counts": { $ROW_COUNTS }'));
  assert.ok(body.includes("/^COPY public\\./"));
  assert.ok(!body.includes('"key_file"'), "the manifest does not say where the key is");
  assert.ok(body.includes("umask 077"));
});
