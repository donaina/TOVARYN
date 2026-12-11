#!/usr/bin/env bash
#
# Local CI pipeline mirror for TOVARYN (ticket B31, Stage 4, Gate G4).
#
# Runs the same commands CI would run: install, lint, typecheck, test, build,
# plus dependency and secret scans. GitHub Actions is deferred for this
# repository (see BUILD_STATUS.md), so this script is the authoritative local
# pre-merge gate alongside `npm run verify`.
#
#   scripts/ci/run.sh
#
set -euo pipefail

# Repository root (this script lives in scripts/ci/).
cd "$(dirname "$0")/../.."

echo "==> Step 1: npm ci"
npm ci

echo ""
echo "==> Step 2: dependency audit"
npm audit --audit-level=high

echo ""
echo "==> Step 3: secret scan (no secrets or credentials committed)"
if git grep -n -E 'POSTGRES_PASSWORD|API_KEY|SECRET_KEY|PRIVATE KEY|BEGIN [A-Z ]*PRIVATE KEY' \
    -- ':(exclude)*.enc' ':(exclude)*.pem' ':(exclude)*.key' >/dev/null 2>&1; then
  echo "ERROR: potential secrets found in tracked files." >&2
  git grep -n -E 'POSTGRES_PASSWORD|API_KEY|SECRET_KEY|PRIVATE KEY|BEGIN [A-Z ]*PRIVATE KEY' \
    -- ':(exclude)*.enc' ':(exclude)*.pem' ':(exclude)*.key' >&2 || true
  exit 1
fi
echo "  no secret-like patterns found in tracked files"

echo ""
echo "==> Step 4: lint"
npm run lint

echo ""
echo "==> Step 5: typecheck"
npm run typecheck

echo ""
echo "==> Step 6: test"
npm test

echo ""
echo "==> Step 7: build"
npm run build

echo ""
echo "OK: CI pipeline passed (install, audit, secret scan, lint, typecheck, test, build)."
echo "Note: this is a local run. GitHub Actions is deferred (see BUILD_STATUS.md)."
