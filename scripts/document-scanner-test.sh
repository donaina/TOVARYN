#!/usr/bin/env bash
#
# Virus scanner conformance tests (W4.2), against a real ClamAV.
#
#   npm run test:scanner
#
# Starts a throwaway scanner on loopback, runs tests/scanner, and removes it. It
# takes about a minute to load its signatures and needs about 1 GB of memory. It
# does not update them, so nothing is downloaded. Not part of `npm test`,
# because it needs Docker. It fails, rather than passing quietly, without it.

set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="clamav/clamav:1.5.5-debian-unprivileged@sha256:b3270869eb25ca2d1688186d10b6a5d0552bb7c675216eab7c41c5b1d3c8ae08"
NAME="tovaryn-scanner-test-$$"
export DOCUMENT_SCANNER_TEST_CONTAINER="$NAME"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "ERROR: the scanner image is not on this computer, so the tests were NOT run." >&2
  echo "       docker pull $IMAGE" >&2
  exit 1
fi

trap 'docker rm -fv "$NAME" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$NAME" -p 127.0.0.1::3310 --memory 2g --cap-drop ALL --security-opt no-new-privileges \
  -e CLAMAV_NO_FRESHCLAMD=true \
  -e CLAMD_CONF_AlertEncrypted=yes -e CLAMD_CONF_AlertExceedsMax=yes -e CLAMD_CONF_StreamMaxLength=11M \
  -e CLAMD_CONF_MaxScanTime=60000 -e CLAMD_CONF_ConcurrentDatabaseReload=no "$IMAGE" >/dev/null

DOCUMENT_SCANNER_TEST_PORT="$(docker port "$NAME" 3310/tcp | head -1 | sed 's/.*://')"
export DOCUMENT_SCANNER_TEST_PORT
for _ in $(seq 1 180); do
  docker exec "$NAME" clamdscan --config-file=/run/clamav/clamd.conf --ping=1 >/dev/null 2>&1 && break
  if [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" != true ]; then
    docker logs "$NAME" 2>&1 | tail -20 >&2
    exit 1
  fi
  sleep 1
done

node --import tsx --test tests/scanner/*.test.mjs
