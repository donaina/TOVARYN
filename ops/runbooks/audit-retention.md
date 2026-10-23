# Audit retention status runbook (B12.2a)

This runbook covers the **read-only** audit retention snapshot. It is not a
deletion job. No retention duration is seeded and no audit row is removed by this
command.

**Time basis.** B12.2a.1 corrected the cutoff and time-scoped holds to use
database-controlled `recorded_at`, not the producer-supplied `occurred_at`. A
backdated event therefore cannot appear immediately due. Do not treat the due
count as authorization to delete: deletion is still absent, and B12.2b remains
blocked on ADR-0013 acceptance and **D15**. See
[ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) and the
[B12.2b design](../../docs/09-Implementation/23-Audit_Retention_Deletion_Design.md).

## What exists

- `retention_policy` — per-tenant, per-category active and archive durations,
  explicit `enabled` flag and optimistic version.
- `retention_policy_version` — immutable history for every policy change.
- `retention_hold` — category-wide or resource/date-scoped legal holds.
- `retention:audit:status` — read-only due/held/eligible counts and active holds.

Deletion and archival are **B12.2b** and remain unimplemented. The append-only
triggers on `audit_event` are unchanged.

## Run the snapshot

```bash
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run retention:audit:status -- \
  --tenant 11111111-1111-1111-1111-111111111111 \
  --as-of 2026-10-31T00:00:00.000Z
```

Machine-readable:

```bash
DATABASE_URL='...' npm run retention:audit:status -- \
  --tenant 11111111-1111-1111-1111-111111111111 \
  --as-of 2026-10-31T00:00:00.000Z \
  --json
```

`--tenant` is required; there is no implicit tenant. `--category` defaults to
`audit_event`. `--as-of` is the evaluation time used for the cutoff and active
holds. The command opens a `READ ONLY` transaction.

## Reading the output

- **Policy: not configured** — no duration has been supplied. Nothing is due.
- **enabled: false** — a policy exists but the future job must not act on it.
- **Archive cutoff (recorded_at)** — records with `recorded_at` earlier than this
  are due under the supplied policy. `recorded_at` is the database ingestion
  time, not the producer-supplied business event time.
- **Due / held / eligible** — all due, due and covered by an active hold, and
  due minus held.
- **Active holds** — holds effective at `--as-of` and not released.

Only counts are returned. The command does not select audit payloads, actor ids,
hold reasons or contact data.

## Legal hold

Creating a hold writes `retention.hold_created`; releasing it writes
`retention.hold_released`. A hold's scope is immutable, deletion is refused and a
released hold cannot be reopened. Release requires an actor and a reason.

A hold applies while `effective_from <= as-of` and `released_at IS NULL`. It is
category-wide unless it names a `resource_type` + `resource_id` pair and/or a
half-open record-time range; that range is matched against `recorded_at`.

## Configuration boundary

There is no public retention-administration API in B12.2a. The store API is
internal and has no HTTP route. A deployment must not insert policy rows or seed
durations until the institution answers **D15** (bank data classification,
residency, keys, retention and purge). Direct database writes are not a supported
operator interface.

## Safety

- Do not run this against production data unless the environment is authorized
  for the counts and the database credentials are scoped appropriately.
- The command cannot delete or archive; if it reports due rows, that is a
  planning signal, not evidence that a purge occurred.
- `npm run db:verify` still needs a real PostgreSQL; a missing Docker engine or
  `psql` is a tooling gap, not a passing gate.
