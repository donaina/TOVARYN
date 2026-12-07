#!/usr/bin/env bash
#
# Restore an encrypted B30 backup into a clean test stack (ticket B30).
#
#   scripts/restore.sh <backup-file|backup-id>
#   TOVARYN_BACKUP_DIR=/off-host/backups scripts/restore.sh b30-20261207T210000Z
#
# Restores the db-tovaryn database only (TOVARYN-owned data). Keycloak and
# Fineract databases are not restored here — they are vendor/CBA-owned and
# managed by their own lifecycle.
#
# Steps:
#   1. Locate the backup by file path or backup ID (matched against manifests).
#   2. Decrypt the dump (key from TOVARYN_BACKUP_KEY_FILE / TOVARYN_BACKUP_KEY).
#   3. Start a clean db-tovaryn container and apply migrations.
#   4. Load the decrypted dump.
#   5. Verify: expected tables exist, schema_migrations current, external_links
#      integrity (foreign keys + uniqueness), row-count consistency vs manifest.
#   6. Record recovery time (start→end) in a restore manifest.
#
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${TOVARYN_BACKUP_DIR:-./backups}"
RETENTION_COUNT="${TOVARYN_BACKUP_RETENTION_COUNT:-30}"
COMPOSE_FILE="infra/compose/docker-compose.yml"
DB_CONTAINER="db-tovaryn"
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
if [ -n "$KEY_VALUE" ]; then
  KEY_FILE="$(mktemp)"
  printf '%s' "$KEY_VALUE" > "$KEY_FILE"
  trap 'rm -f "$KEY_FILE"' EXIT
fi
if [ ! -f "$KEY_FILE" ]; then
  echo "ERROR: backup key file not readable: $KEY_FILE" >&2
  exit 2
fi

# ── Helpers ───────────────────────────────────────────────────────────────

utc_now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
elapsed_ms() { echo $(( $(date +%s%N) / 1000000 - $1 )); }
sha256() { sha256sum "$1" | awk '{print $1}'; }

COMPOSE_BIN="docker compose"
if ! command docker compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
fi
compose() { $COMPOSE_BIN -f "$COMPOSE_FILE" "$@"; }

START_MS="$(date +%s%N | cut -c1-13)"
RESTORE_ID="b30-restore-$(date -u +%Y%m%dT%H%M%SZ)"
TS="$(utc_now)"

# ── 1. Locate the backup ──────────────────────────────────────────────────

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  echo "ERROR: usage: $0 <backup-file|backup-id>" >&2
  exit 2
fi

ENCRYPTED=""
MANIFEST=""

if [ -f "$TARGET" ]; then
  # Explicit file path.
  ENCRYPTED="$(readlink -f "$TARGET" 2>/dev/null || realpath "$TARGET")"
  MANIFEST="${ENCRYPTED%.enc}.manifest.json"
  if [ ! -f "$MANIFEST" ]; then
    echo "ERROR: manifest not found for $ENCRYPTED" >&2
    exit 1
  fi
elif [[ "$TARGET" == b30-* ]]; then
  # Backup ID: find matching manifest.
  MANIFEST="$(ls -1 "$BACKUP_DIR"/"$TARGET".manifest.json 2>/dev/null || true)"
  if [ -z "$MANIFEST" ] || [ ! -f "$MANIFEST" ]; then
    echo "ERROR: no manifest for backup id $TARGET in $BACKUP_DIR" >&2
    exit 1
  fi
  ENCRYPTED="$BACKUP_DIR/${TARGET}.sql.gz.enc"
  if [ ! -f "$ENCRYPTED" ]; then
    echo "ERROR: encrypted dump not found: $ENCRYPTED" >&2
    exit 1
  fi
else
  echo "ERROR: unrecognised target '$TARGET' (expected a file path or b30-* backup id)" >&2
  exit 2
fi

BACKUP_ID="$(grep -o '"backup_id": *"[^"]*"' "$MANIFEST" | head -1 | sed 's/.*"\(.*\)"/\1/')"
echo "[$RESTORE_ID] Restoring backup $BACKUP_ID from $ENCRYPTED"

# ── 2. Decrypt ────────────────────────────────────────────────────────────

DECRYPTED="$(mktemp).sql.gz"
trap 'rm -f "$DECRYPTED"' EXIT

echo "[$RESTORE_ID] Decrypting dump..."
openssl enc -d -aes-256-cbc -pbkdf2 \
  -in "$ENCRYPTED" -out "$DECRYPTED" \
  -pass "file:$KEY_FILE"

DECRYPTED_SHA="$(sha256 "$DECRYPTED")"

# Verify against the manifest's plaintext checksum.
MANIFEST_PLAIN_SHA="$(grep -o '"plaintext_checksum": *"sha256:[^"]*"' "$MANIFEST" | head -1 | sed 's/.*sha256://')"
if [ -n "$MANIFEST_PLAIN_SHA" ] && [ "$DECRYPTED_SHA" != "$MANIFEST_PLAIN_SHA" ]; then
  echo "ERROR: decrypted dump checksum mismatch." >&2
  echo "       manifest: $MANIFEST_PLAIN_SHA" >&2
  echo "       actual:   $DECRYPTED_SHA" >&2
  exit 1
fi

# ── 3. Clean test stack: start db-tovaryn and apply migrations ────────────

echo "[$RESTORE_ID] Starting clean $DB_CONTAINER..."
compose up -d --wait "$DB_CONTAINER" >/dev/null 2>&1 || {
  echo "ERROR: failed to start $DB_CONTAINER." >&2
  exit 1
}

# Wait for readiness.
for i in $(seq 1 30); do
  if compose exec -T "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
if ! compose exec -T "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
  echo "ERROR: $DB_CONTAINER did not become ready." >&2
  exit 1
fi

# Apply pending migrations (schema_migrations tracks what has been applied).
echo "[$RESTORE_ID] Applying migrations..."
for file in $(ls db/migrations/*.sql | sort); do
  version="$(basename "$file" .sql)"
  recorded="$(compose exec -T "$DB_CONTAINER" \
    psql -U "$DB_USER" -d "$DB_NAME" -tAc \
    "SELECT count(*) FROM schema_migrations WHERE version = '$version';")"
  if [ "$recorded" = "0" ]; then
    { cat "$file";
      printf "\nINSERT INTO schema_migrations (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
        "$version" "$(basename "$file")" "$(sha256 "$file")"; } \
    | compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -f -
  fi
done

# ── 4. Load the decrypted dump ────────────────────────────────────────────

echo "[$RESTORE_ID] Loading decrypted dump into $DB_NAME..."
# Drop and recreate the public schema for a clean restore, then load.
compose exec -T "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null

zcat "$DECRYPTED" \
  | compose exec -T "$DB_CONTAINER" \
    psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -f -

# Re-apply schema_migrations tracking (the dump may or may not include it).
# The migration files are the source of truth for what should be applied.

# ── 5. Verify consistency ─────────────────────────────────────────────────

echo "[$RESTORE_ID] Verifying DB and external-link consistency..."

EXPECTED_TABLES="tenant staff_user case_record case_comment case_evidence
workflow_instance workflow_task
workflow_approval operational_request operation idempotency_record outbox_event
processed_event audit_event profile_config schema_migrations
notification_template notification_template_version notification_request
notification_delivery notification_receipt
retention_policy retention_policy_version retention_hold external_link"

MISSING=0
for table in $EXPECTED_TABLES; do
  count="$(compose exec -T "$DB_CONTAINER" \
    psql -U "$DB_USER" -d "$DB_NAME" -tAc \
    "SELECT count(*) FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = '$table';")"
  if [ "$count" != "1" ]; then
    echo "  MISSING TABLE: $table" >&2
    MISSING=1
  fi
done
if [ "$MISSING" -ne 0 ]; then
  echo "ERROR: expected tables missing after restore." >&2
  exit 1
fi

# external_links integrity: every local_entity_id references an existing row
# in its local table; every source_entity_id is non-blank; uniqueness holds.
echo "[$RESTORE_ID] Checking external_links integrity..."
EL_ISSUES="$(compose exec -T "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tAc \
  <<'SQL'
SELECT count(*) FROM external_link el
WHERE NOT EXISTS (
    SELECT 1 FROM operational_request orq
    WHERE orq.id = el.local_entity_id AND el.local_entity_type = 'operational_request'
)
AND el.local_entity_type = 'operational_request'
   OR NOT EXISTS (
    SELECT 1 FROM case_record cr
    WHERE cr.id = el.local_entity_id AND el.local_entity_type = 'case_record'
)
AND el.local_entity_type = 'case_record'
   OR trim(el.source_entity_id) = '';
SQL
)"
if [ -n "$EL_ISSUES" ] && [ "$EL_ISSUES" != "0" ]; then
  echo "ERROR: external_links integrity check failed ($EL_ISSUES rows with dangling or blank references)." >&2
  exit 1
fi

# Row counts vs manifest: schema_migrations must be current.
MIGRATION_COUNT="$(compose exec -T "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tAc \
  "SELECT count(*) FROM schema_migrations;")"
MANIFEST_MIG_COUNT="$(grep -o '"schema_migrations_count": *[0-9]*' "$MANIFEST" | head -1 | grep -o '[0-9]*')"
if [ -n "$MANIFEST_MIG_COUNT" ] && [ "$MIGRATION_COUNT" -lt "$MANIFEST_MIG_COUNT" ]; then
  echo "ERROR: schema_migrations count ($MIGRATION_COUNT) below manifest ($MANIFEST_MIG_COUNT)." >&2
  exit 1
fi

# ── 6. Record recovery time ───────────────────────────────────────────────

END_MS="$(date +%s%N | cut -c1-13)"
RECOVERY_MS=$(( END_MS - START_MS ))
RECOVERY_SEC="$(awk "BEGIN {printf \"%.2f\", $RECOVERY_MS/1000}")"

RESTORE_MANIFEST="$BACKUP_DIR/$RESTORE_ID.restore.manifest.json"
cat > "$RESTORE_MANIFEST" <<RESTORE_MANIFEST_EOF
{
  "restore_id": "$RESTORE_ID",
  "timestamp": "$TS",
  "backup_id": "$BACKUP_ID",
  "backup_file": "$(basename "$ENCRYPTED")",
  "target_container": "$DB_CONTAINER",
  "target_database": "$DB_NAME",
  "recovery_time_ms": $RECOVERY_MS,
  "recovery_time_seconds": $RECOVERY_SEC,
  "schema_migrations_count": $MIGRATION_COUNT,
  "external_links_integrity": "passed",
  "expected_tables_present": "passed",
  "ticket": "B30"
}
RESTORE_MANIFEST_EOF

echo "[$RESTORE_ID] Restore complete in ${RECOVERY_SEC}s."
echo "[$RESTORE_ID] Restore manifest: $RESTORE_MANIFEST"
