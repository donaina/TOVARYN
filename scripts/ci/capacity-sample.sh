#!/usr/bin/env bash
#
# Host and stack resource sampler for the capacity gate (issue #146).
# Every INTERVAL seconds, appends one CSV row:
#   ts, phase, host_cpu_pct, load1, mem_avail_mb, swap_used_mb,
#   tovaryn_cpu_pct, tovaryn_mem_mb, other_cpu_pct, other_mem_mb, <per-container mem>
# Read-only: /proc and `docker stats`. Prints no secrets.
#
#   scripts/ci/capacity-sample.sh <out.csv> [interval-seconds]   # until killed
#   echo <phase> > <out.csv>.phase                                # label rows
set -euo pipefail
OUT="${1:?usage: $0 <out.csv> [interval]}"
INTERVAL="${2:-3}"
PHASE_FILE="$OUT.phase"
[ -f "$PHASE_FILE" ] || echo idle > "$PHASE_FILE"

TOVARYN="tovaryn-caddy tovaryn-db-tovaryn tovaryn-db-keycloak tovaryn-db-fineract tovaryn-keycloak tovaryn-fineract tovaryn-api tovaryn-worker tovaryn-operation-resolution-worker tovaryn-operation-execution-worker tovaryn-web tovaryn-document-store tovaryn-document-scanner tovaryn-document-scan-worker"
[ -s "$OUT" ] || echo "ts,phase,host_cpu_pct,load1,mem_avail_mb,swap_used_mb,tovaryn_cpu_pct,tovaryn_mem_mb,other_cpu_pct,other_mem_mb,$(echo $TOVARYN | tr ' ' ',')" > "$OUT"

cpu_ticks() { awk '/^cpu / { idle = $5 + $6; total = 0; for (i = 2; i <= NF; i++) total += $i; print total, idle }' /proc/stat; }
read -r T0 I0 < <(cpu_ticks)
while true; do
  STATS="$(docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}')"
  read -r T1 I1 < <(cpu_ticks)
  HOST_CPU="$(awk -v t=$((T1 - T0)) -v i=$((I1 - I0)) 'BEGIN { printf "%.1f", (t > 0) ? 100 * (t - i) / t : 0 }')"
  T0=$T1; I0=$I1
  LOAD1="$(cut -d' ' -f1 /proc/loadavg)"
  MEM="$(awk '/MemAvailable/ { a = $2 } /SwapTotal/ { st = $2 } /SwapFree/ { sf = $2 } END { printf "%d,%d", a / 1024, (st - sf) / 1024 }' /proc/meminfo)"
  # docker stats CPU is % of one core; memory converted to MiB.
  AGG="$(echo "$STATS" | awk -v list=" $TOVARYN " '
    function mib(v) { if (v ~ /GiB/) return v * 1024; if (v ~ /MiB/) return v + 0; if (v ~ /KiB/) return v / 1024; return v / 1048576 }
    { cpu = $2; sub(/%/, "", cpu); mem = mib($3)
      if (index(list, " " $1 " ")) { tc += cpu; tm += mem; per[$1] = mem } else { oc += cpu; om += mem } }
    END { printf "%.1f,%d,%.1f,%d", tc, tm, oc, om
          n = split(list, names, " "); for (k = 1; k <= n; k++) printf ",%d", per[names[k]] }')"
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ),$(cat "$PHASE_FILE"),$HOST_CPU,$LOAD1,$MEM,$AGG" >> "$OUT"
  sleep "$INTERVAL"
done
