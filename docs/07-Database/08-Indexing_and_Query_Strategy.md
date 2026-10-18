---
id: BOS-DB-QUERY-001
title: Indexing and Query Strategy
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Indexing and Query Strategy

## 1. Purpose

This document defines how TOVARYN designs database queries and indexes for predictable operational performance.

The objective is to prevent:

- Unbounded scans
- inefficient tenant queries
- N+1 behavior
- unnecessary indexes
- overloaded operational databases
- query patterns that degrade unpredictably as data grows

---

# 2. Core Principles

## DB-QUERY-PRN-001 — Index for Real Access Patterns

Indexes shall support observed or explicitly designed queries.

## DB-QUERY-PRN-002 — Every Index Has Cost

Indexes consume:

- Storage
- write throughput
- maintenance
- migration time

## DB-QUERY-PRN-003 — Operational Queries Are Bounded

Interactive APIs shall not rely on unrestricted full-table scans.

## DB-QUERY-PRN-004 — Query Performance Must Scale With Data Growth

A query that works on 1,000 rows may fail operationally at 100 million rows.

---

# 3. Query Ownership

Each service/domain is responsible for the performance of its own persistence queries.

---

# 4. Query Review

High-impact queries shall be reviewed for:

- Filter selectivity
- expected row count
- index support
- sort behavior
- pagination
- locking
- tenant filtering

---

# 5. Query Plans

Database execution plans should be inspected for material queries before production or when performance degrades.

---

# 6. Full Table Scans

Full scans may be valid for:

- Small lookup tables
- maintenance
- controlled batch jobs

They are usually inappropriate for latency-sensitive high-volume endpoints.

---

# 7. Tenant-Aware Indexes

Shared tenant tables commonly require tenant-aware indexes.

Example query:

```text id="dbqry1"
WHERE tenant_id = ?
  AND status = ?
ORDER BY created_at DESC
```

Possible index:

```text id="dbqry2"
(tenant_id, status, created_at DESC)
```

Actual index order shall follow query behavior and database planner evidence.

---

# 8. Equality Before Range

Composite-index design should generally consider equality predicates before range/sort fields.

This is a guideline, not a substitute for database-specific query-plan testing.

---

# 9. Primary Key Index

Every primary key shall have efficient lookup support.

---

# 10. Unique Constraints

Business uniqueness shall normally be enforced through unique indexes/constraints.

Examples:

```text id="dbqry3"
(tenant_id, partner_reference)
(application_id, credential_name)
```

where those rules are valid for the domain.

---

# 11. Foreign-Key Indexes

Foreign-key columns used frequently for lookup/join should usually be indexed.

The database engine's automatic behavior shall be understood rather than assumed.

---

# 12. Status Indexes

A low-cardinality `status` field alone may not be a useful index.

It may become useful when combined with:

- Tenant
- assignee
- timestamp
- queue state

---

# 13. Queue Queries

Operational queue query:

```text id="dbqry4"
tenant_id
+
status
+
priority
+
created_at
```

may require an index supporting the exact retrieval pattern.

---

# 14. Workflow Task Queries

Typical dimensions may include:

- Tenant
- Assignee
- Status
- Due date

---

# 15. Case Queries

Typical dimensions may include:

- Tenant
- Status
- Priority
- Owner
- Customer
- Created date

Not every possible filter combination requires its own index.

---

# 16. Reconciliation Queries

Potential indexing dimensions:

- Tenant
- Run
- exception status
- source reference
- business date

---

# 17. Webhook Queries

Potential indexes:

```text id="dbqry5"
(endpoint_id, status, next_attempt_at)
(event_id)
```

depending on dispatch/replay patterns.

---

# 18. Idempotency Queries

Idempotency lookup must be highly efficient.

Typical unique key:

```text id="dbqry6"
(scope, operation, idempotency_key)
```

---

# 19. Event Outbox Queries

Publisher workers commonly query:

```text id="dbqry7"
published_at IS NULL
ORDER BY created_at
```

A suitable partial/filtered index may be useful if supported by the selected database.

---

# 20. Partial / Filtered Indexes

Partial indexes may be appropriate for active subsets such as:

```text id="dbqry8"
status = 'PENDING'
```

where supported and where query patterns justify them.

---

# 21. Covering Indexes

Covering/include indexes may reduce table reads for high-volume queries.

They shall be added only after measuring benefit.

---

# 22. Over-Indexing

Avoid adding indexes for every column.

Symptoms of over-indexing include:

- Slow inserts
- excessive storage
- long migrations
- redundant indexes

---

# 23. Duplicate Indexes

Schema review shall detect indexes that duplicate an existing index prefix or equivalent uniqueness constraint.

---

# 24. Sorting

Queries using `ORDER BY` should align with an appropriate index where latency matters.

---

# 25. Stable Pagination

Cursor pagination requires deterministic ordering.

Example:

```text id="dbqry9"
ORDER BY created_at DESC, id DESC
```

---

# 26. Keyset Pagination

For large changing datasets, keyset pagination is preferred over deep offsets.

Conceptually:

```text id="dbqry10"
WHERE (created_at, id) < (?, ?)
ORDER BY created_at DESC, id DESC
LIMIT ?
```

Exact syntax depends on database technology.

---

# 27. Offset Pagination

Offset may be acceptable for:

- Small admin tables
- bounded datasets
- low-depth navigation

Deep offset pagination should not power large transaction histories.

---

# 28. Search Queries

Full-text search shall use an appropriate search capability when relational `LIKE '%term%'` queries become operationally unsafe.

---

# 29. Prefix Search

Prefix search may be indexed differently from arbitrary substring search.

API capabilities shall align with safe query implementation.

---

# 30. Identifier Search

Exact search by:

- Customer ID
- account reference
- transaction reference

should use indexed fields.

---

# 31. Case-Insensitive Search

Case-insensitive lookup shall use a predictable normalization/index strategy.

Avoid applying functions to every row in ways that prevent index use when better structures are available.

---

# 32. Normalized Search Fields

For selected fields, maintain normalized values such as:

```text id="dbqry11"
email_normalized
phone_normalized
```

when required for consistent exact matching.

Sensitive-data implications shall be reviewed.

---

# 33. Join Strategy

Joins are appropriate inside one owned relational domain.

Large cross-domain joins should instead use:

- read models
- reporting stores
- APIs

---

# 34. N+1 Queries

Application code shall avoid patterns where one list query triggers one additional query per result.

---

# 35. Batch Fetch

Use bounded batch queries or joins where appropriate.

---

# 36. Projection

Queries should retrieve only required columns for high-volume paths rather than always loading full entities.

---

# 37. `SELECT *`

`SELECT *` should be avoided in stable production queries when:

- schema growth could increase payload
- sensitive columns may appear
- exact projection matters

---

# 38. Query Limits

Interactive queries shall have bounded result limits.

---

# 39. Date Ranges

Large date-range queries should require:

- Pagination
- maximum ranges
- reporting/export path

where necessary.

---

# 40. Analytical Queries

Heavy aggregation should move to:

- read replicas
- Data Platform
- reporting stores

rather than competing with critical write workloads.

---

# 41. Read Replicas

Queries using replicas shall understand:

```text id="dbqry12"
Replica Read
≠
Guaranteed Immediately Current Read
```

---

# 42. Consistency Requirement

Endpoints requiring read-after-write consistency should query an appropriate source rather than a lagging replica.

---

# 43. Query Timeout

Production queries shall have finite timeout policies.

A slow query shall not consume a connection indefinitely.

---

# 44. Slow Query Threshold

The observability platform should define slow-query detection relative to service SLOs and database baseline.

No universal threshold is imposed here.

---

# 45. Connection Pool

Query design shall consider limited connection-pool capacity.

Long-running queries can exhaust connections even at moderate request volume.

---

# 46. Locking Queries

`FOR UPDATE` or equivalent locking reads shall be:

- Intentional
- minimal
- short-lived
- consistently ordered

---

# 47. Batch Jobs

Batch queries shall process manageable chunks.

Example:

```text id="dbqry13"
1,000 rows
→ commit/checkpoint
→ next batch
```

The actual batch size shall be measured and configured.

---

# 48. Index Maintenance

Operational procedures shall monitor:

- Index growth
- fragmentation/bloat where relevant
- unused indexes
- rebuild/reindex requirements

Database-specific maintenance belongs in operational runbooks.

---

# 49. Query Telemetry

Database observability should include:

- Query latency
- top expensive queries
- lock waits
- scanned/returned row ratio where available

---

# 50. Query Fingerprints

Monitoring should aggregate query patterns without exposing sensitive literal values.

---

# 51. Explain Plans in Review

High-risk query PRs may include sanitized `EXPLAIN`/query-plan evidence.

---

# 52. Index Naming

Indexes shall follow TOVARYN database naming conventions.

---

# 53. Schema Migration Impact

Adding an index is a schema migration and shall follow migration standards.

---

# 54. Index Removal Evidence

Before removing a material index, collect sufficient evidence that it is unnecessary.

---

# 55. Tenant Skew

A shared multi-tenant table may have highly uneven tenant sizes.

Indexes and query plans shall be evaluated against large tenants, not just average datasets.

---

# 56. Data Distribution

Query performance testing should use realistic distributions:

- Common status values
- large tenants
- older historical data
- skewed queues

---

# 57. Query Security

Dynamic filter/sort input shall use allowlists and parameterized queries.

Raw user-controlled SQL fragments are prohibited.

---

# 58. Query Testing

Critical persistence tests should verify:

- Correct filtering
- tenant isolation
- pagination
- deterministic sorting
- concurrency where relevant

---

# 59. Performance Testing

Selected high-value queries shall be tested with realistic data volume before production readiness.

---

# 60. Acceptance Criteria

The Indexing and Query Strategy is acceptable when:

1. High-volume queries have intentional index support.
2. Tenant-aware access patterns are indexed appropriately.
3. Interactive result sets are bounded.
4. Deep offset pagination is avoided on large datasets.
5. N+1 behavior is prevented.
6. Heavy analytics are separated from critical operational workloads.
7. Slow queries are observable.
8. Index additions and removals follow migration governance.
9. Query testing uses realistic data volume and skew.
10. Dynamic query input cannot become raw database expressions.
