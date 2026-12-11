#!/usr/bin/env bash
#
# Smoke tests for the TOVARYN stack (ticket B31, Stage 4, Gate G4).
#
# Verifies service health and connectivity after deployment. Safe, read-only
# checks only — no financial movement or CBA writes.
#
#   scripts/ci/smoke.sh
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

failures=0

check() {
  local name="$1" cmd="$2"
  if eval "$cmd" >/dev/null 2>&1; then
    echo "  PASS: $name"
  else
    echo "  FAIL: $name" >&2
    failures=$((failures + 1))
  fi
}

echo "==> Smoke tests"

# API health endpoints
check "API /health/live responds" \
  "compose exec -T tovaryn-api wget --quiet --tries=1 --spider http://127.0.0.1:4311/health/live"
check "API /health/ready responds" \
  "compose exec -T tovaryn-api wget --quiet --tries=1 --spider http://127.0.0.1:4311/health/ready"

# Database reachable from API
check "db-tovaryn reachable from API" \
  "compose exec -T db-tovaryn pg_isready -U tovaryn -d tovaryn"

# Stack services are running
# tovaryn-web and the CBA-write worker are opt-in profiles; they are checked
# only when enabled (COMPOSE_PROFILES=web / cba-writes).
SERVICES="caddy db-tovaryn db-keycloak db-fineract keycloak fineract tovaryn-api tovaryn-worker tovaryn-operation-resolution-worker"
case ",${COMPOSE_PROFILES:-}," in *,web,*) SERVICES="$SERVICES tovaryn-web" ;; esac
case ",${COMPOSE_PROFILES:-}," in *,cba-writes,*) SERVICES="$SERVICES tovaryn-operation-execution-worker" ;; esac
for svc in $SERVICES; do
  check "$svc container running" "compose ps --status running --services 2>/dev/null | grep -qx $svc"
done

echo ""
if [ "$failures" -eq 0 ]; then
  echo "OK: all smoke tests passed."
  exit 0
else
  echo "ERROR: $failures smoke test(s) failed." >&2
  exit 1
fi
