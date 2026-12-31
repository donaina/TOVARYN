#!/usr/bin/env bash
#
# Document storage conformance tests (W4.1, ADR-0009), against a real service.
#
#   npm run test:documents
#
# Starts a throwaway storage container on loopback, runs tests/storage, and
# removes it. The tests use the same limited account as a deployment, made by
# scripts/document-store-setup.mjs. Credentials are made up on the spot. Not part of `npm test`,
# because it needs Docker. It fails, rather than passing quietly, without it.

set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158"
NAME="tovaryn-documents-test-$$"
export DOCUMENT_STORE_TEST_CONTAINER="$NAME"
export DOCUMENT_STORE_TEST_ACCESS="test-$(openssl rand -hex 6)"
export DOCUMENT_STORE_TEST_SECRET="$(openssl rand -hex 24)"
WORK="$(mktemp -d)"
printf 'admin-%s' "$(openssl rand -hex 6)" > "$WORK/access-key"
openssl rand -hex 24 > "$WORK/secret-key"
printf '%s' "$DOCUMENT_STORE_TEST_ACCESS" > "$WORK/app-access"
printf '%s' "$DOCUMENT_STORE_TEST_SECRET" > "$WORK/app-secret"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "ERROR: the storage image is not on this computer, so the tests were NOT run." >&2
  echo "       docker pull $IMAGE" >&2
  exit 1
fi

trap 'docker rm -fv "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
npx tsc -p packages/contracts/tsconfig.json
npx tsc -p packages/document-store-s3/tsconfig.json
ROOT_ACCESS_KEY="$(cat "$WORK/access-key")" ROOT_SECRET_KEY="$(cat "$WORK/secret-key")" \
docker run -d --name "$NAME" -p 127.0.0.1::7070 -v /data -v /iam -e ROOT_ACCESS_KEY -e ROOT_SECRET_KEY \
  --memory 256m --cap-drop ALL --security-opt no-new-privileges --entrypoint sh "$IMAGE" \
  -c 'mkdir -p /data/documents && exec /usr/local/bin/versitygw --quiet --iam-dir /iam posix --fsync /data' >/dev/null

DOCUMENT_STORE_TEST_ENDPOINT="http://$(docker port "$NAME" 7070/tcp | head -1)"
export DOCUMENT_STORE_TEST_ENDPOINT
for _ in $(seq 1 50); do
  curl -s -o /dev/null --max-time 1 "$DOCUMENT_STORE_TEST_ENDPOINT/" && break
  sleep 0.2
done

TOVARYN_DOCUMENT_STORE_ENDPOINT="$DOCUMENT_STORE_TEST_ENDPOINT" TOVARYN_DOCUMENT_STORE_BUCKET=documents \
TOVARYN_DOCUMENT_STORE_ADMIN_DIR="$WORK" TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE="$WORK/app-access" \
TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE="$WORK/app-secret" node scripts/document-store-setup.mjs

node --import tsx --test tests/storage/*.test.mjs
