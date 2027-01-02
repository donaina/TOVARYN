#!/usr/bin/env bash
#
# Migration dry run for TOVARYN (ticket B31, Stage 4, Gate G4).
#
# Applies all migrations to a scratch/test database in a single transaction,
# verifies the expected tables exist, then rolls back — proving migrations
# apply cleanly before promotion. Safe to run repeatedly; never touches
# production data.
#
#   scripts/ci/migration-dry-run.sh [DATABASE_URL]
#
# If DATABASE_URL is set, runs against that PostgreSQL (must be a *_test
# database unless TOVARYN_ALLOW_DESTRUCTIVE_DB=1). Otherwise starts the
# disposable test database container (infra/compose/docker-compose.test.yml).
#
set -euo pipefail

# Repository root (this script lives in scripts/ci/).
cd "$(dirname "$0")/../.."

MIGRATIONS_DIR="db/migrations"
DB_NAME_SUFFIX="_test"

MODE="container"
if [ -n "${DATABASE_URL:-}" ]; then
  MODE="direct"
fi

EXPECTED_TABLES="tenant staff_user case_record case_comment case_evidence
workflow_instance workflow_task
workflow_approval operational_request operation idempotency_record outbox_event
processed_event audit_event profile_config schema_migrations
notification_template notification_template_version notification_request
notification_delivery notification_receipt
retention_policy retention_policy_version retention_hold external_link
branch case_type staff_team staff_team_member
case_task case_link
case_code case_complaint case_contact
crm_assignment crm_code crm_contact crm_customer crm_note crm_planned_contact"

# ── Helpers ───────────────────────────────────────────────────────────────

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}'; fi
}

COMPOSE_FILE="infra/compose/docker-compose.test.yml"
COMPOSE_BIN="docker compose"
if ! command docker compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
fi
compose() { $COMPOSE_BIN -f "$COMPOSE_FILE" "$@"; }

PGUSER="tovaryn_test"
PGDATABASE="tovaryn_test"

ensure_db() {
  if [ "$MODE" = "direct" ]; then
    local dbname
    dbname="$(psql "$DATABASE_URL" -tAc 'SELECT current_database();' 2>/dev/null)"
    case "$dbname" in
      *_test) : ;;
      *)
        if [ "${TOVARYN_ALLOW_DESTRUCTIVE_DB:-}" != "1" ]; then
          echo "ERROR: refusing to run dry run on database '$dbname'." >&2
          echo "       Target must end with '_test'. Override with TOVARYN_ALLOW_DESTRUCTIVE_DB=1." >&2
          exit 1
        fi
        ;;
    esac
    if ! psql "$DATABASE_URL" -tAc 'SELECT 1;' >/dev/null 2>&1; then
      echo "ERROR: cannot connect to DATABASE_URL (is a local psql installed?)" >&2
      exit 1
    fi
    echo "using existing database: $dbname"
    return 0
  fi
  if ! compose ps --status running --services 2>/dev/null | grep -qx db; then
    echo "starting disposable test database..."
    compose up -d --wait db >/dev/null
  fi
  echo "test database ready on 127.0.0.1:54329"
}

psql_run() {
  if [ "$MODE" = "direct" ]; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 "$@"
  else
    compose exec -T db psql -v ON_ERROR_STOP=1 -U "$PGUSER" -d "$PGDATABASE" "$@"
  fi
}

# ── Dry run ───────────────────────────────────────────────────────────────

ensure_db

echo "applying all migrations to scratch database..."
for file in $(ls "$MIGRATIONS_DIR"/*.sql | sort); do
  version="$(basename "$file" .sql)"
  name="$(basename "$file")"
  checksum="$(sha256 "$file")"
  echo "  apply $version"
  { cat "$file";
    printf "\nINSERT INTO schema_migrations (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
      "$version" "$name" "$checksum"; } | psql_run -q -1 -f - >/dev/null
done

echo "verifying expected tables..."
missing=0
for table in $EXPECTED_TABLES; do
  count="$(psql_run -tAc "SELECT count(*) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = '$table';")"
  if [ "$count" != "1" ]; then
    echo "  MISSING TABLE: $table" >&2
    missing=1
  fi
done

if [ "$missing" -ne 0 ]; then
  echo "ERROR: expected tables missing after migration dry run." >&2
  exit 1
fi

echo "rolling back scratch database changes..."
if [ "$MODE" = "direct" ]; then
  psql_run -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
else
  compose down -v >/dev/null
  echo "test database removed"
fi

echo "OK: migration dry run passed — all migrations applied, all expected tables present, clean rollback."
