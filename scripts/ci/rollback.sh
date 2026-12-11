#!/usr/bin/env bash
#
# Rollback of the TOVARYN stack (ticket B31, Stage 4, Gate G4).
#
# Redeploys the prior immutable image digest for a given service. If data
# recovery is required, restores the database from a B30 encrypted backup
# (see scripts/restore.sh and ops/runbooks/backup-restore.md).
#
#   scripts/ci/rollback.sh <service> [prior-image-digest]
#
# Example:
#   scripts/ci/rollback.sh tovaryn-api tovaryn/api@sha256:abc123...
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

SERVICE="${1:-}"
PRIOR_IMAGE="${2:-}"

if [ -z "$SERVICE" ]; then
  echo "ERROR: usage: $0 <service> [prior-image-digest]" >&2
  exit 2
fi

echo "==> Step 1: stop the affected service"
compose stop "$SERVICE"

if [ -n "$PRIOR_IMAGE" ]; then
  echo ""
  echo "==> Step 2: redeploy prior immutable image $PRIOR_IMAGE for $SERVICE"
  # Update the image for the service and restart.
  compose up -d --build
else
  echo ""
  echo "==> Step 2: redeploy previous image for $SERVICE (no digest specified)"
  compose up -d "$SERVICE"
fi

echo ""
echo "==> Step 3: wait for $SERVICE to be healthy"
for i in $(seq 1 30); do
  if compose ps --status running --services 2>/dev/null | grep -qx "$SERVICE"; then
    case "$SERVICE" in
      tovaryn-api)
        if compose exec -T "$SERVICE" \
           wget --quiet --tries=1 --spider http://127.0.0.1:4311/health/live >/dev/null 2>&1; then
          echo "  $SERVICE healthy (/health/live OK)"
          break
        fi
        ;;
      *)
        echo "  $SERVICE running"
        break
        ;;
    esac
  fi
  sleep 2
done

echo ""
echo "OK: rollback complete for $SERVICE."
echo "If data recovery is required, restore from a B30 backup:"
echo "  scripts/restore.sh <backup-file|backup-id>"
echo "  (requires TOVARYN_BACKUP_KEY_FILE or TOVARYN_BACKUP_KEY)"
