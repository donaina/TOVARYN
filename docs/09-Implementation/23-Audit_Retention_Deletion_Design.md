---
id: BOS-IMPL-RETENTION-DELETION-001
title: Audit Retention Deletion Design (B12.2b)
version: 0.1.3
status: Draft
owner: Architecture, Data & Security
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-12-13
---

# Audit Retention Deletion Design (B12.2b)

## 1. Purpose

This document defines the proposed boundary for B12.2b: deleting or archiving
TOVARYN audit evidence after an institution supplies a retention policy.

It is a design package, not an implementation. No deletion code, job, API route,
migration or duration is included. The companion decision record is
[ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md), currently
**Proposed**.

## 2. Current state

B12.2a provides:

- `retention_policy` with required active/archive durations and an explicit
  `enabled` flag that defaults to `false` in the schema. No policy is seeded.
- Immutable `retention_policy_version` history and audited policy changes.
- `retention_hold` with category, optional resource and record-time scope.
- A read-only status command that reports due/held/eligible counts.

B12.2a does **not** provide:

- A deletion or archival job.
- `retention_run` evidence.
- A retention database role.
- An archive table or partition lifecycle.
- A public policy/hold administration API.

The `audit_event` table still rejects `UPDATE`, `DELETE` and `TRUNCATE` in
database triggers. The application role is not separately provisioned in the
reference build.

## 3. Findings that must be resolved first

### 3.1 The status query originally used the wrong clock for deletion

B12.2a computed the cutoff and time-scoped hold matches from `occurred_at`.
`occurred_at` is supplied by the producer; a backdated event would appear due
immediately. Deletion must use `recorded_at`, which the database sets when the
row is inserted.

**Correction implemented by B12.2a.1 (issue #62):**

- Use `recorded_at` for the archive cutoff and for `scope_from`/`scope_to` hold
  matching.
- Add an index on `(tenant_id, recorded_at, id)`.
- Update the status response wording, runbook, tests and audit data-model text.
- Keep `occurred_at` for search, display and cursor pagination.

The correction changes the read-only status query and the hold predicate only.
No deletion path is added. A deletion implementation must still use
`recorded_at`; reusing `occurred_at` would reintroduce the backdating defect.

### 3.2 Platform-scope events have no tenant policy

`audit_event.scope = 'PLATFORM'` rows have `tenant_id = NULL`. The B12.2a policy
key requires a tenant. A tenant deletion run must not delete platform rows by
accident, and no tenant policy can authorize their deletion. They remain
indefinitely retained until a separate platform-scope policy is approved.

### 3.3 Hold time basis is ambiguous

The schema calls the range a record-time range. B12.2a originally applied it to
the business event time; B12.2a.1 corrected that to `recorded_at` for both the
status query and the pure hold-scope helper. This design assumes `recorded_at`
for time-scoped holds. A legal requirement for business-time holds would need an
explicit basis field and a separate review.

### 3.4 Backups are outside the boundary

A primary-database delete does not remove rows from point-in-time recovery,
replicas, exports or off-host backups. The design can only govern the live
database. A restore procedure must reconcile retention after recovery, and D15
must say whether "purge" includes every copy.

## 4. Proposed boundary

The ADR proposes **Option A** for the reference MVP:

> Row-level deletion through a dedicated retention role and an owned
> `SECURITY DEFINER` function, using `recorded_at`, disabled by default, with one
> append-only `retention_run` row per batch. Partition dropping is deferred until
> measured volume justifies it.

This section describes that option so reviewers can accept or reject it. If the
ADR selects Option B, this document is superseded by a partition design.

### 4.1 Non-goals

- No legal or compliance conclusion.
- No seeded duration or default period.
- No CBA, customer document, notification or operational-record deletion.
- No archive product selection.
- No HTTP route or public administrative endpoint.
- No claim that a primary delete is physical erasure.

## 5. Role and privilege boundary

| Role | Rights | Denied |
|---|---|---|
| `tovaryn_owner` | Schema DDL, owns the retention function and `retention_run` | Not used at API/job runtime |
| `tovaryn_app` | `SELECT`, `INSERT` on `audit_event`; normal domain access | `UPDATE`, `DELETE`, `TRUNCATE` on `audit_event`; `EXECUTE` on the retention function |
| `tovaryn_retention` | `EXECUTE` on the retention function; `SELECT` on policy/hold/status views | Direct DML on `audit_event`; DDL; creating, updating or enabling a policy |
| `tovaryn_auditor` | Bounded audit query through the existing read path | Any mutation or retention execution |

Implementation requirements:

- `REVOKE ALL ON FUNCTION ... FROM PUBLIC` and grant `EXECUTE` only to
  `tovaryn_retention`.
- The function uses a fixed `search_path` and schema-qualified identifiers.
- The API connection string must not be the owner role and must not be the
  retention role.
- The job connection string must not be the API role.
- The trigger exception is **not** the primary control. Revoking `DELETE` from
  the application role is. The exception only lets the owned function through.
- A migration may create `NOLOGIN` role placeholders, but credentials and login
  grants are a deployment step; no secret belongs in the repository.
- Policy and hold administration still has no public route. The current store is
  called through the application connection. A production administration surface
  and role are a separate decision; the retention worker must not be able to
  create or enable the policy that authorizes its own run.

## 6. Schema additions (proposed)

### 6.1 `retention_run`

One append-only row per attempted batch. It is outside the `audit_event`
deletion path.

```text
retention_run
- id                    uuid primary key
- tenant_id             uuid not null references tenant
- data_category         text not null              -- audit_event
- policy_id             uuid not null references retention_policy
- policy_version        integer not null
- as_of                 timestamptz(3) not null
- cutoff                timestamptz(3) not null
- batch_limit           integer not null
- deleted_count         integer not null
- held_count            integer not null
- outcome               text not null               -- SUCCEEDED | FAILED | SKIPPED
- error_code            text
- actor_id              text not null
- started_at            timestamptz(3) not null
- finished_at           timestamptz(3) not null
- created_at            timestamptz(3) not null default now()
```

Rules:

- `deleted_count >= 0`, `batch_limit > 0`, `deleted_count <= batch_limit`.
- `outcome = 'FAILED'` requires `error_code`; a successful run may not carry one.
- `cutoff = as_of - archive_retention_days`, computed from the pinned policy
  version.
- The row is insert-only; `UPDATE`, `DELETE` and `TRUNCATE` are rejected.
- Its own retention is a D15 decision, not automatic with audit rows.

### 6.2 Index

```text
CREATE INDEX audit_event_tenant_recorded_idx
    ON audit_event (tenant_id, recorded_at, id);
```

A partial index is not sufficient because the job needs the oldest eligible rows
and the count of held rows.

### 6.3 Trigger guard

The existing `audit_event_no_delete` trigger remains. It is extended only to
allow a transaction-local retention marker:

```text
IF current_setting('tovaryn.retention_delete_run', true) IS NULL THEN
    RAISE EXCEPTION 'audit_event is append-only: DELETE is not permitted';
END IF;
```

The function sets the marker for its transaction. Because the application role
has no `DELETE` and no `EXECUTE`, setting the marker alone cannot delete a row.
The owner can still disable triggers; that is why production access to the owner
role is part of the control boundary.

## 7. Function boundary (illustrative, not implemented)

```text
retention_delete_audit_batch(
    p_tenant_id uuid,
    p_as_of timestamptz,
    p_batch_limit integer,
    p_actor_id text
) RETURNS retention_run
```

Algorithm:

1. Validate tenant, `as_of`, batch limit and actor.
2. Take `pg_advisory_xact_lock(hashtext('retention:' || tenant || ':audit_event'))`
   so hold creation and deletion have a defined order.
3. Lock the `retention_policy` row for the tenant/category.
4. Refuse if the policy is missing, `enabled = false` or archive days are not
   positive. Return a zero-deletion result; never substitute a default.
5. Pin the policy version and compute the cutoff from `recorded_at`.
6. Select at most `p_batch_limit` candidate IDs:
   - tenant matches;
   - `recorded_at < cutoff`;
   - no active hold matches category, resource and record-time range;
   - order by `recorded_at`, `id`;
   - `FOR UPDATE SKIP LOCKED`.
7. Set the transaction-local retention marker.
8. Delete exactly the candidate IDs.
9. Insert one `retention_run` row with counts and outcome.
10. Insert `retention.audit_deleted` into `audit_event` in the same transaction.
11. Clear the marker and return the run.

If any step fails, the transaction rolls back. The job records a separate
`FAILED` run row with an error code and no deleted count. It does not retry a
transaction whose commit outcome is unknown; the next run re-reads the table.

### 7.1 Hold matching

A hold protects a row when all applicable bounds match:

- category matches;
- `released_at IS NULL` and `effective_from <= as_of`;
- if `resource_type`/`resource_id` are set, both match the event;
- if `scope_from` is set, `recorded_at >= scope_from`;
- if `scope_to` is set, `recorded_at < scope_to`.

A hold created after a batch commits cannot protect rows that batch deleted. The
advisory lock gives ordering, not retroactive protection. Operators must create
holds before a purge window.

### 7.2 Batch and idempotency

- Each invocation is a bounded batch, not an unbounded purge.
- Re-running with the same `as_of` is safe: already-deleted rows are absent and
  the next batch selects the next eligible rows.
- There is no idempotency key because the operation is a query-driven batch, not
  a caller-created object. The run row is the evidence.
- A zero-row run still writes evidence only if the policy was evaluated and the
  job ran; a disabled/missing policy should return a `SKIPPED` run or exit
  without a deletion run, depending on the approved operating model.

## 8. Disabled-by-default gates

Deletion must require all of:

1. A `retention_policy` row for the tenant/category.
2. `enabled = true` on that row.
3. Positive active/archive durations supplied by the institution.
4. An explicit deployment gate, for example
   `RETENTION_DELETION_ENABLED=true`, read by the job and not the API.
5. A reviewed ADR acceptance and D15 answer.

No code path may create a policy row or enable it implicitly. The current
migration seeds nothing.

## 9. Evidence and metrics

`retention_run` is authoritative. The audit event is for search and operational
visibility; it may age out under the same policy because the run table survives.

Proposed metrics:

- due rows, held rows and eligible rows at the last `as_of`;
- deleted rows per run;
- failed runs and error codes;
- last successful run time;
- oldest due row;
- batch duration;
- active holds.

Metrics must not include audit payloads, actor ids, hold reasons, customer data or
credentials.

## 10. Test plan

Database and role tests:

- application role cannot `UPDATE`, `DELETE` or `TRUNCATE` `audit_event`;
- application role cannot execute the retention function;
- retention role can execute it but cannot directly mutate `audit_event`;
- missing, disabled or duration-less policy deletes zero rows;
- deployment gate off deletes zero rows;
- category, resource and record-time holds each block matching rows;
- a future hold does not block at the current `as_of`;
- a released hold no longer blocks;
- batch limit is enforced and repeated runs make progress;
- a forced failure leaves no partial deletion and records no successful run;
- a successful run writes exactly one run row and one audit event;
- direct mutation of `retention_run` is rejected;
- concurrent hold creation and deletion are ordered by the advisory lock;
- platform-scope rows are not touched by a tenant run;
- restore reconciliation is a documented operational test, not an automated
  claim.

No test uses real customer data. Fixtures are synthetic.

## 11. Rollout

1. B12.2a.1 (recorded-time correction) is implemented and verified; keep the
   status query and any future deletion path on `recorded_at`.
2. Accept or reject ADR-0013.
3. If accepted, implement the role placeholders, `retention_run`, function and
   job behind disabled gates.
4. Run synthetic batches in a disposable database; verify grants with the actual
   roles, not the owner.
5. Obtain D15 durations and the institution's purge/backup position.
6. Schedule a dry run, review counts, then enable one tenant under change
   control.
7. Extend `ops/runbooks/audit-retention.md` with rollback, restore and
   reconciliation.

## 12. Open decisions

- Option A versus Option B.
- `recorded_at` as the deletion clock. The B12.2a.1 correction has switched the
  read-only status and time-scoped holds; ADR-0013 must still accept the clock
  for deletion.
- How `retention_run` itself is retained.
- Platform-scope audit evidence.
- Role ownership and credential provisioning.
- Backup/replica/export purge scope.
- Record-time versus business-time holds.
- Who authorizes manual runs and what evidence is required.
- D15 durations, classification, residency and keys. Durations are proposed, not
  approved, in the [D15 retention proposal](24-D15_Retention_Proposal.md).
- The relationship-end clock: `recorded_at` alone could delete evidence about a
  customer who is still active (proposal §8.1). This blocks deletion of
  customer-linked events.
- Where a country profile's start event, legal maximum, source and approval are
  stored (proposal §8.2). The current policy holds lengths in days only.

Until these are answered, the only supported behavior is read-only status and
indefinite retention.
