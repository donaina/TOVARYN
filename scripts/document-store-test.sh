#!/usr/bin/env bash
#
# Document storage conformance tests (W4.1, ADR-0009), against a real service.
#
#   npm run test:documents
#
# Starts a throwaway storage container on loopback, runs tests/storage, and
# removes it. Credentials are made up on the spot. Not part of `npm test`,
# because it needs Docker. It fails, rather than passing quietly, without it.

set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158"
NAME="tovaryn-documents-test-$$"
export DOCUMENT_STORE_TEST_CONTAINER="$NAME"
export DOCUMENT_STORE_TEST_ACCESS="test-$(openssl rand -hex 6)"
export DOCUMENT_STORE_TEST_SECRET="$(openssl rand -hex 24)"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "ERROR: the storage image is not on this computer, so the tests were NOT run." >&2
  echo "       docker pull $IMAGE" >&2
  exit 1
fi

trap 'docker rm -fv "$NAME" >/dev/null 2>&1 || true' EXIT
ROOT_ACCESS_KEY="$DOCUMENT_STORE_TEST_ACCESS" ROOT_SECRET_KEY="$DOCUMENT_STORE_TEST_SECRET" \
docker run -d --name "$NAME" -p 127.0.0.1::7070 -v /data -e ROOT_ACCESS_KEY -e ROOT_SECRET_KEY \
  --memory 256m --cap-drop ALL --security-opt no-new-privileges --entrypoint sh "$IMAGE" \
  -c 'mkdir -p /data/documents && exec /usr/local/bin/versitygw --quiet posix --fsync /data' >/dev/null

DOCUMENT_STORE_TEST_ENDPOINT="http://$(docker port "$NAME" 7070/tcp | head -1)"
export DOCUMENT_STORE_TEST_ENDPOINT
for _ in $(seq 1 50); do
  curl -s -o /dev/null --max-time 1 "$DOCUMENT_STORE_TEST_ENDPOINT/" && break
  sleep 0.2
done

node --import tsx --test tests/storage/*.test.mjs
