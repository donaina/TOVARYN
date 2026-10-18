---
id: BOS-DB-ARCH-001
title: Database Architecture
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Database Architecture

## 1. Purpose

This document defines the database architecture principles for TOVARYN.

It focuses on operational persistence and the relationship between:

- Domain databases
- Shared physical infrastructure
- Core Banking data
- Search
- Cache
- Object storage
- Audit storage
- Analytical storage
- Replication
- Recovery

The objective is to preserve clear ownership while allowing TOVARYN to evolve from an initial practical deployment into larger enterprise-scale deployments.

---

# 2. Core Principle

> Physical database consolidation shall not erase logical domain ownership.

A single relational cluster may host several TOVARYN domains initially, but every table and schema shall still have a defined owner and write boundary.

---

# 3. Database Architecture Goals

The database architecture shall support:

- Correctness
- Transactional integrity
- Domain isolation
- Security
- Multi-tenancy
- Auditability
- Scale
- Migration
- Backup
- Recovery
- Operational observability

---

# 4. Data Store Categories

TOVARYN may use several persistence categories.

```text id="dbarch1"
Transactional Database
Object Storage
Search Index
Cache
Message Persistence
Audit Store
Analytical Store
Archive Store
```

Each category serves a different purpose.

---

# 5. Transactional Database

Transactional databases own operational state requiring strong local consistency.

Examples:

- Workflow instances
- Cases
- Partner configuration
- IAM metadata
- reconciliation state
- configuration versions

---

# 6. Core Banking Database Boundary

TOVARYN shall not treat the Core Banking database as a general application database.

Approved access pattern:

```text id="dbarch2"
TOVARYN Domain
    ↓
Enterprise Integration Hub
    ↓
CBA Adapter
    ↓
Core Banking Application
```

Direct application queries against CBA tables shall not become a standard integration method.

---

# 7. Core Banking Copies

TOVARYN may persist selected copies of CBA data for:

- Workflow context
- Search
- customer overview
- analytics
- reconciliation
- operational resilience

Such copies shall identify:

- Source
- freshness
- synchronization method
- authoritative owner

---

# 8. Domain Persistence Boundary

Every domain shall own its write model.

Conceptually:

```text id="dbarch3"
Workflow Service
→ Workflow Persistence

Case Service
→ Case Persistence

BaaS Service
→ Partner Persistence
```

---

# 9. Database-Per-Domain Principle

The architecture favors logical database-per-domain ownership.

This does not require one physical database server per service.

Possible implementation:

```text id="dbarch4"
Shared Relational Cluster
├── workflow schema
├── case schema
├── baas schema
├── crm schema
└── admin schema
```

---

# 10. Physical Isolation Options

TOVARYN may support:

## Shared Cluster / Shared Database

Lowest operational overhead.

## Shared Cluster / Separate Schemas

Improved logical isolation.

## Separate Databases

Stronger administrative and failure isolation.

## Dedicated Tenant Databases

Used where tenancy/security requirements justify it.

---

# 11. Default Physical Model

The default production physical model shall be defined by ADR.

This document intentionally does not invent the final database vendor or deployment topology.

---

# 12. Service Credentials

Each service/domain shall use a dedicated database identity where practical.

Example:

```text id="dbarch5"
workflow_service
→ workflow schema read/write

reporting_service
→ approved read models
```

---

# 13. Cross-Domain Mutation

Direct cross-domain mutation is prohibited.

Bad:

```text id="dbarch6"
Case Service
UPDATE workflow_instance ...
```

Correct:

```text id="dbarch7"
Case Service
→ Workflow API
→ Workflow Service
→ Workflow DB
```

---

# 14. Cross-Domain Reads

Direct cross-domain reads should also be minimized.

Preferred options:

- API
- event projection
- read model
- Data Platform

---

# 15. Shared Read Models

Some capabilities may require cross-domain views.

Examples:

- Customer 360
- Command Center
- Enterprise Search

These should use controlled read models rather than becoming unrestricted joins across every operational schema.

---

# 16. Local Transactions

A domain may use ACID transactions within its owned database boundary.

Example:

```text id="dbarch8"
Create Case
+
Create Initial Task
+
Write Domain Outbox Event
```

may occur atomically if stored in the same transactional boundary.

---

# 17. Distributed Transactions

TOVARYN shall not require distributed database transactions across:

- Independent TOVARYN domains
- Core Banking
- external providers

Use:

- Saga
- outbox
- idempotency
- compensation
- reconciliation

where appropriate.

---

# 18. Transactional Outbox

Domains publishing business-critical events should consider an outbox table in the same database transaction as the state change.

---

# 19. Inbox / Deduplication

Event consumers may persist processed-event records where duplicate processing could create unsafe effects.

---

# 20. Object Storage

Large binary content shall generally use object storage rather than relational BLOB columns.

Examples:

- Documents
- generated reports
- exports
- evidence files

---

# 21. Object Metadata

Object metadata shall be stored in the owning domain database where queryability and access control are needed.

Example:

```text id="dbarch9"
ECM database
→ document metadata
→ object storage key
```

---

# 22. Search Storage

Search engines are derived stores.

They may contain denormalized views optimized for:

- Full-text search
- faceting
- relevance

Search failure shall not modify authoritative records.

---

# 23. Cache Storage

Caches may contain:

- Sessions
- computed values
- temporary lookup data
- distributed coordination metadata

The architecture shall explicitly classify cache contents as:

- Reconstructable
- semi-durable
- business-critical

---

# 24. Durable Queue State

If Redis or another cache-like system is used to store queued business commands, that usage shall be treated as durable messaging rather than simple cache.

Persistence and recovery shall match the business risk.

---

# 25. Audit Storage

Audit data should use storage with stronger controls than ordinary mutable application tables.

Required characteristics may include:

- Append-oriented behavior
- restricted modification
- integrity verification
- independent retention

Exact technology requires ADR.

---

# 26. Analytical Storage

The Enterprise Data Platform shall maintain analytical copies independently from operational transactional databases.

Analytical queries shall not overload critical operational persistence.

---

# 27. Change Data Capture

CDC may be used for approved:

- Analytics
- read models
- synchronization

CDC shall not bypass domain ownership to create another uncontrolled write path.

---

# 28. Backup Architecture

Every authoritative TOVARYN database shall define:

- Backup frequency
- retention
- encryption
- recovery process
- owner

---

# 29. Replication

Replication may support:

- High availability
- read scaling
- disaster recovery

Replication does not protect against every form of corruption or accidental deletion.

---

# 30. Read Replicas

Read replicas may support:

- Reporting
- read-heavy dashboards

Consumers shall understand replication lag.

---

# 31. Failover

Database failover shall preserve application ability to reconnect safely.

Applications shall not permanently bind to one database instance identity.

---

# 32. Connection Pooling

Application connection pools shall be bounded.

Total possible connections shall consider:

```text id="dbarch10"
instances
×
workers
×
pool size
```

---

# 33. Database Timeouts

Database connections and long-running queries shall have appropriate timeouts.

---

# 34. Schema Ownership

Each schema shall identify:

- Owning domain
- owning team
- migration repository
- service identity

---

# 35. Migrations

Only the owning domain shall execute normal schema migrations for its database objects.

---

# 36. Manual DDL

Untracked manual production DDL shall be exceptional and documented.

---

# 37. Naming

Database naming shall follow the centralized naming convention defined later in this layer.

---

# 38. Primary Keys

Technical keys shall be stable and immutable.

The exact UUID/ULID/sequence strategy will be defined separately.

---

# 39. Foreign Keys

Foreign keys should enforce integrity inside one owned persistence boundary.

Cross-domain references should normally remain logical references.

---

# 40. Data Classification

Sensitive database fields shall be classified.

Possible controls include:

- Encryption
- masking
- tokenization
- restricted access

---

# 41. Tenant Isolation

Shared-tenant database models shall enforce tenant context systematically.

Possible implementation controls:

- Repository-level filtering
- row-level security where supported
- schema isolation
- database isolation

Final approach shall follow the tenancy ADR.

---

# 42. Development Databases

Development and CI environments should use:

- Disposable databases
- repeatable migrations
- synthetic seed data

---

# 43. Production Cloning

Production databases shall not be casually cloned into development environments.

Any approved copy shall use required:

- Masking
- anonymization
- access control

---

# 44. Database Observability

Production database monitoring should cover:

- Availability
- connections
- query latency
- locks
- deadlocks
- replication lag
- storage
- backup age

---

# 45. Capacity Planning

Database capacity planning shall consider:

- Transaction growth
- audit growth
- workflow history
- documents metadata
- partner growth
- multi-tenancy
- retention

---

# 46. Partitioning

Partitioning may be introduced for sufficiently large datasets.

Potential candidates:

- Audit
- transaction copies
- webhook delivery
- event history

Partitioning shall follow measured requirements.

---

# 47. Sharding

Application-level or database sharding shall not be introduced prematurely.

If required, the shard key and rebalancing implications require architecture review and ADR.

---

# 48. Availability

Database availability objectives shall align with the criticality of the owning service.

Not every TOVARYN database requires identical HA topology.

---

# 49. Recovery Priority

Recovery sequence shall consider domain dependencies.

For example:

```text id="dbarch11"
IAM / Configuration
      ↓
Core Operational Databases
      ↓
Integration
      ↓
Channels
```

Exact recovery order belongs to DR runbooks.

---

# 50. Acceptance Criteria

Database Architecture is acceptable when:

1. Every persistent domain has clear ownership.
2. Shared physical databases do not imply shared write access.
3. Direct CBA database access is not normal architecture.
4. Cross-domain writes are prohibited.
5. Transactional, search, cache, audit, and analytical stores are distinguished.
6. Distributed transactions are not assumed.
7. Backup and replication responsibilities are explicit.
8. Tenant isolation can be enforced systematically.
9. Production database access uses least privilege.
10. Physical database technology can be selected through ADR without changing core domain boundaries.
