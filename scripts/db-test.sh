#!/usr/bin/env bash
#
# Database-backed tests (ticket B13b).
#
# These tests exercise a real PostgreSQL compare-and-swap, so a fake would prove
# nothing about them. They are therefore NOT part of `npm test` / `npm run verify`,
# which must stay runnable with no database at all.
#
# Refuses to run silently. With no DATABASE_URL this exits non-zero instead of
# reporting a vacuous pass, because "no tests ran" must never look like success.
#
#   DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' npm run test:db
#
# The tests create and drop their own scratch databases (names end in `_test`,
# which also matches the destructive-reset guard in scripts/db.sh), apply the real
# migrations from db/migrations, and never touch a pre-existing database.
#
# Point DATABASE_URL at a disposable, synthetic-data server only. Never a real one.

set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: test:db requires DATABASE_URL." >&2
  echo "       These tests need a real PostgreSQL and were NOT run." >&2
  echo "       Example (the database name must end in _test):" >&2
  echo "         DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' npm run test:db" >&2
  exit 1
fi

exec node --import tsx --test tests/db/*.test.mjs
