#!/usr/bin/env bash
#
# Off-host encrypted backup of TOVARYN-owned persistent data (ticket B30).
#
# Backs up the db-tovaryn PostgreSQL database only — the TOVARYN-owned schema
# (tenant, staff_user, case_record, operational_request, operation, audit_event,
# outbox_event, external_link, …). Keycloak and Fineract databases are
# vendor/CBA-owned and are NOT backed up here (AGENTS.md CBA boundary;
# docs/07-Database/02-Data_Ownership_Model.md §31).
#
#   TOVARYN_BACKUP_DIR=/off-host/backups scripts/backup.sh
#   TOVARYN_BACKUP_KEY_FILE=/etc/tovaryn/backup.key scripts/backup.sh
#
# The encrypted dump and a JSON manifest are written to TOVARYN_BACKUP_DIR
# (default: ./backups/, off-host relative to the compose project). Old backups
# beyond TOVARYN_BACKUP_RETENTION_COUNT (default: 30) are pruned.
#
# Never back up unencrypted: TOVARYN_BACKUP_KEY_FILE (path to a key file) or
# TOVARYN_BACKUP_KEY (key value) is required. The key must not be stored with
# the backup and must never be committed.
#
set -euo pipefail
# Dumps, keys and manifests are readable by the owner only.
umask 077

cd "$(dirname "$0")/.."

BACKUP_DIR="${TOVARYN_BACKUP_DIR:-./backups}"
RETENTION_COUNT="${TOVARYN_BACKUP_RETENTION_COUNT:-30}"
COMPOSE_FILE="infra/compose/docker-compose.yml"
DB_CONTAINER="db-tovaryn"
DB_NAME="tovaryn"
DB_USER="tovaryn"

# ── Key source (required, never inline in the command line) ───────────────

KEY_FILE="${TOVARYN_BACKUP_KEY_FILE:-}"
KEY_VALUE="${TOVARYN_BACKUP_KEY:-}"

if [ -z "$KEY_FILE" ] && [ -z "$KEY_VALUE" ]; then
  echo "ERROR: TOVARYN_BACKUP_KEY_FILE or TOVARYN_BACKUP_KEY is required." >&2
  echo "       Never back up unencrypted." >&2
  exit 2
fi

if [ -n "$KEY_FILE" ] && [ -n "$KEY_VALUE" ]; then
  echo "ERROR: set only one of TOVARYN_BACKUP_KEY_FILE or TOVARYN_BACKUP_KEY." >&2
  exit 2
fi

if [ -n "$KEY_VALUE" ]; then
  # Write the env-provided key to a temp file so openssl can read it via -pass file:.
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
backup_id() { echo "b30-$(date -u +%Y%m%dT%H%M%SZ)"; }
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

# Ensure the off-host backup directory exists.
mkdir -p "$BACKUP_DIR"

# Compose binary (docker compose or docker-compose).
COMPOSE_BIN="docker compose"
if ! command docker compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
fi

compose() { $COMPOSE_BIN -f "$COMPOSE_FILE" "$@"; }

# ── Pre-flight: confirm the source database is reachable ──────────────────

if ! compose ps --status running --services 2>/dev/null | grep -qx "$DB_CONTAINER"; then
  echo "ERROR: $DB_CONTAINER is not running. Start the stack first:" >&2
  echo "       $COMPOSE_BIN -f $COMPOSE_FILE up -d $DB_CONTAINER" >&2
  exit 1
fi

# ── Backup ────────────────────────────────────────────────────────────────

ID="$(backup_id)"
TS="$(utc_now)"
PLAINTEXT="$BACKUP_DIR/$ID.sql.gz"
ENCRYPTED="$BACKUP_DIR/$ID.sql.gz.enc"
MANIFEST="$BACKUP_DIR/$ID.manifest.json"

echo "[$ID] Dumping $DB_CONTAINER/$DB_NAME..."
# Dump inside the container (pg_dump is a server tool, not required on this host).
compose exec -T "$DB_CONTAINER" \
  pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges \
  | gzip > "$PLAINTEXT"

PLAINTEXT_SHA="$(sha256 "$PLAINTEXT")"

# Rows per table, counted from the dump's own COPY blocks (one row per line in
# COPY text format). The restore must load exactly these counts (issue #144).
ROW_COUNTS="$(gzip -dc "$PLAINTEXT" | awk '
  /^COPY public\./ { t = $2; sub(/^public\./, "", t); n = 0; inblock = 1; next }
  inblock && /^\\\.$/ { printf "%s\"%s\": %d", sep, t, n; sep = ", "; inblock = 0; next }
  inblock { n++ }
')"
PLAINTEXT_SIZE="$(stat -c %s "$PLAINTEXT" 2>/dev/null || stat -f %z "$PLAINTEXT")"

echo "[$ID] Encrypting dump..."
# AES-256-CBC with PBKDF2 key derivation, salted. Key read from a file — never
# appears in the process list or command line.
openssl enc -aes-256-cbc -pbkdf2 -salt \
  -in "$PLAINTEXT" -out "$ENCRYPTED" \
  -pass "file:$KEY_FILE"

ENCRYPTED_SHA="$(sha256 "$ENCRYPTED")"
ENCRYPTED_SIZE="$(stat -c %s "$ENCRYPTED" 2>/dev/null || stat -f %z "$ENCRYPTED")"

# Remove the plaintext dump immediately — only the encrypted artifact remains.
rm -f "$PLAINTEXT"

# Count applied migrations for the manifest.
MIGRATION_COUNT="$(compose exec -T "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tAc \
  "SELECT count(*) FROM schema_migrations;" 2>/dev/null || echo 0)"

RETENTION_EXPIRES="$(date -u -d "+$RETENTION_COUNT days" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
  || date -u -v "+${RETENTION_COUNT}d" +%Y-%m-%dT%H:%M:%SZ)"

cat > "$MANIFEST" <<MANIFEST_EOF
{
  "backup_id": "$ID",
  "timestamp": "$TS",
  "source_container": "$DB_CONTAINER",
  "source_database": "$DB_NAME",
  "source_stack": "tovaryn",
  "encrypted_file": "$(basename "$ENCRYPTED")",
  "plaintext_checksum": "sha256:$PLAINTEXT_SHA",
  "encrypted_checksum": "sha256:$ENCRYPTED_SHA",
  "encryption_method": "openssl-aes-256-cbc-pbkdf2",
  "size_bytes": $ENCRYPTED_SIZE,
  "compression": "gzip",
  "schema_migrations_count": $MIGRATION_COUNT,
  "table_row_counts": { $ROW_COUNTS },
  "retention_expires_at": "$RETENTION_EXPIRES",
  "ticket": "B30"
}
MANIFEST_EOF

echo "[$ID] Backup written: $ENCRYPTED ($ENCRYPTED_SIZE bytes)"
echo "[$ID] Manifest: $MANIFEST"

# ── Retention pruning ─────────────────────────────────────────────────────

# Keep the RETENTION_COUNT most recent backups (by manifest timestamp).
# Restore records (b30-restore-*) are not backups and must not use up the count.
MANIFESTS=()
while IFS= read -r manifest; do MANIFESTS+=("$manifest"); done \
  < <(ls -1 "$BACKUP_DIR"/b30-[0-9]*.manifest.json 2>/dev/null | sort -r)

if [ "${#MANIFESTS[@]}" -gt "$RETENTION_COUNT" ]; then
  for old in "${MANIFESTS[@]:$RETENTION_COUNT}"; do
    OLD_ID="$(basename "$old" .manifest.json)"
    OLD_ENC="$BACKUP_DIR/$OLD_ID.sql.gz.enc"
    echo "[$ID] Pruning expired backup $OLD_ID..."
    rm -f "$OLD_ENC" "$old"
  done
fi

echo "[$ID] Backup complete."
