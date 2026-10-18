---
id: BOS-ARCH-DATA-001
title: Data Architecture
version: 1.0.0
status: Draft
owner: Architecture & Data
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-09-21
---

# TOVARYN Data Architecture

## 1. Purpose

This document defines how TOVARYN manages:

- Data ownership
- Persistence
- Data classification
- Replication
- Analytical data
- Historical data
- Retention
- Consistency
- Lineage
- Backup
- Recovery
- Deletion
- Tenant isolation

The objective is to prevent TOVARYN from developing conflicting sources of truth.

---

# 2. Core Principle

> Every material data domain shall have a clearly identified authoritative owner.

A copy of data does not automatically become authoritative.

---

# 3. Data Ownership Classes

TOVARYN shall distinguish:

## Authoritative Data

The official state for a business concept.

Examples may include:

- CBA account balance
- TOVARYN workflow state
- TOVARYN case status

---

## Operational Copy

A local copy used to improve workflow or performance.

---

## Analytical Copy

Data copied into the Data Platform for reporting or analytics.

---

## Cache

Temporary data used for performance.

---

## Search Index

Derived data used for search.

---

## Audit Evidence

Historical evidence representing actions or state transitions.

---

# 4. Domain Ownership

Illustrative ownership:

| Domain | Primary Owner |
|---|---|
| Core account | CBA |
| Ledger balance | CBA |
| Workflow instance | Workflow |
| Case | Case Management |
| CRM relationship note | CRM |
| Partner | BaaS |
| Document metadata | ECM |
| Reconciliation state | Reconciliation |
| Audit event | Audit Platform |

Deployment-specific ownership shall be documented.

---

# 5. Data Persistence Principle

A domain service should write only to persistence it owns.

Cross-domain data shall be accessed through:

- API
- Event
- Read model
- Governed data pipeline

---

# 6. Database Strategy

TOVARYN architecture may support:

- Relational databases
- Document stores
- Search stores
- Object storage
- Analytical warehouses
- Cache stores

Storage technology shall follow workload characteristics rather than fashion.

---

# 7. Relational Data

Relational databases are appropriate for domains requiring:

- Strong local transactional consistency
- Structured relationships
- Reliable constraints
- Queryable operational state

---

# 8. Object Storage

Object storage is appropriate for:

- Documents
- Reports
- Exports
- Large immutable artifacts
- Backups

Document metadata should remain separately queryable.

---

# 9. Search Storage

Search indexes are derived data.

If a search index disagrees with an authoritative source, the authoritative source wins.

---

# 10. Cache Architecture

## DATA-CACHE-001

Caches shall have defined TTL or invalidation behavior.

## DATA-CACHE-002

Cache loss shall not cause permanent loss of authoritative business state.

## DATA-CACHE-003

Critical write operations shall not rely solely on ephemeral cache persistence.

---

# 11. Redis / Ephemeral Infrastructure

Where Redis or similar stores are used for:

- Caching
- Distributed locking
- Queue metadata
- Sessions

the architecture shall explicitly define whether the data is:

- Rebuildable
- Durable
- Financially significant

If queued financial work is stored there, persistence and recovery requirements must match the business risk.

---

# 12. Data Classification

Data shall be classified according to institutional policy.

Example conceptual classes:

- Public
- Internal
- Confidential
- Restricted

Exact labels are configurable.

---

# 13. Sensitive Data

Potential sensitive categories include:

- Customer identity
- Account information
- Cardholder data
- Credentials
- Authentication data
- Risk investigation data
- Security information

Sensitive-data handling shall be defined by Security Architecture.

---

# 14. Data Minimization

Services shall store only data required for their purpose.

External payloads shall not be retained indefinitely merely because they were received.

---

# 15. Data Duplication

Duplication is allowed where justified by:

- Performance
- Availability
- Search
- Analytics
- Workflow
- Evidence

Every duplicated copy shall define:

- Source
- Freshness
- Synchronization
- Retention

---

# 16. Read Models

TOVARYN may maintain domain-specific read models for:

- Customer 360
- Command Center
- Reporting
- Search
- Operations dashboard

A read model shall not become an uncontrolled write surface.

---

# 17. Data Consistency

Within a single domain, strong consistency may be used.

Across independent services, TOVARYN should expect eventual consistency where appropriate.

---

# 18. Distributed Transaction Rule

TOVARYN shall not depend on distributed database transactions spanning independent systems.

Patterns may include:

- Saga
- Outbox
- Inbox
- Idempotency
- Compensation
- Reconciliation

---

# 19. Transactional Outbox

Where reliable event publication is required after a database change, services should consider transactional-outbox patterns.

Concept:

```text id="omovw5"
Local Database Transaction
├── Domain State Change
└── Outbox Event

Commit
  ↓
Publisher
  ↓
Event Bus
```

---

# 20. Inbox / Deduplication

Consumers may maintain processed-message identifiers where duplicate delivery could create unsafe repeated side effects.

---

# 21. Data Lineage

Material derived data shall preserve lineage from:

- Source
- Transformation
- Timestamp
- Destination

This applies especially to:

- Reporting
- AI
- Analytics
- Reconciliation

---

# 22. Data Freshness

Derived data shall define expected freshness.

Examples:

- Real-time
- Near-real-time
- Hourly
- Daily

The interface shall not imply fresher data than actually exists.

---

# 23. Time

All persistent event timestamps should use a consistent machine representation, preferably an unambiguous UTC-based instant.

User interfaces may display local time zones.

Banking business dates shall remain separate from wall-clock timestamps.

---

# 24. Business Date

Financial institutions may operate with a business date different from calendar time.

TOVARYN shall distinguish:

- Event timestamp
- Processing date
- Value date
- Business date

where applicable.

---

# 25. Monetary Data

## DATA-MONEY-001

Monetary amounts shall never rely on binary floating-point representation where exact decimal behavior is required.

---

## DATA-MONEY-002

A monetary amount shall be associated with an explicit currency.

---

## DATA-MONEY-003

Rounding policy shall be explicit where calculations occur.

---

# 26. Identifiers

TOVARYN shall prefer stable technical identifiers that:

- Do not depend on display name
- Are globally or contextually unique as required
- Remain immutable

External references shall be stored separately.

---

# 27. Data Versioning

Versioning may apply to:

- Configuration
- Product definitions
- Documents
- Workflow definitions
- Rules
- Templates
- Schemas

Historical versions shall remain interpretable.

---

# 28. Schema Evolution

Database and event schema changes shall support controlled migration and backward compatibility where required.

---

# 29. Retention

Retention shall be explicitly defined by data class and business purpose.

No single retention duration should be assumed for every TOVARYN data type.

---

# 30. Deletion

Deletion behavior may include:

- Hard delete
- Soft delete
- Anonymization
- Archival
- Legal hold

The method shall be chosen based on data ownership and policy.

---

# 31. Referential Integrity Across Services

Cross-service identifiers may be stored, but independent domains should not rely on hard foreign-key constraints across service databases.

---

# 32. Backup

Stateful production stores shall have defined backup strategy.

Backup policy shall identify:

- Scope
- Frequency
- Retention
- Encryption
- Ownership

---

# 33. Restore

Backups shall be periodically restore-tested.

A successful backup job does not prove recoverability.

---

# 34. Recovery Objectives

Data stores shall have RPO/RTO aligned with service criticality.

Not every data store requires identical objectives.

---

# 35. Encryption

Sensitive data shall use encryption at rest and in transit where required.

Detailed cryptographic standards belong to Security Architecture.

---

# 36. Data Access

Services shall use dedicated managed credentials and least privilege.

Human production database access shall be restricted and auditable.

---

# 37. Analytical Data Platform

The Enterprise Data Platform shall ingest data through governed interfaces.

Direct uncontrolled extraction from operational databases shall be avoided.

---

# 38. Search Indexes

Search indexes shall:

- Preserve access boundaries
- Avoid unnecessary sensitive fields
- Support removal when source records become inaccessible
- Expose freshness

---

# 39. AI Data

AI features shall consume approved data sources.

Sensitive source data shall not be copied into AI infrastructure without explicit design.

---

# 40. Multi-Tenant Data

Tenant-aware data shall include an explicit tenant context where the selected tenancy model requires it.

Detailed isolation strategy belongs to Multi-Tenancy Architecture.

---

# 41. Data Observability

Critical data pipelines should expose:

- Freshness
- Volume
- Quality
- Failure
- Schema change
- Processing delay

---

# 42. Data Acceptance Criteria

Data Architecture is acceptable when:

1. Every critical domain has an authoritative owner.
2. Copies identify their source.
3. Search/cache/analytics stores are not confused with systems of record.
4. Cross-domain database mutation is avoided.
5. Business dates are distinct from timestamps.
6. Monetary data uses appropriate exact representation.
7. Backup and restore strategy exists.
8. Retention and deletion are governed.
9. Sensitive-data access is controlled.
10. Data lineage is available for material derived data.
