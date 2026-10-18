---
id: BOS-DB-MIG-001
title: Database Migration Strategy
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Database Migration Strategy

## 1. Purpose

This document defines how TOVARYN database schemas and production data structures evolve safely over time.

The migration strategy covers:

- Schema changes
- Data backfills
- Index changes
- Constraint changes
- Tenant upgrades
- Compatibility across application versions
- Rollback and forward recovery
- Production execution

The objective is to ensure that database evolution does not create uncontrolled downtime, data loss, or application incompatibility.

---

# 2. Core Principles

## DB-MIG-PRN-001 — Every Production Schema Change Is Versioned

Production database changes shall be represented by a controlled migration artifact.

## DB-MIG-PRN-002 — Migrations Are Part of the Release

A feature is not complete if its required database migration is undefined or untested.

## DB-MIG-PRN-003 — Prefer Backward-Compatible Evolution

Schema changes should support gradual deployment where possible.

## DB-MIG-PRN-004 — Destructive Change Is Deliberate

Dropping or rewriting production data requires explicit review and recovery planning.

## DB-MIG-PRN-005 — Forward Recovery Is Often Safer Than Rollback

Where data transformations cannot be reversed safely, the migration plan shall prioritize a known forward-fix strategy.

---

# 3. Migration Ownership

Each domain owns migrations for the database objects it owns.

Examples:

```text id="dbmig1"
Workflow Service
→ workflow migrations

Case Service
→ case-management migrations

BaaS Service
→ partner-domain migrations
```

One service shall not casually alter another domain's tables.

---

# 4. Migration Repository

Migration files shall live with the owning application or in a clearly governed domain migration repository.

---

# 5. Migration Sequence

Migrations shall have deterministic ordering.

This may use:

- Sequence numbers
- timestamps
- framework-generated immutable IDs

The selected mechanism shall remain consistent per repository.

---

# 6. Immutable Applied Migrations

Once a migration has been applied to a shared production environment, its historical contents shall not normally be edited.

Fixes should use a new migration.

---

# 7. Migration Metadata

A production database should be able to determine:

- Applied migration
- application/schema version
- execution status
- execution time

---

# 8. Expand-and-Contract

Backward-compatible schema evolution should follow:

```text id="dbmig2"
Expand
  ↓
Deploy Compatible Application
  ↓
Backfill / Migrate Data
  ↓
Switch Reads/Writes
  ↓
Verify
  ↓
Contract
```

---

# 9. Expand Phase

The expand phase may introduce:

- New nullable column
- new table
- new index
- new API-compatible data structure

without immediately removing the old representation.

---

# 10. Application Compatibility

During rolling deployment, both old and new application versions may run simultaneously.

Database changes shall account for that mixed-version window.

---

# 11. Contract Phase

Only after consumers have migrated and data has been validated should obsolete:

- Columns
- constraints
- tables
- indexes

be removed.

---

# 12. Adding Columns

Adding a nullable column is usually safer than immediately adding a non-null field requiring values for every historical row.

---

# 13. Adding Required Columns

A safer pattern may be:

```text id="dbmig3"
1. Add nullable column.
2. Deploy compatible application.
3. Backfill.
4. Validate completeness.
5. Add NOT NULL constraint.
```

---

# 14. Renaming Columns

Direct production rename may break old application versions.

Safer approach:

```text id="dbmig4"
Add new column
→ dual compatibility
→ backfill
→ switch application
→ remove old column later
```

---

# 15. Dropping Columns

A column shall only be dropped after confirming:

- Application no longer reads it
- application no longer writes it
- reporting/analytics no longer depend on it
- rollback does not require it
- retention obligations are satisfied

---

# 16. Changing Data Types

Type changes require review for:

- Conversion accuracy
- storage impact
- index behavior
- lock behavior
- application compatibility

---

# 17. Enum Evolution

Database enums can be operationally restrictive.

Where the selected database makes enum modification difficult, lookup tables or constrained strings may be preferable.

The physical design shall consider expected lifecycle changes.

---

# 18. Constraint Introduction

New constraints should be introduced only after existing data has been validated.

---

# 19. Unique Constraint Migration

Before adding uniqueness:

1. Detect duplicates.
2. resolve or classify them.
3. backfill normalized values if required.
4. create constraint.
5. verify application handling of conflicts.

---

# 20. Foreign Key Introduction

Before adding a foreign key:

- Orphans shall be identified.
- cross-domain ownership shall be verified.
- delete/update behavior shall be explicit.

---

# 21. Index Creation

Large production index creation shall consider:

- Table size
- locking
- CPU
- storage
- replication lag

Online/concurrent index mechanisms should be used where the selected database supports them and where safe.

---

# 22. Index Removal

An index shall not be removed solely because it appears unused during a short observation window.

Review:

- Query plans
- periodic jobs
- month-end/reporting activity
- failover/read-replica behavior

---

# 23. Data Migration

Schema migration and data migration are related but distinct.

Large data transformations should often use controlled jobs rather than one massive transactional DDL migration.

---

# 24. Backfill Jobs

Backfills shall support:

- Batching
- progress tracking
- restartability
- bounded load
- observability

---

# 25. Backfill Idempotency

A backfill should safely resume after interruption.

---

# 26. Backfill Example

Preferred conceptual pattern:

```text id="dbmig5"
SELECT next batch
→ transform
→ update
→ checkpoint
→ repeat
```

rather than one unbounded operation over the entire dataset.

---

# 27. Backfill Validation

Validation may include:

- Row counts
- null counts
- checksums
- sample comparison
- business-rule checks

---

# 28. Dual Write During Migration

Temporary dual-write may be necessary.

If used, define:

- Primary representation
- synchronization behavior
- conflict resolution
- monitoring
- removal date

---

# 29. Dual Read

A migration may temporarily compare old and new representations.

Shadow-read comparison can help validate transformation before cutover.

---

# 30. Cutover

Cutover shall define:

- Start condition
- owner
- expected duration
- verification
- rollback/forward path

---

# 31. Destructive Migration

Destructive operations include:

- DROP TABLE
- DROP COLUMN
- data truncation
- irreversible rewrite

They require additional review.

---

# 32. Destructive Migration Evidence

Required evidence should include:

- Why removal is safe
- backup/recovery status
- dependency analysis
- migration test result
- rollback/forward plan

---

# 33. Rollback

Rollback is appropriate only if the database state can be returned safely.

Application rollback does not automatically imply database rollback.

---

# 34. Irreversible Migration

If a migration is irreversible, it shall be marked accordingly.

The deployment plan shall specify forward recovery.

---

# 35. Forward Recovery

Example:

```text id="dbmig6"
Bad data transformation
→ stop affected processing
→ deploy correction migration
→ repair affected rows
→ validate
```

---

# 36. Migration Transactions

Small migrations may run transactionally where supported.

Large migrations should not automatically hold one transaction for an excessive duration.

---

# 37. Lock Risk

Before production, high-risk migrations shall be assessed for:

- Table locks
- row locks
- metadata locks
- blocking
- deadlocks

---

# 38. Timeout

Migration tooling should use controlled lock/query timeouts so a migration does not block production indefinitely.

---

# 39. Maintenance Window

A maintenance window may be required when a safe online migration is not possible.

Downtime shall be an explicit decision, not an accidental consequence.

---

# 40. Production Approval

High-risk production migrations may require:

- Database reviewer
- service owner
- change approval
- operational readiness confirmation

---

# 41. CI Validation

CI should validate migrations by creating a clean database and applying all migrations.

---

# 42. Upgrade-Path Testing

Migration tests shall also validate upgrade from the expected currently supported production schema.

A clean install alone is insufficient.

---

# 43. Historical Upgrade Testing

For systems supporting multiple release lines, test required upgrade paths explicitly.

---

# 44. Seed Data

Required seed/reference data changes shall be versioned.

---

# 45. Seed Idempotency

Seed operations should be safe to repeat where possible.

---

# 46. Environment-Specific Data

Production-only identifiers, credentials, or tenant-specific values shall not be hardcoded into generic schema migrations.

---

# 47. Tenant Migrations

For multi-tenant database/schema models, migrations shall track:

- Tenant
- target version
- current version
- execution status

---

# 48. Tenant Migration Failure

One tenant's migration failure shall be operationally visible.

The platform shall avoid falsely marking the entire fleet successfully upgraded.

---

# 49. Dedicated Tenant Database

When databases are isolated per tenant, migration orchestration shall support controlled batching.

Example:

```text id="dbmig7"
Canary tenants
→ small batch
→ larger batch
→ complete fleet
```

---

# 50. Migration Observability

Metrics/logs should capture:

- Migration start
- migration finish
- duration
- rows processed
- errors
- current version

---

# 51. Migration Audit

Production migration execution shall record:

- Migration ID
- environment
- database/tenant
- executor
- release
- outcome

---

# 52. Emergency Migration

Emergency schema changes still require:

- Versioned artifact
- review where possible
- validation
- follow-up documentation

---

# 53. Manual Production SQL

Manual SQL used during an incident shall be:

- Captured
- reviewed afterward
- incorporated into managed state if it changes schema/data expectations

---

# 54. Database Restore and Migrations

After restore, the database migration version shall be checked before application traffic resumes.

---

# 55. Migration Runbook

High-risk migrations should include a runbook containing:

```text id="dbmig8"
Pre-check
Execution
Monitoring
Validation
Rollback/Forward Recovery
Post-check
```

---

# 56. Migration Acceptance Criteria

The Database Migration Strategy is acceptable when:

1. Every production schema change is versioned.
2. Applied migrations are immutable.
3. Backward-compatible evolution is preferred.
4. Rolling-deployment compatibility is considered.
5. Large backfills are restartable and observable.
6. Destructive migrations receive additional review.
7. Rollback and forward recovery are distinguished.
8. Tenant migration status is trackable.
9. CI tests clean installation and real upgrade paths.
10. Production migration history is auditable.
