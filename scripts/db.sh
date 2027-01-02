#!/usr/bin/env bash
#
# Test-only database helper for the TOVARYN CBA-independent schema (ticket B06).
#
#   npm run db:up      start the disposable test PostgreSQL
#   npm run db:migrate apply pending migrations
#   npm run db:reset   drop the schema and re-apply every migration
#   npm run db:verify  reset, then assert the expected tables exist
#   npm run db:down    stop and delete the database container
#
# The database lives on tmpfs inside a loopback-only container. Nothing here is
# production, and it must never be pointed at a shared or real environment.
#
# Alternatively, set DATABASE_URL to run the same migrations against an existing
# PostgreSQL using a local `psql` (no container required). Destructive reset is
# refused unless the target database name ends in `_test`.

set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE_FILE="infra/compose/docker-compose.test.yml"
MIGRATIONS_DIR="db/migrations"
PGUSER="tovaryn_test"
PGDATABASE="tovaryn_test"

EXPECTED_TABLES="tenant staff_user case_record case_comment case_evidence
workflow_instance workflow_task
workflow_approval operational_request operation idempotency_record outbox_event
processed_event audit_event profile_config schema_migrations
notification_template notification_template_version notification_request
notification_delivery notification_receipt
retention_policy retention_policy_version retention_hold
document_type document document_version document_link
branch case_type staff_team staff_team_member
case_task case_link
case_code case_complaint case_contact
crm_assignment crm_code crm_contact crm_customer crm_note crm_planned_contact"

# Two modes:
#   * default        — the disposable container (docker compose), no host psql needed
#   * DATABASE_URL   — an existing PostgreSQL, driven by a local `psql` on PATH
MODE="container"
[ -n "${DATABASE_URL:-}" ] && MODE="direct"

compose() { docker compose -f "$COMPOSE_FILE" "$@"; }

psql_run() {
  if [ "$MODE" = "direct" ]; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 "$@"
  else
    compose exec -T db psql -v ON_ERROR_STOP=1 -U "$PGUSER" -d "$PGDATABASE" "$@"
  fi
}

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}'; fi
}

up() {
  if [ "$MODE" = "direct" ]; then echo "DATABASE_URL is set; no container to start."; return 0; fi
  compose up -d --wait db >/dev/null
  echo "test database ready on 127.0.0.1:54329"
}

down() {
  if [ "$MODE" = "direct" ]; then echo "DATABASE_URL is set; refusing to touch an external database."; return 0; fi
  compose down -v >/dev/null
  echo "test database removed"
}

ensure_up() {
  if [ "$MODE" = "direct" ]; then
    if ! psql "$DATABASE_URL" -tAc 'SELECT 1;' >/dev/null 2>&1; then
      echo "ERROR: cannot connect to DATABASE_URL (is a local psql installed?)" >&2
      exit 1
    fi
    return 0
  fi
  if ! compose ps --status running --services 2>/dev/null | grep -qx db; then
    echo "starting test database..."
    up
  fi
}

migrate() {
  ensure_up
  psql_run -q -c "CREATE TABLE IF NOT EXISTS schema_migrations (
      version    text PRIMARY KEY,
      name       text NOT NULL,
      checksum   text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
  );"

  local applied=0 file version name checksum recorded
  for file in $(ls "$MIGRATIONS_DIR"/*.sql | sort); do
    version="$(basename "$file" .sql)"
    name="$(basename "$file")"
    checksum="$(sha256 "$file")"
    recorded="$(psql_run -tAc "SELECT checksum FROM schema_migrations WHERE version = '$version';")"

    if [ -n "$recorded" ]; then
      if [ "$recorded" != "$checksum" ]; then
        echo "ERROR: $version was already applied but its file changed." >&2
        echo "       Applied migrations are immutable — add a new migration instead." >&2
        exit 1
      fi
      echo "skip  $version (already applied)"
      continue
    fi

    echo "apply $version"
    { cat "$file";
      printf "\nINSERT INTO schema_migrations (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
        "$version" "$name" "$checksum"; } | psql_run -q -1 -f -
    applied=1
  done

  if [ "$applied" -eq 0 ]; then echo "no pending migrations"; fi
}

reset() {
  ensure_up
  local dbname
  dbname="$(psql_run -tAc 'SELECT current_database();')"
  case "$dbname" in
    *_test) : ;;
    *)
      if [ "${TOVARYN_ALLOW_DESTRUCTIVE_DB:-}" != "1" ]; then
        echo "ERROR: refusing to drop the schema on database '$dbname'." >&2
        echo "       Target must end with '_test'. Override deliberately with" >&2
        echo "       TOVARYN_ALLOW_DESTRUCTIVE_DB=1." >&2
        exit 1
      fi
      ;;
  esac
  echo "dropping schema public on '$dbname'"
  psql_run -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
  migrate
}

verify() {
  reset
  local table count
  for table in $EXPECTED_TABLES; do
    count="$(psql_run -tAc "SELECT count(*) FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = '$table';")"
    if [ "$count" != "1" ]; then echo "MISSING TABLE: $table" >&2; exit 1; fi
  done
  echo "OK: rebuilt from an empty database; $(psql_run -tAc 'SELECT count(*) FROM schema_migrations;') migration(s) applied"
}

case "${1:-}" in
  up)      up ;;
  down)    down ;;
  migrate) migrate ;;
  reset)   reset ;;
  verify)  verify ;;
  *) echo "usage: $0 {up|migrate|reset|verify|down}" >&2; exit 2 ;;
esac
