---
id: ADR-0013
title: Audit retention deletion boundary
version: 0.1.1
status: Proposed
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-10-23
---

# ADR-0013: Audit retention deletion boundary

## Status

**Proposed — decision pending.** This record frames the deletion boundary for
B12.2b. It does not approve a deletion mechanism, a retention duration, a
production role grant or a partition migration. B12.2a remains configuration,
legal hold and read-only status only.

## Context

B12.2a added `retention_policy`, immutable `retention_policy_version` history,
`retention_hold` and a read-only eligibility query. It deliberately added no
deletion path. The `audit_event` table still rejects `UPDATE`, `DELETE` and
`TRUNCATE` in database triggers, and no production retention policy is seeded.

Several facts constrain the next step:

- **D15 is open.** The bank must supply data classification, residency, keys,
  retention and purge policy. No duration may be invented. See
  `docs/07-Database/09-Data_Retention_and_Archival.md` §65.
- **The audit table is append-only by trigger.** A deletion path needs either a
  controlled exception to that guard or a partition lifecycle that never issues
  a row `DELETE`. The current trigger comment already notes that the table owner
  can disable a trigger; deployment role separation is the real control.
- **Two clocks exist.** `occurred_at` is supplied by the producer; `recorded_at`
  is set by the database. B12.2a originally used `occurred_at` for the read-only
  cutoff and time-scoped holds. That is useful for a business-time question but
  unsafe as a deletion clock: a backdated event could appear due immediately.
  B12.2a.1 corrected the read-only status and hold matching to `recorded_at`.
  `recorded_at` remains the proposed retention clock.
- **Policies are tenant-scoped.** `audit_event` also supports `PLATFORM` events
  with no tenant. No tenant policy can govern those rows.
- **Holds are row-scoped or category-wide.** A time-scoped hold is a record-time
  range; B12.2a.1 applies it to `recorded_at`.
- **Deletion is not erasure from backups.** A primary-database delete does not
  remove point-in-time recovery, replicas, exports or off-host backups. Restore
  can reintroduce deleted rows unless retention is reconciled after recovery.
- **The reference build has no production role split.** Tests use the migration
  owner. A production deletion path cannot rely on the application role
  voluntarily withholding `DELETE`.

The question is not "how do we run `DELETE`?" It is "which control boundary lets
an authorized retention process remove only eligible evidence without turning
every application bug or credential into an evidence-erasure path?"

## Decision

**Pending.** No option is accepted.

The **proposed recommendation for review** is:

> For the reference MVP, use row-level deletion through a dedicated retention
> database role and a `SECURITY DEFINER` function. Use `recorded_at` as the
> retention clock. Keep the job disabled unless both an enabled tenant policy and
> an explicit deployment gate are present. Write one append-only `retention_run`
> row per batch. Defer time-partition dropping until measured volume justifies
> it.

The recommendation is not approval of B12.2b. It is the shape the design package
in `docs/09-Implementation/23-Audit_Retention_Deletion_Design.md` asks reviewers
to accept or reject.

## Decision drivers

- Legal hold precision: one held resource should not block deletion of unrelated
  evidence if that can be avoided.
- Append-only evidence: the ordinary application path must never be able to
  mutate or delete audit history.
- Least privilege: the application role and the retention role must be distinct.
- Auditability: every deletion batch needs durable evidence outside the rows it
  deletes.
- Operability: the mechanism must fail closed, be observable and be recoverable.
- Migration cost: avoid a table rewrite before measured need.
- Vendor neutrality: the decision is TOVARYN-internal and does not depend on a
  CBA or a third-party archive product.
- D15 independence: the mechanism can be designed without choosing a duration;
  enabling it cannot.

## Options considered

### Option A — Row-level controlled deletion (proposed for the reference MVP)

A dedicated `tovaryn_retention` role may execute one owned function. The function
checks an enabled policy, active holds, a batch limit and a caller-supplied
`as_of`, deletes only `audit_event` rows with `recorded_at < cutoff`, writes one
append-only `retention_run` row and an audit event in the same transaction, and
returns counts. The application role has no `DELETE` on `audit_event` and no
`EXECUTE` on the function.

Advantages:

- Holds can protect individual resources without blocking an entire time bucket.
- No table rewrite or partition migration.
- A batch limit bounds lock time and evidence size.
- The deletion evidence can live in a separate append-only table.

Disadvantages:

- The append-only trigger needs a controlled exception. The exception is only
  safe if role separation is real.
- Table bloat and vacuum need operational attention.
- A compromised retention credential can delete any eligible row until the
  credential is revoked.
- Backups still contain the rows; the design cannot claim physical erasure.

### Option B — Time-partition drop

Create a partitioned audit table keyed by `recorded_at` (monthly or another
approved interval). Retention detaches or drops a whole partition after it is
entirely older than the cutoff. The row-level append-only trigger remains
untouched for ordinary roles.

Advantages:

- No row `DELETE` in the retention path; the ordinary append-only guard remains
  intact.
- Partition drop is efficient at large volume.
- The retention unit is easy to explain operationally.

Disadvantages:

- A single held row can block an entire partition unless held rows are moved to a
  protected partition first.
- Converting the existing non-partitioned table is a material migration with
  index, trigger, grant and restore implications.
- Search by `occurred_at` spans partitions; query plans and indexes must be
  revalidated.
- Partition creation and detachment require DDL privileges, which are at least as
  sensitive as row deletion.

### Option C — Archive then delete

Copy eligible rows to an archive table or external immutable store, then delete
from `audit_event`.

Advantages:

- Preserves a separate historical copy.
- Can support legal export.

Disadvantages:

- Still needs a deletion exception or partition drop.
- Creates a second sensitive copy with its own access, encryption, residency and
  retention policy.
- The archive itself becomes a D15/D12 question; it does not simplify the
  control boundary.

### Option D — Retain indefinitely

Keep the current behavior: no deletion.

Advantages:

- Strongest mutation resistance.
- No new credential or role can erase evidence.
- No backup/restore reconciliation problem for primary deletes.

Disadvantages:

- Does not satisfy a production retention/purge obligation once D15 defines one.
- Storage and query cost grow without bound.
- "Indefinite by accident" is not the same as a documented retention policy.

Option D is the correct behavior **until** the decision and D15 are answered. It
is not the target production state.

## Consequences

### Positive if Option A is accepted

- The application remains unable to delete evidence.
- Holds are precise and the existing table can be retained.
- Every batch produces durable, queryable deletion evidence.
- The design can be implemented and tested with synthetic data before D15.

### Negative if Option A is accepted

- The append-only guarantee becomes "no mutation except the controlled retention
  function" rather than an absolute trigger rule.
- A second database role and credential must be provisioned and reviewed.
- The audit table needs vacuum/bloat monitoring and an index on `recorded_at`.
- Backups and replicas must be handled by a separate operational decision.

### Risks

- **Role misconfiguration:** if the application role receives `DELETE` or
  `EXECUTE`, the control boundary collapses. Verification must test the actual
  deployed grants, not only migration-owner behavior.
- **Hold race:** a hold created after a batch deletes a row cannot protect that
  row. Hold creation and deletion should share a tenant/category advisory lock,
  and operators must create holds before a purge window.
- **Wrong clock:** using `occurred_at` allows a backdated event to be purged
  early. The design requires `recorded_at`.
- **Platform gap:** platform-scope audit events have no tenant policy and would
  be retained indefinitely unless a separate platform policy is approved.
- **Restore regression:** a restore can reintroduce deleted rows. Recovery must
  include retention reconciliation, not just a database restore.
- **Evidence loss:** if `retention_run` were stored only in `audit_event`, a later
  purge could delete it. The run table must be outside the audit table's
  deletion path.

## Security impact

### Required role boundary

| Role | Intended rights | Explicitly denied |
|---|---|---|
| Migration/owner | Schema DDL, function ownership | Not used by the API or job at runtime |
| Application | `SELECT`, `INSERT` on `audit_event`; normal domain tables | `UPDATE`, `DELETE`, `TRUNCATE` on `audit_event`; `EXECUTE` on the retention function |
| Retention worker | `EXECUTE` on the retention function; `SELECT` on policy/hold/status surfaces | Direct `DELETE`/`UPDATE`/`TRUNCATE` on `audit_event`; schema DDL; creating or enabling policies |
| Auditor | Bounded `SELECT` through the audit query path | Mutation; retention execution |

The function must be owned by a role that can delete, must revoke `EXECUTE` from
`PUBLIC`, must set a safe `search_path`, and must validate every argument. The
application role must not be able to create the transaction-local guard value and
then issue `DELETE`; revoking `DELETE` is the actual control, not the guard.

### Other controls

- No HTTP route, no listening port and no public database exposure.
- The job uses a separate `DATABASE_URL`/credential from the API.
- Logs carry run id, tenant id, category, cutoff, counts and outcome. They do not
  carry audit payloads, actor ids or hold reasons.
- Policy creation/update and hold creation/release remain audited. The design
  does not add an admin API, and the retention worker cannot create or enable the
  policy that authorizes its own run.
- The deletion function takes an advisory lock per tenant/category so hold
  creation and deletion have a defined order. A hold that arrives after a batch
  cannot protect rows already deleted.
- A batch limit and statement timeout bound the transaction.
- The job refuses to start if the policy is missing, disabled or has no supplied
  durations. It also requires an explicit deployment gate. No default duration is
  substituted.

## Data impact

- **Retention clock:** `recorded_at` becomes the deletion clock. A new index on
  `(tenant_id, recorded_at, id)` is required. Search and display continue to use
  `occurred_at`.
- **Hold time scope:** `scope_from`/`scope_to` apply to `recorded_at`, matching
  the existing "record-time range" wording. Business-time holds are not modeled
  in this decision; a future legal requirement may need an explicit basis field.
- **Deletion evidence:** `retention_run` is append-only and outside the
  `audit_event` deletion path. It records tenant, category, policy id/version,
  `as_of`, cutoff, batch limit, deleted count, held count, outcome, error code and
  actor. Its own retention is a D15 question.
- **Audit events about retention:** `retention.audit_deleted` is written in the
  same transaction as a successful batch. The run table is authoritative; older
  retention audit events may age out under the same policy. An auditor who needs
  deletion history queries `retention_run`.
- **Platform scope:** `PLATFORM` events have no tenant and no policy row. They
  remain outside tenant deletion until a platform policy is approved.
- **Backups/replicas:** deletion is logical, not physical erasure from backups,
  replicas or exports. The operational decision must state what "purge" means for
  each copy.
- **CBA:** no CBA data is touched. This is TOVARYN-owned audit evidence only.

## Operational impact

- A one-shot command (proposed name `retention:audit:run`) would be scheduled
  outside the API process. It would support a dry run and a bounded batch size.
- The job is disabled by default through two independent gates: no/enabled=false
  policy, and an explicit deployment flag. Either alone must result in zero
  deletion.
- Metrics: due count, held count, deleted count per run, failed runs, last
  successful run, oldest due row and batch duration. No record-level payloads.
- Failure behavior: transaction rollback; a failed run is recorded in a separate
  transaction with an error code; the next run retries the same eligible rows.
  There is no blind retry after an unknown commit outcome — the next run re-reads
  the table.
- Restore/recovery: run retention reconciliation after any restore and document
  the backup expiry that eventually removes the deleted copy.
- Runbook: extend `ops/runbooks/audit-retention.md` with the job, credential,
  scheduling, dry-run, rollback and restore steps before enabling it.

## Migration / implementation notes

1. **Prerequisite correction (B12.2a.1, implemented):** the read-only status
   query and time-scoped hold matching now use `recorded_at`; the
   `(tenant_id, recorded_at, id)` index, runbook, tests and "record-time" wording
   are updated. No deletion is added in this correction.
2. **ADR acceptance:** choose Option A or B and record approvers. D15 durations
   may still be absent; the mechanism stays disabled.
3. **Schema:** add `retention_run` with append-only guards; add the deletion
   function and grants only if Option A is accepted. If Option B is accepted,
   replace this step with a partition migration design and a held-row strategy.
4. **Job:** implement one bounded batch per invocation, dry-run first, explicit
   deployment gate, no API route.
5. **Verification:** test the deployed role grants, not only the owner. Test
   missing/disabled policy, active category/resource/time holds, batch limits,
   concurrent hold creation, rollback, run evidence, restore reconciliation and
   direct-mutation denial.
6. **Enablement:** only after ADR acceptance, D15 durations, role provisioning,
   runbook review and synthetic evidence.

## Validation

The decision is validated when:

- An application-role connection cannot `DELETE`, `UPDATE` or `TRUNCATE`
  `audit_event` and cannot execute the retention function.
- A retention-role connection can execute the function but cannot directly mutate
  `audit_event`.
- No policy, a disabled policy or a missing deployment gate deletes zero rows.
- A category-wide hold, a resource hold and a record-time hold each prevent the
  matching rows from being deleted.
- A batch never exceeds its limit, and a second run makes progress.
- A successful batch writes exactly one `retention_run` row and one audit event in
  the same transaction.
- A forced failure leaves no partial deletion and records a failed run.
- Restoring a backup does not silently reintroduce rows without a reconciliation
  record.

## Open questions for review

1. Accept Option A (row-level controlled deletion), Option B (partition drop) or
   a different boundary?
2. Accept `recorded_at` as the retention clock for deletion? B12.2a.1 has
   already applied it to the read-only status and time-scoped holds.
3. What is the deletion evidence retention rule for `retention_run` itself?
4. How are `PLATFORM` audit events governed? A platform policy needs a separate
   decision.
5. Who provisions and owns the retention database role and credential?
6. Does the institution define "purge" to include backups, replicas and exports,
   or only the primary database?
7. Are time-scoped holds record-time or business-time? This ADR assumes
   record-time.
8. Who authorizes a manual run, and what is the change-control record?
9. D15: the durations, classification, residency and key policy that make
   enablement lawful.

## References

- [B12.2b deletion design](../docs/09-Implementation/23-Audit_Retention_Deletion_Design.md)
- [Audit Data Model](../docs/07-Database/11-Audit_Data_Model.md) §38–§48, §57
- [Data Retention and Archival](../docs/07-Database/09-Data_Retention_and_Archival.md) §20–§23, §34, §45, §47, §57–§65
- [Full Build Decision Register](../docs/09-Implementation/20-Full_Build_Decision_Register.md) D15
- [B12.2a runbook](../ops/runbooks/audit-retention.md)
- [ADR framework](README.md)
