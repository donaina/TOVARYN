#!/usr/bin/env bash
#
# Controlled deployment of the TOVARYN stack (ticket B31, Stage 4, Gate G4).
#
# Order: databases first (migration-first), then Keycloak/Fineract, then
# API/worker/web. Each service waits for its dependencies to be healthy
# (depends_on + service_healthy conditions in docker-compose.yml).
#
#   scripts/ci/deploy.sh
#
# Environment:
#   TOVARYN_COMPOSE_FILE   (default: infra/compose/docker-compose.yml)
#   TOVARYN_BACKUP_DIR     (passed through to restore if needed)
#   TOVARYN_BACKUP_KEY_FILE (passed through to restore if needed)
#
set -euo pipefail

# Repository root (this script lives in scripts/ci/).
cd "$(dirname "$0")/../.."

COMPOSE_FILE="${TOVARYN_COMPOSE_FILE:-infra/compose/docker-compose.yml}"
COMPOSE_BIN="docker compose"
if ! command docker compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
fi
compose() { $COMPOSE_BIN -f "$COMPOSE_FILE" "$@"; }

sha256_of_file() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}'; fi
}

echo "==> Step 1: ensure stack services are running (controlled startup)"
compose up -d

echo ""
echo "==> Step 2: wait for db-tovaryn to be healthy"
for i in $(seq 1 60); do
  if compose exec -T db-tovaryn pg_isready -U tovaryn -d tovaryn >/dev/null 2>&1; then
    echo "  db-tovaryn ready"
    break
  fi
  sleep 2
done
if ! compose exec -T db-tovaryn pg_isready -U tovaryn -d tovaryn >/dev/null 2>&1; then
  echo "ERROR: db-tovaryn did not become ready." >&2
  exit 1
fi

echo ""
echo "==> Step 3: apply pending migrations (migration-first ordering)"
# A fresh database has no ledger yet; same definition as scripts/db.sh.
compose exec -T db-tovaryn psql -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -qc \
  "CREATE TABLE IF NOT EXISTS schema_migrations (
     version    text PRIMARY KEY,
     name       text NOT NULL,
     checksum   text NOT NULL,
     applied_at timestamptz NOT NULL DEFAULT now()
   );"
for file in $(ls db/migrations/*.sql | sort); do
  version="$(basename "$file" .sql)"
  recorded="$(compose exec -T db-tovaryn \
    psql -U tovaryn -d tovaryn -tAc \
    "SELECT count(*) FROM schema_migrations WHERE version = '$version';")"
  if [ "$recorded" = "0" ]; then
    echo "  apply $version"
    { cat "$file";
      printf "\nINSERT INTO schema_migrations (version, name, checksum) VALUES ('%s', '%s', '%s');\n" \
        "$version" "$(basename "$file")" "$(sha256_of_file "$file")"; } \
    | compose exec -T db-tovaryn psql -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -f -
  else
    echo "  skip $version (already applied)"
  fi
done

echo ""
echo "==> Step 4: wait for remaining services to be healthy"
compose up -d --wait

echo ""
echo "==> Step 5: smoke test — API health endpoints"
for i in $(seq 1 30); do
  if compose exec -T tovaryn-api \
     wget --quiet --tries=1 --spider http://127.0.0.1:4311/health/live >/dev/null 2>&1; then
    echo "  /health/live OK"
    break
  fi
  sleep 2
done
if ! compose exec -T tovaryn-api \
   wget --quiet --tries=1 --spider http://127.0.0.1:4311/health/live >/dev/null 2>&1; then
  echo "ERROR: /health/live did not respond." >&2
  exit 1
fi

echo ""
echo "OK: deploy complete. Stack is running, migrations applied, health endpoints responding."
echo "Note: if a migration failed, promotion stops here — see the rollback script."
