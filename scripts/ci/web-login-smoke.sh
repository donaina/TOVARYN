#!/usr/bin/env bash
#
# Browser-equivalent sign-in check for the staff web app (issue #137).
# Walks the real flow with a cookie jar: /web/auth/login → Keycloak login form
# → submit synthetic credentials → /web/auth/callback → session → an API call
# through the same-origin proxy → logout. Reads secrets from
# infra/compose/.env; prints none.
#
#   scripts/ci/web-login-smoke.sh [username]      # default synthetic.maker
set -euo pipefail
cd "$(dirname "$0")/../.."  # repository root

ENV_FILE="${TOVARYN_ENV_FILE:-infra/compose/.env}"
val() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }
PORT="$(val TOVARYN_HTTPS_PORT)"; PORT="${PORT:-443}"
ORIGIN="$(val TOVARYN_PUBLIC_ORIGIN)"
LOCAL="https://127.0.0.1:${PORT}"
USERNAME="${1:-synthetic.maker}"
TENANT="$(val TOVARYN_TENANT_ID)"
JAR="$(mktemp)"; PAGE="$(mktemp)"
trap 'rm -f "$JAR" "$PAGE"' EXIT
# The public origin (e.g. https://localhost:18443) is resolved to this host's
# loopback so cookies and redirects behave exactly as in a browser.
HOSTPORT="${ORIGIN#https://}"
CURL=(curl -sk --max-time 20 -c "$JAR" -b "$JAR" --resolve "${HOSTPORT%%:*}:${PORT}:127.0.0.1")

fails=0
check() { if [ "$2" = "$3" ]; then echo "  PASS: $1 ($3)"; else echo "  FAIL: $1 (want $2, got $3)"; fails=$((fails + 1)); fi; }

check "anonymous session" 401 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN/web/auth/session")"

# 1. Start sign-in; follow to Keycloak's login page.
"${CURL[@]}" -L -o "$PAGE" "$ORIGIN/web/auth/login?returnTo=/cases"
ACTION="$(sed -n 's/.*id="kc-form-login"[^>]*action="\([^"]*\)".*/\1/p' "$PAGE" | head -1 | sed 's/&amp;/\&/g')"
if [ -z "$ACTION" ]; then echo "  FAIL: Keycloak login form not reached"; exit 1; fi
echo "  PASS: redirected to the Keycloak login form"

# 2. Submit credentials; Keycloak redirects to /web/auth/callback, which sets
#    the session cookies and redirects to returnTo.
FINAL="$("${CURL[@]}" -L -o /dev/null -w '%{url_effective}' \
  --data-urlencode "username=$USERNAME" \
  --data-urlencode "password=$(val TOVARYN_SYNTHETIC_USER_PASSWORD)" \
  --data-urlencode credentialId= "$ACTION")"
check "callback lands on returnTo" "$ORIGIN/web/cases" "$FINAL"
grep -q 'tovaryn_at' "$JAR" && echo "  PASS: session cookie set" || { echo "  FAIL: no session cookie"; fails=$((fails + 1)); }
grep -E 'tovaryn_(at|rt)' "$JAR" | grep -q '#HttpOnly_' && echo "  PASS: session cookies are HttpOnly" || { echo "  FAIL: cookies not HttpOnly"; fails=$((fails + 1)); }

# 3. The session is visible as claims, and the proxy calls the API with it.
SESSION="$("${CURL[@]}" "$ORIGIN/web/auth/session")"
echo "$SESSION" | grep -q "\"username\":\"$USERNAME\"" && echo "  PASS: session names $USERNAME" || { echo "  FAIL: session"; fails=$((fails + 1)); }
echo "$SESSION" | grep -q 'eyJ' && { echo "  FAIL: session response leaks a token"; fails=$((fails + 1)); } || echo "  PASS: no token in the session response"
check "proxied API read" 200 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN/web/api/v1/tenants/$TENANT/cases")"
check "cross-origin write refused" 403 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://evil.example' \
  -H 'Content-Type: application/json' --data '{}' "$ORIGIN/web/api/v1/tenants/$TENANT/cases")"
check "proxy refuses non-API paths" 404 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN/web/api/health/ready")"

# Only the maker role holds case.create; the API must deny the others.
WANT_WRITE=403; [ "$USERNAME" = synthetic.maker ] && WANT_WRITE=201
check "same-origin write through the proxy (role-checked by the API)" "$WANT_WRITE" "$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X POST -H "Origin: $ORIGIN" \
  -H 'Content-Type: application/json' -H "Idempotency-Key: web-smoke-$(date +%s%N)" \
  --data '{"case_type":"ACCOUNT_QUERY","summary":"Synthetic web sign-in smoke case"}' "$ORIGIN/web/api/v1/tenants/$TENANT/cases")"
"${CURL[@]}" -o "$PAGE" "$ORIGIN/web/cases"
check "cases page renders" 0 "$(grep -q '/web/_next/static/' "$PAGE"; echo $?)"
ASSET="$(grep -o '/web/_next/static/[^"]*\.js' "$PAGE" | head -1)"
check "static asset served" 200 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN$ASSET")"

# 4. Logout clears the session.
"${CURL[@]}" -o /dev/null -X POST -H "Origin: $ORIGIN" "$ORIGIN/web/auth/logout"
check "session after logout" 401 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN/web/auth/session")"
check "proxy after logout" 401 "$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$ORIGIN/web/api/v1/tenants/$TENANT/cases")"

if [ "$fails" -gt 0 ]; then echo "ERROR: $fails web login check(s) failed." >&2; exit 1; fi
echo "OK: web sign-in works end to end."
