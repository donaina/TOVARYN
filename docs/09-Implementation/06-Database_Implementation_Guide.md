---
id: BOS-IMPL-DB-001
title: Database Implementation Guide
version: 1.0.0
status: Draft
owner: Backend Engineering, Data Engineering & Platform Architecture
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Database Implementation Guide

## 1. Purpose

This document translates the TOVARYN Database Architecture and Database Engineering Standards into practical implementation requirements.

It applies to transactional databases, service-owned schemas, supporting persistence layers, migration tooling, and application database access.

This guide does not select the primary database technology. That decision remains governed by the relevant ADR.

---

# 2. Core Principle

> TOVARYN database implementation shall preserve authoritative ownership, exact financial semantics, tenant isolation, controlled schema evolution, recoverability, and auditability.

---

# 3. Source-of-Truth Boundary

TOVARYN databases shall not silently duplicate or replace authoritative CBA financial ownership.

Where the CBA owns:

- Ledger balances
- official account balances
- journal entries
- official transaction records
- interest calculations

TOVARYN persistence shall represent only the operational, orchestration, cached, indexed, analytical, or reference data required by TOVARYN.

---

# 4. Domain Ownership

Every table shall have a defined owning domain.

Example:

```text id="dbimpl1"
customers.*
workflow.*
cases.*
reconciliation.*
partners.*
audit.*
```

Exact physical schema structure depends on the selected database platform.

---

# 5. Ownership Registry

A schema ownership registry should identify:

```text id="dbimpl2"
Schema / Table
Owning Service
Owning Team
Data Classification
Tenant Scope
Retention Policy
Authoritative / Derived
```

---

# 6. Cross-Domain Writes

A service shall not directly modify another domain's owned tables.

---

# 7. Cross-Domain Reads

Direct cross-domain database reads should be minimized.

Prefer:

- Service API
- event-fed read model
- reporting model

where appropriate.

---

# 8. Shared Database Deployment

If the initial deployment uses one physical database cluster:

> Shared infrastructure does not imply shared ownership.

Logical boundaries shall remain enforceable.

---

# 9. Database Credentials

Services should use service-specific database identities where practical.

---

# 10. Least Privilege

A service database identity should receive only required privileges.

Example:

```text id="dbimpl3"
customer-service
→ customer schema read/write

customer-service
✕ treasury schema write
```

---

# 11. Administrative Credentials

Database administrator credentials shall not be embedded in ordinary application configuration.

---

# 12. Schema Naming

Schema and object naming shall follow `BOS-DB-NAME-001`.

---

# 13. Table Naming

Names should reflect business meaning rather than UI terminology.

---

# 14. Primary Keys

Primary keys shall follow `BOS-DB-ID-001`.

---

# 15. External Identifiers

External IDs such as CBA references should generally be stored separately from TOVARYN internal identifiers.

Example:

```text id="dbimpl4"
id
cba_customer_id
external_reference
```

as applicable.

---

# 16. Opaque IDs

Applications shall not derive business rules from identifier format unless the format is explicitly part of the contract.

---

# 17. Foreign Keys

Foreign-key constraints should be used within appropriate ownership boundaries when they improve integrity.

---

# 18. Cross-Domain Foreign Keys

Avoid physical foreign-key coupling between independently owned domains where it would prevent independent lifecycle management.

---

# 19. Money

Authoritative monetary values shall use exact representations.

Acceptable approaches may include:

- Fixed-precision decimal
- integer minor units

depending on domain design.

---

# 20. Floating Point

Binary floating-point types shall not be used for authoritative monetary arithmetic.

---

# 21. Currency

Multi-currency monetary values shall store currency explicitly.

---

# 22. Precision

Precision and scale shall be determined from supported product/currency requirements rather than arbitrary defaults.

---

# 23. Rates

Rates shall define:

- Representation
- scale
- rounding behavior

---

# 24. Rounding

Rounding shall be performed according to documented business rules.

---

# 25. Date Types

Use date-only types for actual business dates where time-of-day is not part of the meaning.

---

# 26. Timestamps

System timestamps shall preserve sufficient precision and timezone semantics.

---

# 27. UTC

System event timestamps should normally be persisted in UTC or an equivalent unambiguous instant representation.

---

# 28. Business Date

Do not infer banking business date from UTC date.

Persist business date explicitly where required.

---

# 29. Effective Date

Where relevant, distinguish:

```text id="dbimpl5"
created_at
updated_at
business_date
effective_date
value_date
posted_at
```

These fields are not interchangeable.

---

# 30. Audit Columns

Ordinary domain tables may include metadata such as:

```text id="dbimpl6"
created_at
created_by
updated_at
updated_by
```

where appropriate.

These do not replace the dedicated audit model.

---

# 31. Soft Delete

Soft deletion shall not be adopted universally.

Use it only where business/audit requirements justify it.

---

# 32. Hard Delete

Deletion of regulated, financial, or auditable records shall follow retention and legal requirements.

---

# 33. Immutable Records

Some record classes may be append-only or immutable after creation.

Examples may include:

- Audit events
- selected financial-operation evidence
- event/outbox history

according to domain requirements.

---

# 34. Status Columns

Status values shall use controlled enumerations/reference values.

Avoid uncontrolled free-text state.

---

# 35. State Transition Enforcement

Critical state transitions should be validated by application/domain logic.

Database constraints may reinforce invariants where appropriate.

---

# 36. Check Constraints

Use database constraints for invariants that the database can reliably enforce.

---

# 37. Uniqueness

Business uniqueness rules should use appropriate unique constraints where possible.

Application-only checks are vulnerable to race conditions.

---

# 38. Idempotency Tables

Duplicate-sensitive operations may require persistent idempotency records.

Conceptually:

```text id="dbimpl7"
idempotency_key
scope
request_fingerprint
status
resource_id
response_reference
created_at
expires_at
```

Exact schema is API/domain-specific.

---

# 39. Concurrency

Use explicit concurrency control where concurrent updates could create lost changes.

Potential techniques include:

- Optimistic version column
- conditional update
- row locking

depending on workflow.

---

# 40. Version Column

Example:

```text id="dbimpl8"
version = version + 1
```

with updates conditioned on the previously read version.

---

# 41. Transactions

Local multi-record business changes should use ACID transactions where appropriate.

---

# 42. Transaction Size

Keep database transactions bounded.

Do not hold transactions open across long user interaction or slow external calls.

---

# 43. Isolation Levels

Transaction isolation shall be chosen based on correctness requirements.

Do not globally increase isolation without understanding performance/concurrency impact.

---

# 44. External Calls

Avoid:

```text id="dbimpl9"
BEGIN
→ Update DB
→ Wait 30 seconds for external API
→ COMMIT
```

where a safer orchestration pattern is available.

---

# 45. Outbox

Where a committed domain change must reliably produce an event, use a transactional outbox pattern where appropriate.

---

# 46. Outbox Table

Conceptually:

```text id="dbimpl10"
event_id
aggregate_type
aggregate_id
event_type
payload
occurred_at
publication_status
```

The exact implementation shall follow Event Architecture.

---

# 47. Inbox

Consumers may maintain an inbox/deduplication table for messages whose repeated processing would be unsafe.

---

# 48. Migration Files

Every schema change shall use a version-controlled migration.

---

# 49. No Unmanaged Production DDL

Manual production DDL shall not be the standard deployment mechanism.

---

# 50. Migration Naming

Migration files should be:

- Ordered
- identifiable
- descriptive

according to selected tooling.

---

# 51. Migration Immutability

A migration already applied to shared/production environments should generally not be silently rewritten.

Create a corrective migration.

---

# 52. Expand-Contract

Backward-compatible schema evolution should use:

```text id="dbimpl11"
Expand
→ Deploy Compatible Code
→ Migrate / Backfill
→ Switch Usage
→ Contract
```

---

# 53. Additive Changes

Prefer additive changes before destructive changes.

---

# 54. Column Rename

A direct production column rename may break older application instances.

Use compatibility migration where rolling deployment requires version overlap.

---

# 55. Column Removal

Before dropping a column:

1. Remove application dependency.
2. verify no active consumer.
3. complete required retention/migration.
4. deploy schema removal later.

---

# 56. Large Migrations

Large table changes require explicit planning for:

- Locks
- execution time
- disk growth
- replication
- rollback
- application compatibility

---

# 57. Backfills

Backfills shall be:

- Bounded
- resumable where practical
- observable
- safe under concurrent traffic

---

# 58. Migration CI

CI should validate:

- Migration syntax
- forward migration
- application compatibility

and, where appropriate, upgrade from representative previous schema state.

---

# 59. Rollback

Database rollback strategy shall not assume every migration can be safely reversed.

---

# 60. Forward Fix

For destructive/irreversible migrations, a forward-fix strategy may be safer than automated rollback.

---

# 61. Indexing

Indexes shall support observed or expected access patterns.

---

# 62. Index Cost

Every index has write/storage cost.

Do not index every column automatically.

---

# 63. Composite Indexes

Composite index ordering shall reflect actual query predicates and sort patterns.

---

# 64. Tenant Indexes

Shared-table multi-tenant queries will commonly require tenant-aware indexes.

Exact indexing depends on the approved tenancy model.

---

# 65. Unique Tenant Values

Tenant-scoped uniqueness should typically include tenant identity.

Conceptually:

```text id="dbimpl12"
UNIQUE (tenant_id, external_reference)
```

where appropriate.

---

# 66. Query Plans

High-impact queries should be reviewed using database query-plan tooling.

---

# 67. Slow Queries

Production database monitoring should identify slow/high-cost queries.

---

# 68. N+1 Queries

Application data access shall avoid uncontrolled N+1 query patterns.

---

# 69. Pagination

Large operational datasets shall use bounded pagination.

---

# 70. Offset Pagination

Large/high-churn datasets should prefer cursor/keyset pagination where appropriate.

---

# 71. Reporting

Heavy analytical/reporting workloads should not unnecessarily compete with critical transactional processing.

---

# 72. Read Models

Reporting may use:

- Read replicas
- materialized views
- event-fed reporting models
- analytical platforms

depending on architecture.

---

# 73. Cache

Cache shall not become an undocumented substitute for database correctness.

---

# 74. Cache Invalidation

Every cache implementation shall define invalidation/freshness semantics.

---

# 75. Multi-Tenancy

Database implementation shall conform to the approved multi-tenancy ADR.

---

# 76. Tenant Column

If shared-schema tenancy is selected, tenant-owned tables shall carry appropriate tenant identity.

---

# 77. Tenant Enforcement

Tenant scoping should be reinforced at multiple layers where supported:

```text id="dbimpl13"
Authenticated Context
→ Application Query Scope
→ Repository/Data Layer
→ Database Policy/Constraint where appropriate
```

---

# 78. Tenant Leakage Testing

Automated tests shall attempt cross-tenant access.

---

# 79. Reference Data

Reference data shall follow `BOS-DB-REF-001`.

---

# 80. Reference Data Migration

System reference values required by code should be version-controlled and deployed predictably.

---

# 81. Customer Data Classification

Columns/tables containing sensitive information should be classified according to `BOS-DB-CLASS-001`.

---

# 82. Encryption at Rest

Production databases shall use approved encryption-at-rest capabilities.

---

# 83. Encryption in Transit

Database connections across network boundaries shall use approved encrypted transport.

---

# 84. Application-Level Encryption

Selected highly sensitive fields may require application-level encryption according to security architecture.

---

# 85. Searchable Encryption Trade-Off

Encryption choices shall consider whether fields must support:

- Equality search
- range query
- sorting
- indexing

without weakening security silently.

---

# 86. Passwords

Passwords shall not be stored as reversible plaintext.

Identity credentials belong to the approved identity architecture.

---

# 87. Secrets

General application secrets shall not be stored as ordinary business database records.

---

# 88. Logs vs Database

Database tables shall not be used as an uncontrolled substitute for application logs.

---

# 89. Audit Database

Audit data shall follow `BOS-DB-AUDIT-001`.

---

# 90. Audit Immutability

Application users shall not have ordinary update/delete access to audit records.

---

# 91. Retention

Retention and archival shall follow `BOS-DB-RET-001`.

---

# 92. No Invented Retention Period

Implementation shall not hardcode arbitrary retention durations without approved policy.

---

# 93. Archival

Archived data shall remain:

- Protected
- discoverable where required
- recoverable
- subject to retention/deletion rules

---

# 94. Backup

Backups shall follow `BOS-DB-BACKUP-001`.

---

# 95. Point-in-Time Recovery

Where required by the approved recovery objectives, database infrastructure should support point-in-time recovery.

---

# 96. Restore Validation

A successful backup job does not prove recoverability.

Restores shall be tested.

---

# 97. Connection Pooling

Services shall use bounded connection pools appropriate to database capacity.

---

# 98. Pool Exhaustion

Connection pool saturation shall be observable.

---

# 99. Query Timeouts

Applications should define appropriate database query timeouts.

---

# 100. Statement Cancellation

Long-running unwanted queries should be cancellable where supported.

---

# 101. Database Observability

Monitor applicable:

```text id="dbimpl14"
Connections
Query Latency
Locks
Deadlocks
Replication Lag
Storage
CPU
Memory
Cache Hit Ratio
Transaction Rate
Errors
```

---

# 102. Deadlocks

Applications shall handle expected deadlock/serialization failures according to safe retry semantics.

---

# 103. Replication Lag

Applications reading from replicas shall account for stale data.

---

# 104. Derived Data

Derived tables/read models should be rebuildable where practical.

---

# 105. Production Access

Direct production database access shall be restricted and auditable.

---

# 106. Emergency Data Correction

Manual data corrections require:

- Authorization
- evidence
- review
- audit
- validation

and should preferably use governed tooling.

---

# 107. No Silent Financial Correction

Financial truth owned by the CBA shall not be "fixed" directly in TOVARYN databases.

---

# 108. Schema Documentation

Each owned schema should document:

- Tables
- key relationships
- ownership
- sensitive fields
- indexes
- retention
- important invariants

---

# 109. Acceptance Criteria

Database implementation is acceptable when:

1. every table has clear ownership.
2. CBA financial authority remains intact.
3. cross-domain writes are prohibited.
4. money and time semantics are exact.
5. tenant boundaries are enforced and tested.
6. migrations are version-controlled and progressively validated.
7. destructive schema changes use safe evolution patterns.
8. critical queries and indexes are bounded and observable.
9. backups are restore-tested.
10. production corrections, audit, retention, and sensitive data are governed.
