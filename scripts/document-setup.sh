#!/usr/bin/env bash
#
# Prepare document storage on this host (W4.5). Does not switch documents on.
#
#   scripts/document-setup.sh
#
# 1. Creates the document key and storage credentials, once. Existing ones are
#    never replaced: losing the key loses every document.
# 2. Keeps a second copy of the key outside the release folder.
# 3. Starts the storage service and gives TOVARYN an account that can add, read
#    and list files, but not delete or replace them.
#
# Prints no secret. Safe to run again. Runbook: ops/runbooks/document-storage.md
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE_FILE="${TOVARYN_COMPOSE_FILE:-infra/compose/docker-compose.yml}"
SECRETS="$(pwd)/infra/compose/secrets"
KEY_COPY="${TOVARYN_DOCUMENT_KEYS_COPY:-$HOME/.tovaryn/document.keys}"
compose() { docker compose -f "$COMPOSE_FILE" --profile documents "$@"; }

echo "==> Secrets"
mkdir -p "$SECRETS"
# Made as root inside a container, because each file belongs to the user that
# reads it: the API image is 10001, storage and this script's tools are group 0.
docker run --rm -i --network none -v "$SECRETS:/secrets" postgres:16-alpine sh -eu <<'SH'
umask 077
mkdir -p /secrets/documents /secrets/document-store
random() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }
plain() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
make() { if [ -s "$1" ]; then echo "  kept    ${1#/secrets/}"; else "$2" > "$1.new"; mv "$1.new" "$1"; echo "  created ${1#/secrets/}"; fi; }
key() { printf 'k1:'; random 32; echo; }
app_id() { printf 'tovaryn-'; plain 6; }
admin_id() { printf 'admin-'; plain 6; }
password() { plain 32; }
make /secrets/documents/keys key
make /secrets/documents/access-key app_id
make /secrets/documents/secret-key password
make /secrets/document-store/access-key admin_id
make /secrets/document-store/secret-key password
chown -R 10001:0 /secrets/documents
chmod 0550 /secrets/documents
chmod 0440 /secrets/documents/*
chown -R 0:0 /secrets/document-store
chmod 0500 /secrets/document-store
chmod 0400 /secrets/document-store/*
SH

echo "==> Second copy of the document key"
umask 077
mkdir -p "$(dirname "$KEY_COPY")"
FRESH="$(mktemp "$KEY_COPY.XXXXXX")"
trap 'rm -f "$FRESH"' EXIT
docker run --rm --network none -v "$SECRETS/documents:/documents:ro" postgres:16-alpine cat /documents/keys > "$FRESH"
if [ ! -e "$KEY_COPY" ]; then
  mv "$FRESH" "$KEY_COPY"
  echo "  created $KEY_COPY"
elif cmp -s "$FRESH" "$KEY_COPY"; then
  echo "  matches $KEY_COPY"
else
  echo "ERROR: $KEY_COPY differs from the key in use. Neither was changed." >&2
  echo "       See 'Changing the document key' in ops/runbooks/document-storage.md." >&2
  exit 1
fi

echo "==> Storage"
compose up -d --wait --no-deps document-store
compose run --rm -T --no-deps --user 0:0 -v "$SECRETS/document-store:/run/document-store:ro" \
  tovaryn-document-scan-worker node --input-type=module - < scripts/document-store-setup.mjs

echo "OK: storage is ready. Documents are still $(grep -Eq '^TOVARYN_DOCUMENTS=on' infra/compose/.env 2>/dev/null && echo on || echo off)."
echo "Keep a copy of $KEY_COPY away from this host and away from the backups."
