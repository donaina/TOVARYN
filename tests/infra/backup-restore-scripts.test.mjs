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

test("restore stays portable to macOS bash 3.2", () => {
  const body = code(RESTORE);
  assert.ok(!/mapfile|readarray|declare -A|\$\{[A-Za-z_]+,,\}|date \+%s%N|sha256sum "\$1" \| awk '\{print \$1\}'; \}$/m.test(body));
  assert.ok(!/\$\(awk "BEGIN/.test(body), "no escaped-quote awk inside $(...)");
  execFileSync("/bin/bash", ["-n", new URL("../../scripts/restore.sh", import.meta.url).pathname]);
});

test("backup records per-table row counts and no key location", () => {
  const body = code(BACKUP);
  assert.ok(body.includes('"table_row_counts": { $ROW_COUNTS }'));
  assert.ok(body.includes("/^COPY public\\./"));
  assert.ok(!body.includes('"key_file"'), "the manifest does not say where the key is");
  assert.ok(body.includes("umask 077"));
});
