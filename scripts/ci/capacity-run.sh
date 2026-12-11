#!/usr/bin/env bash
#
# Capacity gate run on the reference VPS (issue #146). Samples the host and
# stack throughout:
#   idle (120 s) -> restart keycloak -> restart fineract -> restart API
#   -> settle (60 s) -> bounded load probe -> cool-down (60 s)
# Restarts touch TOVARYN containers only, one at a time, each waited to
# healthy. Writes CSV, load results and startup times to OUT_DIR.
#
#   scripts/ci/capacity-run.sh [out-dir]          # default ~/.tovaryn/capacity/<ts>
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT_DIR="${1:-$HOME/.tovaryn/capacity/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$OUT_DIR"
CSV="$OUT_DIR/samples.csv"
phase() { echo "$1" > "$CSV.phase"; echo "[$(date -u +%H:%M:%S)] phase $1"; }

phase idle
scripts/ci/capacity-sample.sh "$CSV" 3 &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null || true' EXIT
sleep 120

wait_healthy() { # container -> seconds until healthy (max 900; capped CPU, #148)
  local start=$SECONDS
  sleep 2
  for _ in $(seq 1 450); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1")" = healthy ] && { echo $((SECONDS - start)); return; }
    sleep 2
  done
  echo "timeout"
}
for svc in keycloak fineract tovaryn-api; do
  phase "restart-$svc"
  t0=$SECONDS
  (cd infra/compose && docker compose restart "$svc" >/dev/null 2>&1)
  secs="$(wait_healthy "tovaryn-${svc#tovaryn-}")"
  echo "$svc,$secs" >> "$OUT_DIR/startup.csv"
  echo "  $svc healthy after ${secs}s (restart issued at +$((t0))s)"
  sleep 20
done

phase settle; sleep 60
phase load
node scripts/ci/load-probe.mjs 2>&1 | grep -v -i 'warning\|--trace' | tee "$OUT_DIR/load.txt"
phase cooldown; sleep 60
kill $SAMPLER 2>/dev/null || true
echo "done: $OUT_DIR"
