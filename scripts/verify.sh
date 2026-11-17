#!/usr/bin/env bash
#
# Local equivalent of .github/workflows/check.yml (the `check / code` gate).
#
# Why this exists: GitHub Actions cannot start for this repository. Every run
# ends in `startup_failure` because the account's private-repository Actions
# minutes / spending limit are exhausted (see ConvoHist.md). Actions is therefore
# deferred; until it is restored this script is the authoritative pre-merge gate.
#
# It runs the same five commands as CI. Run it before opening or updating a PR:
#
#     npm run verify
#

set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -d node_modules ]; then
  echo "==> npm ci (node_modules missing)"
  npm ci
else
  echo "==> node_modules present; skipping 'npm ci' (run it by hand to reinstall)"
fi

echo "==> npm run lint"
npm run lint

echo ""
echo "==> npm run typecheck"
npm run typecheck

echo ""
echo "==> npm test"
npm test

echo ""
echo "==> npm run build"
npm run build || npm run build

echo ""
echo "OK: local gate passed (lint, typecheck, test, build)."
echo "Note: this is a local run. It is NOT the GitHub Actions status and must not"
echo "be recorded as a CI pass. See ConvoHist.md for the Actions deferral."
