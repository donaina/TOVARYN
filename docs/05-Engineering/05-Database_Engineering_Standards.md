---
id: BOS-ENG-DB-001
title: Database Engineering Standards
version: 1.0.0
status: Draft
owner: Engineering & Data
category: Engineering
parent: TOVARYN Data Architecture
last_updated: 2026-09-24
---

# TOVARYN Database Engineering Standards

## 1. Purpose

This document defines engineering standards for operational TOVARYN databases.

It covers:

- Schema design
- Ownership
- Migrations
- Transactions
- Indexing
- Integrity
- Performance
- Security
- Backup
- Recovery
- Multi-tenancy
- Audit-sensitive data

---

# 2. Ownership

Every table, collection, schema, or equivalent persistent object shall have a clear owning domain.

---

# 3. Cross-Domain Access

A service shall not directly mutate another domain's tables.

Direct read access should also be avoided except for explicitly approved transitional or analytical cases.

---

# 4. Schema Naming

Database object naming shall follow one consistent convention per technology.

Example relational style:

```text
snake_case
```

such as:

```text
workflow_instance
case_assignment
partner_application
```

---

# 5. Primary Keys

Every persistent business entity shall have a stable primary identifier.

Avoid using:

- Email
- phone number
- account display number
- customer name

as the primary technical key.

---

# 6. External References

External-system identifiers shall be stored separately from internal IDs.

Example:

```text
id
cba_customer_id
provider_reference
```

---

# 7. Tenant Keys

Tenant-aware records shall contain an enforceable tenant boundary where the selected tenancy model requires it.

---

# 8. Timestamps

Standard persistent timestamps should include where relevant:

```text
created_at
updated_at
```

Use consistent UTC-based instant storage.

---

# 9. Business Dates

Business date shall use a dedicated field rather than overloading `created_at`.

Examples:

```text
business_date
value_date
settlement_date
```

---

# 10. Monetary Columns

Money shall use exact decimal or integer-minor-unit representation.

Never use binary floating-point storage for exact financial amounts.

---

# 11. Currency

Money fields shall have explicit currency where the table can contain multiple currencies.

---

# 12. Precision

Decimal precision and scale shall be defined explicitly.

Example:

```text
DECIMAL(20, 4)
```

is illustrative only; actual precision shall match business requirements.

---

# 13. Status Fields

Statuses shall use constrained values.

Options may include:

- Database enum
- Check constraint
- Application enum plus validation

The chosen approach shall account for migration complexity.

---

# 14. Nullability

Columns shall be `NOT NULL` where absence is not a valid domain state.

Null should have one clear semantic meaning.

---

# 15. Defaults

Database defaults shall not create misleading business state.

Example:

Avoid defaulting approval status to `APPROVED`.

---

# 16. Constraints

Use database constraints where they protect universally valid invariants.

Examples:

- Unique identifier
- Non-null key
- valid foreign key within owned schema
- non-negative sequence

---

# 17. Application vs Database Rules

Complex domain policy should live primarily in the application/domain layer.

Database constraints should enforce structural integrity.

---

# 18. Foreign Keys

Foreign keys are appropriate within one owned data boundary.

Cross-service databases shall not normally be coupled through physical foreign keys.

---

# 19. Indexing

Indexes shall support known access paths.

Every frequently queried filter, join, or ordering path should be evaluated for indexing.

---

# 20. Over-Indexing

Every index has write/storage cost.

Do not add indexes without expected access justification.

---

# 21. Composite Indexes

Composite index field ordering shall reflect actual query patterns.

---

# 22. Unique Indexes

Uniqueness required for correctness should be enforced by the database where appropriate.

Examples:

- Idempotency key within scope
- External reference within provider scope
- User identifier within tenant

---

# 23. Query Review

Slow or high-volume queries shall be reviewed using execution plans or equivalent database tooling.

---

# 24. Full Table Scans

A full scan is not automatically wrong.

It is unacceptable when expected production volume makes it unsafe and a better access path is available.

---

# 25. Pagination

Large operational result sets shall use pagination.

Keyset/cursor patterns should be considered for high-volume continuously changing datasets.

---

# 26. N+1

Database access layers shall avoid N+1 patterns for list endpoints.

---

# 27. Transactions

Use transactions where multiple local changes must succeed atomically.

---

# 28. Transaction Scope

Transactions shall remain as short as practical.

Do not wait on remote APIs inside an open DB transaction without documented architectural justification.

---

# 29. Isolation Levels

Isolation level shall be selected based on actual consistency needs.

Do not increase isolation globally without considering contention and throughput.

---

# 30. Lost Updates

Where concurrent updates matter, use:

- Optimistic locking
- Pessimistic locking
- Atomic conditional update

as appropriate.

---

# 31. Lock Ordering

Where multiple locks are acquired, consistent ordering should be used to reduce deadlock risk.

---

# 32. Deadlocks

Applications shall:

- Detect deadlock errors
- classify them
- retry only where safe

---

# 33. Idempotency Storage

Idempotency records shall be protected by appropriate uniqueness constraints.

---

# 34. Audit Tables

Audit evidence shall not be mixed casually with mutable operational history.

Critical audit storage should have stronger immutability controls.

---

# 35. Soft Delete

Soft deletion may be used when historical references must remain.

Typical fields:

```text
deleted_at
deleted_by
```

Use only when the domain actually needs soft deletion.

---

# 36. Archival

High-volume historical records may move to archive stores according to lifecycle policy.

Archive design shall preserve required query and audit capability.

---

# 37. Database Migrations

Every schema change shall use a version-controlled migration.

Manual production schema edits are exceptional.

---

# 38. Migration Properties

Migrations shall be:

- Ordered
- Repeatable in intended sequence
- Tested
- Observable
- Documented where risky

---

# 39. Backward-Compatible Migration

For zero/minimal-downtime deployments, prefer expand-and-contract.

Example:

```text
1. Add new nullable column
2. Deploy compatible application
3. Backfill
4. Switch reads/writes
5. Enforce constraint
6. Remove old column later
```

---

# 40. Destructive Migrations

Dropping or irreversibly transforming data shall require explicit review.

---

# 41. Data Backfill

Large backfills should:

- Batch work
- avoid long locks
- expose progress
- support restart
- be observable

---

# 42. Migration Locks

Migration behavior shall account for database locking impact in production.

---

# 43. Seed Data

Reference-data seeding shall be versioned.

Seed scripts shall be idempotent where repeated execution is possible.

---

# 44. Production Data Fixes

Manual data correction shall use:

- Approved script/process
- review
- backup or rollback strategy
- audit
- validation

---

# 45. Database Credentials

Each service should use a dedicated database identity with least privilege.

---

# 46. Human Access

Production database human access shall be limited and auditable.

---

# 47. Read-Only Access

Where analysts/support require direct access, use governed read-only mechanisms rather than broad administrative credentials.

---

# 48. Encryption

Sensitive database connections shall use encrypted transport.

At-rest encryption shall follow Security Architecture.

---

# 49. Sensitive Columns

Sensitive fields may require:

- Encryption
- tokenization
- masking

depending on classification.

---

# 50. Backups

Production stateful databases shall have automated backups.

---

# 51. Backup Monitoring

Backup jobs shall be monitored for success and age.

---

# 52. Restore Testing

Restore tests shall occur periodically.

A backup is not considered operationally validated until restore procedures are tested.

---

# 53. Replication

Replication topology shall match availability and recovery requirements.

Replication is not a substitute for backup.

---

# 54. Read Replicas

Read replicas may support:

- reporting
- high-volume reads

but stale-data behavior shall be understood.

---

# 55. Failover

Applications shall handle database failover without assuming connection identity remains unchanged.

---

# 56. Connection Pooling

Services shall use bounded connection pools.

Pool sizes shall account for:

- Number of service instances
- DB connection capacity
- worker processes

---

# 57. Connection Leaks

Pool telemetry should detect connection exhaustion and leaks.

---

# 58. Query Timeout

Long-running queries should have appropriate timeouts where supported.

---

# 59. Database Observability

Metrics should include:

- Connections
- Query latency
- Slow queries
- Locks
- Deadlocks
- Replication lag
- Storage
- CPU
- Backup status

---

# 60. Multi-Tenant Queries

Shared-database tenancy shall include tenant context in every tenant-owned query path.

---

# 61. Tenant Isolation Testing

Automated tests shall verify that queries cannot return records from another tenant.

---

# 62. Schema Changes and Events

Schema changes affecting event or API payloads shall coordinate contract evolution.

---

# 63. Data Retention

Retention processes shall be implemented as governed scheduled jobs, not ad hoc deletion scripts.

---

# 64. Hard Delete

Hard deletion requires confirmation that:

- Retention permits it
- no required audit/history remains
- downstream copies are addressed

---

# 65. Database Documentation

Each owned schema should document:

- Main tables
- Ownership
- Key relationships
- Critical indexes
- Retention
- PII/sensitive classification

---

# 66. Acceptance Criteria

Database Engineering Standards are adopted when:

1. Database ownership is explicit.
2. Money uses exact types.
3. schema migrations are version-controlled.
4. Production schema changes are reviewed.
5. Indexes reflect query patterns.
6. Cross-domain writes are prohibited.
7. Backup and restore procedures exist.
8. Human production access is restricted.
9. Tenant isolation is enforced and tested.
10. Database health is observable.
