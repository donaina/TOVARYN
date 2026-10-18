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

set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE_FILE="infra/compose/docker-compose.test.yml"
MIGRATIONS_DIR="db/migrations"
PGUSER="tovaryn_test"
PGDATABASE="tovaryn_test"

EXPECTED_TABLES="tenant staff_user case_record workflow_instance workflow_task
workflow_approval operational_request operation idempotency_record outbox_event
profile_config schema_migrations"

compose() { docker compose -f "$COMPOSE_FILE" "$@"; }
psql_run() { compose exec -T db psql -v ON_ERROR_STOP=1 -U "$PGUSER" -d "$PGDATABASE" "$@"; }

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}'; fi
}

up() { compose up -d --wait db >/dev/null; echo "test database ready on 127.0.0.1:54329"; }
down() { compose down -v >/dev/null; echo "test database removed"; }

ensure_up() {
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
  echo "dropping schema public"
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
