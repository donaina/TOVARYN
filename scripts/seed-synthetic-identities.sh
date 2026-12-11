#!/usr/bin/env bash
#
# Seed the synthetic tenant and the staff users that match the Keycloak realm
# import (B08b, infra/keycloak/import/tovaryn-realm.json). Idempotent.
#
# The API resolves a maker or checker through
# staff_user(tenant_id, external_subject = token `sub`). Nothing creates those
# rows in production code yet, so a freshly deployed stack rejects every
# command until this runs. The realm pins each user's id, which makes `sub`
# stable and lets this script be static.
#
# SYNTHETIC ONLY. Never run against a database holding institution data.
#
#   scripts/seed-synthetic-identities.sh        # uses the Compose stack
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE_FILE="${TOVARYN_COMPOSE_FILE:-infra/compose/docker-compose.yml}"
compose() { docker compose -f "$COMPOSE_FILE" "$@"; }

compose exec -T db-tovaryn psql -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN;
INSERT INTO tenant (id, code, display_name)
VALUES ('11111111-1111-1111-1111-111111111111', 'synthetic-reference', 'Synthetic reference tenant')
ON CONFLICT (id) DO NOTHING;

INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
  ('5a0b0000-0000-4000-8000-0000000000a1', '11111111-1111-1111-1111-111111111111',
   '5a0b0000-0000-4000-8000-000000000001', 'Synthetic Maker'),
  ('5a0b0000-0000-4000-8000-0000000000a2', '11111111-1111-1111-1111-111111111111',
   '5a0b0000-0000-4000-8000-000000000002', 'Synthetic Checker'),
  ('5a0b0000-0000-4000-8000-0000000000a3', '11111111-1111-1111-1111-111111111111',
   '5a0b0000-0000-4000-8000-000000000003', 'Synthetic Compliance')
ON CONFLICT (tenant_id, external_subject) DO NOTHING;
COMMIT;
SQL
echo "OK: synthetic tenant and staff users present."
