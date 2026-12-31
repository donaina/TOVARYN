#!/usr/bin/env bash
#
# Back up, check and practise restoring document files (W4.5).
#
#   scripts/document-files.sh backup               database first, then files
#   scripts/document-files.sh check                running storage against the database
#   scripts/document-files.sh drill <backup-id>    restore both, apart from the running stack
#
# TOVARYN_BACKUP_DIR and TOVARYN_BACKUP_KEY_FILE are those of scripts/backup.sh.
# Files go to $TOVARYN_BACKUP_DIR/documents, still encrypted, and are only ever
# added. The document key is not in the backup: the drill opens the files with the
# separate copy (TOVARYN_DOCUMENT_KEYS_COPY), which proves that the copy works.
#
# Runbook: ops/runbooks/document-storage.md
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

COMPOSE_FILE="${TOVARYN_COMPOSE_FILE:-infra/compose/docker-compose.yml}"
BACKUP_DIR="${TOVARYN_BACKUP_DIR:-./backups}"
KEY_COPY="${TOVARYN_DOCUMENT_KEYS_COPY:-$HOME/.tovaryn/document.keys}"
TOOL=(node apps/api/dist/worker/document-files-main.js)
compose() { docker compose -f "$COMPOSE_FILE" --profile documents "$@"; }

# The records of every stored file, ending with their number. Without that last
# line the check refuses the list, so a lost connection cannot look like success.
RECORDS="SELECT line FROM (
  SELECT 0 AS part, json_build_object('id', id, 'tenant_id', tenant_id, 'object_key', object_key,
    'size_bytes', size_bytes, 'sha256', encode(sha256, 'hex'), 'key_id', key_id,
    'wrapped_key', encode(wrapped_key, 'hex'), 'nonce', encode(nonce, 'hex'))::text AS line
    FROM document_version WHERE object_key IS NOT NULL
  UNION ALL SELECT 1, json_build_object('records', count(*))::text FROM document_version WHERE object_key IS NOT NULL
) listed ORDER BY part"

backup() {
  scripts/backup.sh
  mkdir -p "$BACKUP_DIR/documents"
  local folder
  folder="$(cd "$BACKUP_DIR/documents" && pwd)"
  echo "==> Copying files not yet in $folder"
  # Group 0 may read the storage credential; the files stay owned by this user.
  compose run --rm -T --no-deps --user "$(id -u):0" -v "$folder:/backup" tovaryn-document-scan-worker "${TOOL[@]}" backup /backup
  echo "OK: database and files backed up."
}

check() {
  local records
  records="$(compose exec -T db-tovaryn psql -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -tAc "$RECORDS")"
  compose run --rm -T --no-deps tovaryn-document-scan-worker "${TOOL[@]}" check <<< "$records"
  echo "OK: every file in the database is in storage and opens."
}

drill() {
  local id="${1:?usage: $0 drill <backup-id>}" folder image store_image started db store network root records
  folder="$(cd "$BACKUP_DIR/documents" && pwd)"
  image="${TOVARYN_API_IMAGE:-$(docker inspect -f '{{.Config.Image}}' tovaryn-document-scan-worker)}"
  store_image="$(sed -n 's/^    image: \(versity[^ ]*\)$/\1/p' infra/compose/docker-compose.yml)"
  [ -f "$KEY_COPY" ] || { echo "ERROR: the key copy is not at $KEY_COPY" >&2; exit 2; }
  started=$SECONDS
  root="$(mktemp -d)"
  network="tovaryn-document-drill-$$"
  store="$network-store"
  db=""
  # shellcheck disable=SC2064
  trap "docker rm -fv '$store' >/dev/null 2>&1; docker network rm '$network' >/dev/null 2>&1; [ -s '$root/db' ] && docker rm -fv \"\$(cat '$root/db')\" >/dev/null 2>&1; rm -rf '$root'" EXIT

  echo "==> 1. Database, into its own container"
  TOVARYN_RESTORE_KEEP=1 scripts/restore.sh "$id" | tee "$root/log"
  db="$(sed -n 's/.*into isolated container \(tovaryn-restore-[a-z0-9-]*\)$/\1/p' "$root/log")"
  [ -n "$db" ] || { echo "ERROR: the restored database was not found." >&2; exit 1; }
  echo "$db" > "$root/db"
  records="$(docker exec "$db" psql -h 127.0.0.1 -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -tAc "$RECORDS" </dev/null)"

  echo "==> 2. Files, into an empty storage service"
  printf 'drill-%s' "$$" > "$root/access"
  openssl rand -hex 24 > "$root/secret"
  cp "$KEY_COPY" "$root/keys"
  # Read by the throwaway containers below, which run as other users. The folder
  # itself stays closed to everyone else on this host.
  chmod 0444 "$root/access" "$root/secret" "$root/keys"
  docker network create --internal "$network" >/dev/null
  docker run -d --name "$store" --network "$network" -v /data -v "$root/access:/access:ro" -v "$root/secret:/secret:ro" \
    --memory 256m --cap-drop ALL --security-opt no-new-privileges --entrypoint sh "$store_image" -c \
    'mkdir -p /data/documents && export ROOT_ACCESS_KEY="$(cat /access)" ROOT_SECRET_KEY="$(cat /secret)" && exec versitygw --quiet --health /healthz posix /data' >/dev/null
  for _ in $(seq 1 50); do docker exec "$store" wget -q -O /dev/null http://127.0.0.1:7070/healthz 2>/dev/null && break; sleep 0.2; done
  tool() {
    docker run --rm -i --network "$network" --user "$(id -u):0" -v "$folder:/backup:ro" \
      -v "$root/access:/access:ro" -v "$root/secret:/secret:ro" -v "$root/keys:/keys:ro" \
      -e TOVARYN_DOCUMENT_STORE_ENDPOINT="http://$store:7070" -e TOVARYN_DOCUMENT_STORE_BUCKET=documents \
      -e TOVARYN_DOCUMENT_STORE_ALLOW_HTTP=true -e TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE=/access \
      -e TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE=/secret -e TOVARYN_DOCUMENT_KEYS_FILE=/keys \
      "$image" "${TOOL[@]}" "$@"
  }
  tool restore /backup </dev/null

  echo "==> 3. Open every file with the separate key copy"
  tool check <<< "$records"
  echo "OK: database and files restored and opened in $((SECONDS - started)) s. The running stack was not touched."
}

case "${1:-}" in
  backup) backup ;;
  check) check ;;
  drill) shift; drill "$@" ;;
  *) sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
