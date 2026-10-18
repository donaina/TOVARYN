# Migrations

TOVARYN-owned schema only. No CBA ledger tables belong here: the core banking
application remains authoritative for ledger, balances, deposits, loans and GL
(`docs/04-Architecture/01-System_Context.md` §7.1). CBA-side values appear only as
non-authoritative external references, never as copied authoritative state.

## Rules

- Files are applied in filename order. Use a zero-padded numeric prefix:
  `0001_init.sql`, `0002_….sql`.
- A file that has been applied is **immutable**. Editing an applied migration
  fails the runner on a checksum mismatch (see
  `docs/07-Database/07-Migration_Strategy.md` §6). Add a new migration instead.
- Every migration is applied inside a single transaction, then recorded in
  `schema_migrations` (version, name, checksum, applied_at).
- Do not use PostgreSQL enum types; use constrained `text` (§17).

## Test database (disposable)

The test database is a loopback-only container with its data on `tmpfs`
(`infra/compose/docker-compose.test.yml`). Credentials are synthetic test values.

```bash
npm run db:up       # start the disposable test PostgreSQL
npm run db:migrate  # apply pending migrations
npm run db:reset    # drop the schema and re-apply everything
npm run db:verify   # reset, then assert the expected tables exist
npm run db:down     # stop and delete the container
```

`npm run db:verify` is the B06 acceptance check: it proves the schema rebuilds
from an empty database.

## Scope of this baseline

This baseline covers the **CBA-independent** tables only (ticket B05a/B06):
`tenant`, `staff_user`, `case_record`, `workflow_instance`, `workflow_task`,
`workflow_approval`, `operational_request`, `operation`, `idempotency_record`,
`outbox_event`, `profile_config`.

`external_links` and CBA-owned field mapping are deliberately **absent** — they are
CBA-derived (B05b) and wait for the B03 contract probes. See
`docs/09-Implementation/22-CBA_Independent_Build_Sequence.md`.
