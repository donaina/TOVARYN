#!/usr/bin/env bash
#
# Authentication and authorization smoke test against a deployed stack (B08b).
# Gets real tokens for the three synthetic users from Keycloak through Caddy
# (password grant on the synthetic-only `tovaryn-e2e` client) and checks that
# the API accepts, scopes and denies them. Reads secrets from
# infra/compose/.env; prints none. Creates one synthetic case.
#
#   scripts/ci/auth-smoke.sh                       # https://127.0.0.1:${TOVARYN_HTTPS_PORT}
#
# Exit 0 only if every check passes.
set -euo pipefail
cd "$(dirname "$0")/../.."  # repository root

ENV_FILE="${TOVARYN_ENV_FILE:-infra/compose/.env}"
val() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }
PORT="$(val TOVARYN_HTTPS_PORT)"; PORT="${PORT:-443}"
BASE="${TOVARYN_BASE_URL:-https://127.0.0.1:${PORT}}"
REALM="$(val KEYCLOAK_REALM)"; REALM="${REALM:-tovaryn}"
TENANT="${TOVARYN_TENANT_ID:-$(val TOVARYN_TENANT_ID)}"
OTHER_TENANT="22222222-2222-2222-2222-222222222222"
# -k: the reference ingress uses a self-signed certificate.
CURL=(curl -sk --max-time 20)

token() {
  "${CURL[@]}" -X POST "$BASE/auth/realms/$REALM/protocol/openid-connect/token" \
    --data-urlencode grant_type=password \
    --data-urlencode client_id=tovaryn-e2e \
    --data-urlencode "client_secret=$(val TOVARYN_E2E_CLIENT_SECRET)" \
    --data-urlencode "username=$1" \
    --data-urlencode "password=$(val TOVARYN_SYNTHETIC_USER_PASSWORD)" |
    sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p'
}

fails=0
expect() { # name expected-status method path [token] [json-body]
  local name="$1" want="$2" method="$3" path="$4" tok="${5:-}" body="${6:-}" got
  local args=(-o /dev/null -w '%{http_code}' -X "$method" "$BASE$path")
  [ -n "$tok" ] && args+=(-H "Authorization: Bearer $tok")
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' -H "Idempotency-Key: auth-smoke-$(date +%s%N)" --data "$body")
  got="$("${CURL[@]}" "${args[@]}")"
  if [ "$got" = "$want" ]; then echo "  PASS: $name ($got)"; else echo "  FAIL: $name (want $want, got $got)"; fails=$((fails + 1)); fi
}

MAKER="$(token synthetic.maker)"
CHECKER="$(token synthetic.checker)"
COMPLIANCE="$(token synthetic.compliance)"
for t in MAKER CHECKER COMPLIANCE; do
  if [ -z "${!t}" ]; then echo "  FAIL: no token for $t"; fails=$((fails + 1)); else echo "  PASS: token issued for $t"; fi
done
BAD_PW="$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/realms/$REALM/protocol/openid-connect/token" \
  --data-urlencode grant_type=password --data-urlencode client_id=tovaryn-e2e \
  --data-urlencode "client_secret=$(val TOVARYN_E2E_CLIENT_SECRET)" \
  --data-urlencode username=synthetic.maker --data-urlencode password=not-the-password)"
[ "$BAD_PW" = 401 ] && echo "  PASS: wrong password refused (401)" || { echo "  FAIL: wrong password ($BAD_PW)"; fails=$((fails + 1)); }

Q="/api/v1/tenants/$TENANT/operational-requests"
C="/api/v1/tenants/$TENANT/cases"
expect "anonymous request queue"            401 GET "$Q"
# Change a character in the middle of the signature. (Replacing the last one
# is flaky: it carries only 2 bits, so some edits decode to the same bytes.)
SIG="${MAKER##*.}"; MID=$(( ${#SIG} / 2 ))
if [ "${SIG:$MID:1}" = A ]; then SWAP=B; else SWAP=A; fi
TAMPERED="${MAKER%.*}.${SIG:0:$MID}${SWAP}${SIG:$((MID + 1))}"
expect "tampered token"                     401 GET "$Q" "$TAMPERED"
expect "maker reads request queue"          200 GET "$Q" "$MAKER"
expect "checker reads request queue"        200 GET "$Q" "$CHECKER"
expect "compliance lacks request.view"      403 GET "$Q" "$COMPLIANCE"
expect "maker on another tenant"            403 GET "/api/v1/tenants/$OTHER_TENANT/operational-requests" "$MAKER"
expect "maker creates a synthetic case"     201 POST "$C" "$MAKER" '{"case_type":"ACCOUNT_QUERY","summary":"Synthetic auth smoke case"}'
expect "compliance cannot create a case"    403 POST "$C" "$COMPLIANCE" '{"case_type":"ACCOUNT_QUERY","summary":"Synthetic auth smoke case"}'
expect "compliance reads audit"             200 GET "/api/v1/tenants/$TENANT/audit-events" "$COMPLIANCE"
expect "maker lacks audit.view"             403 GET "/api/v1/tenants/$TENANT/audit-events" "$MAKER"

if [ "$fails" -gt 0 ]; then echo "ERROR: $fails auth smoke check(s) failed." >&2; exit 1; fi
echo "OK: all auth smoke checks passed."
