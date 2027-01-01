#!/usr/bin/env bash
#
# Restore an encrypted B30 backup into an ISOLATED throwaway PostgreSQL
# container and prove it is complete (tickets B30, issue #144).
#
#   TOVARYN_BACKUP_DIR=/srv/backups TOVARYN_BACKUP_KEY_FILE=/etc/tovaryn/backup.key \
#     scripts/restore.sh <backup-file|backup-id>
#
# This script never touches the running stack. It does not use Docker Compose
# and never connects to db-tovaryn. The restore target is a new
# `postgres:16-alpine` container started with `--network none` (no network,
# no published port), removed afterwards unless TOVARYN_RESTORE_KEEP=1.
# (The previous version dropped the `public` schema of the live db-tovaryn
# service; see issue #144.) Restoring in place over a live database is an
# operator procedure in ops/runbooks/backup-restore.md, not this script.
#
# Steps, each timed:
#   1. Locate the backup and its manifest.
#   2. Decrypt; check the plaintext checksum against the manifest.
#   3. Start the isolated container.
#   4. Load the dump. Before anything changes it, verify schema_migrations and
#      every table's row count against the manifest (issue #217).
#   5. Apply any migration newer than the backup, then verify the expected
#      tables and external-link integrity.
#   6. Write a restore manifest (timings and results; no data, no secrets).
#
# Portable: GNU/Linux and macOS (bash 3.2, BSD tools). Needs docker, openssl,
# gzip, perl and python3.
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

BACKUP_DIR="${TOVARYN_BACKUP_DIR:-./backups}"
OUT_DIR="${TOVARYN_RESTORE_OUT_DIR:-$BACKUP_DIR}"
IMAGE="${TOVARYN_RESTORE_IMAGE:-postgres:16-alpine}"
KEEP="${TOVARYN_RESTORE_KEEP:-0}"
DB_NAME="tovaryn"
DB_USER="tovaryn"

# ── Key source (required) ─────────────────────────────────────────────────

KEY_FILE="${TOVARYN_BACKUP_KEY_FILE:-}"
KEY_VALUE="${TOVARYN_BACKUP_KEY:-}"
if [ -z "$KEY_FILE" ] && [ -z "$KEY_VALUE" ]; then
  echo "ERROR: TOVARYN_BACKUP_KEY_FILE or TOVARYN_BACKUP_KEY is required." >&2
  exit 2
fi
if [ -n "$KEY_FILE" ] && [ -n "$KEY_VALUE" ]; then
  echo "ERROR: set only one of TOVARYN_BACKUP_KEY_FILE or TOVARYN_BACKUP_KEY." >&2
  exit 2
fi

# ── Helpers ───────────────────────────────────────────────────────────────

now_ms() { perl -MTime::HiRes=time -e 'printf "%d", time * 1000'; }
utc_now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
# Milliseconds to seconds. Kept out of heredocs and $(...): bash 3.2 (macOS)
# mis-parses escaped quotes there.
secs() { awk -v ms="$1" 'BEGIN { printf "%.2f", ms / 1000 }'; }
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

START_MS="$(now_ms)"
RESTORE_ID="b30-restore-$(date -u +%Y%m%dT%H%M%SZ)"
TS="$(utc_now)"
CONTAINER="tovaryn-restore-$(date -u +%Y%m%dt%H%M%S)-$$"
WORK="$(mktemp -d)"
DECRYPTED="$WORK/dump.sql.gz"

cleanup() {
  rm -rf "$WORK"
  if [ "$KEEP" != "1" ]; then docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

if [ -n "$KEY_VALUE" ]; then
  KEY_FILE="$WORK/key"
  printf '%s' "$KEY_VALUE" > "$KEY_FILE"
fi
if [ ! -f "$KEY_FILE" ]; then
  echo "ERROR: backup key file not readable: $KEY_FILE" >&2
  exit 2
fi

# psql inside the isolated container, over its own loopback. The TCP check
# also waits out the image's first-boot init server (socket only).
rpsql() { docker exec -i "$CONTAINER" psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -q "$@"; }
# Single-value queries must not read stdin (no -i): inside a `while read`
# loop, `docker exec -i` would consume the rest of the loop's input.
rscalar() { docker exec "$CONTAINER" psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -q -tAc "$1" </dev/null; }

# ── 1. Locate the backup ──────────────────────────────────────────────────

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  echo "ERROR: usage: $0 <backup-file|backup-id>" >&2
  exit 2
fi
if [ -f "$TARGET" ]; then
  ENCRYPTED="$TARGET"
  MANIFEST="${ENCRYPTED%.sql.gz.enc}.manifest.json"
elif [[ "$TARGET" == b30-* ]]; then
  ENCRYPTED="$BACKUP_DIR/$TARGET.sql.gz.enc"
  MANIFEST="$BACKUP_DIR/$TARGET.manifest.json"
else
  echo "ERROR: unrecognised target '$TARGET' (expected a file path or b30-* backup id)" >&2
  exit 2
fi
for f in "$ENCRYPTED" "$MANIFEST"; do
  if [ ! -f "$f" ]; then echo "ERROR: not found: $f" >&2; exit 1; fi
done

manifest() { python3 -c 'import json,sys; m=json.load(open(sys.argv[1])); v=m.get(sys.argv[2]); print("" if v is None else v)' "$MANIFEST" "$1"; }
BACKUP_ID="$(manifest backup_id)"
echo "[$RESTORE_ID] Restoring $BACKUP_ID into isolated container $CONTAINER"

# Encrypted file must match the manifest before it is even decrypted.
ENC_SHA="sha256:$(sha256 "$ENCRYPTED")"
if [ "$ENC_SHA" != "$(manifest encrypted_checksum)" ]; then
  echo "ERROR: encrypted file checksum does not match the manifest." >&2
  exit 1
fi

# ── 2. Decrypt ────────────────────────────────────────────────────────────

T0="$(now_ms)"
openssl enc -d -aes-256-cbc -pbkdf2 -in "$ENCRYPTED" -out "$DECRYPTED" -pass "file:$KEY_FILE"
if [ "sha256:$(sha256 "$DECRYPTED")" != "$(manifest plaintext_checksum)" ]; then
  echo "ERROR: decrypted dump checksum does not match the manifest." >&2
  exit 1
fi
DECRYPT_MS=$(( $(now_ms) - T0 ))

# ── 3. Isolated container ─────────────────────────────────────────────────

T0="$(now_ms)"
docker run -d --name "$CONTAINER" --network none \
  --label tovaryn.restore="$RESTORE_ID" \
  -e POSTGRES_USER="$DB_USER" -e POSTGRES_DB="$DB_NAME" \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  "$IMAGE" >/dev/null
READY=0
for _ in $(seq 1 90); do
  if docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done
if [ "$READY" != "1" ]; then echo "ERROR: isolated database did not become ready." >&2; exit 1; fi
START_DB_MS=$(( $(now_ms) - T0 ))

# ── 4. Load, and check the content ────────────────────────────────────────

T0="$(now_ms)"
gzip -dc "$DECRYPTED" | rpsql -f - >/dev/null
LOAD_MS=$(( $(now_ms) - T0 ))

LOADED_MIGRATIONS="$(rscalar "SELECT count(*) FROM schema_migrations;")"
T0="$(now_ms)"
FAILS=0
fail() { echo "  FAIL: $1" >&2; FAILS=$((FAILS + 1)); }

EXPECTED_MIGRATIONS="$(manifest schema_migrations_count)"
if [ "$LOADED_MIGRATIONS" != "$EXPECTED_MIGRATIONS" ]; then
  fail "schema_migrations $LOADED_MIGRATIONS, manifest $EXPECTED_MIGRATIONS"
fi

# Every table's row count must equal what the dump contained. Counted before the
# newer migrations run: they add rows, to schema_migrations at least.
TABLES_CHECKED=0
ROWS_TOTAL=0
while read -r table expected; do
  [ -z "$table" ] && continue
  got="$(rscalar "SELECT count(*) FROM public.\"$table\";")"
  if [ "$got" != "$expected" ]; then fail "$table has $got rows, dump had $expected"; fi
  TABLES_CHECKED=$((TABLES_CHECKED + 1))
  ROWS_TOTAL=$((ROWS_TOTAL + got))
done < <(python3 -c 'import json,sys
for t, n in json.load(open(sys.argv[1])).get("table_row_counts", {}).items(): print(t, n)' "$MANIFEST")
EXPECTED_TABLE_COUNT="$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1])).get("table_row_counts", {})))' "$MANIFEST")"
if [ "$EXPECTED_TABLE_COUNT" -eq 0 ]; then fail "manifest has no table_row_counts (backup predates issue #144)"; fi
if [ "$TABLES_CHECKED" -ne "$EXPECTED_TABLE_COUNT" ]; then fail "checked $TABLES_CHECKED of $EXPECTED_TABLE_COUNT tables"; fi

CONTENT_MS=$(( $(now_ms) - T0 ))

# ── 5. Migrations newer than the backup, then the structure ──────────────

APPLIED_AFTER=0
for file in db/migrations/*.sql; do
  version="$(basename "$file" .sql)"
  if [ "$(rscalar "SELECT count(*) FROM schema_migrations WHERE version = '$version';")" = "0" ]; then
    { cat "$file"
      printf "\nINSERT INTO schema_migrations (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
        "$version" "$(basename "$file")" "$(sha256 "$file")"; } | rpsql -f - >/dev/null
    APPLIED_AFTER=$((APPLIED_AFTER + 1))
  fi
done

T0="$(now_ms)"
EXPECTED_TABLES="tenant staff_user case_record case_comment case_evidence
workflow_instance workflow_task workflow_approval operational_request operation
idempotency_record outbox_event processed_event audit_event profile_config
schema_migrations notification_template notification_template_version
notification_request notification_delivery notification_receipt
retention_policy retention_policy_version retention_hold external_link"
for table in $EXPECTED_TABLES; do
  if [ "$(rscalar "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '$table';")" != "1" ]; then
    fail "missing table $table"
  fi
done

# External links: every link points at an existing request or case and names
# a CBA-side id.
DANGLING="$(rscalar "SELECT count(*) FROM external_link el
  WHERE (el.local_entity_type = 'operational_request'
         AND NOT EXISTS (SELECT 1 FROM operational_request r WHERE r.id = el.local_entity_id))
     OR (el.local_entity_type = 'case_record'
         AND NOT EXISTS (SELECT 1 FROM case_record c WHERE c.id = el.local_entity_id))
     OR btrim(el.source_entity_id) = '';")"
[ "$DANGLING" = "0" ] || fail "$DANGLING external links dangling or blank"
LINKS="$(rscalar "SELECT count(*) FROM external_link;")"
VERIFY_MS=$(( CONTENT_MS + $(now_ms) - T0 ))

TOTAL_MS=$(( $(now_ms) - START_MS ))
TOTAL_S="$(secs "$TOTAL_MS")"
if [ "$FAILS" -eq 0 ]; then RESULT="passed"; else RESULT="failed"; fi
LINK_RESULT="failed"; [ "$DANGLING" = "0" ] && LINK_RESULT="passed"

# ── 6. Restore manifest ───────────────────────────────────────────────────

mkdir -p "$OUT_DIR"
RESTORE_MANIFEST="$OUT_DIR/$RESTORE_ID.restore.manifest.json"
cat > "$RESTORE_MANIFEST" <<EOF
{
  "restore_id": "$RESTORE_ID",
  "timestamp": "$TS",
  "backup_id": "$BACKUP_ID",
  "backup_file": "$(basename "$ENCRYPTED")",
  "target": "isolated container ($IMAGE, --network none)",
  "result": "$RESULT",
  "recovery_time_ms": $TOTAL_MS,
  "recovery_time_seconds": $TOTAL_S,
  "phase_ms": { "decrypt": $DECRYPT_MS, "start_database": $START_DB_MS, "load": $LOAD_MS, "verify": $VERIFY_MS },
  "schema_migrations_count": $LOADED_MIGRATIONS,
  "migrations_applied_after_load": $APPLIED_AFTER,
  "tables_row_checked": $TABLES_CHECKED,
  "rows_restored": $ROWS_TOTAL,
  "external_links": $LINKS,
  "external_links_integrity": "$LINK_RESULT",
  "ticket": "B30"
}
EOF

echo "[$RESTORE_ID] $TABLES_CHECKED tables, $ROWS_TOTAL rows, $LINKS external links; migrations $LOADED_MIGRATIONS (+$APPLIED_AFTER applied)"
echo "[$RESTORE_ID] Phases (ms): decrypt $DECRYPT_MS, start $START_DB_MS, load $LOAD_MS, verify $VERIFY_MS"
python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$RESTORE_MANIFEST" || fail "restore manifest is not valid JSON"
echo "[$RESTORE_ID] Restore $RESULT in ${TOTAL_S}s. Manifest: $RESTORE_MANIFEST"
if [ "$FAILS" -gt 0 ]; then
  echo "ERROR: $FAILS restore check(s) failed." >&2
  [ "$KEEP" = "1" ] && echo "       Isolated container kept for inspection: $CONTAINER" >&2
  exit 1
fi
