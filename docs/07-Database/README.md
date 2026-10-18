---
id: BOS-DB-README-001
title: TOVARYN Database Documentation
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Data Architecture
last_updated: 2026-09-25
---

# TOVARYN Database Documentation

## 1. Purpose

This directory defines the logical and operational database model for TOVARYN.

It translates the Data Architecture and Database Engineering Standards into detailed guidance for:

- Domain ownership
- schemas
- identifiers
- tenancy
- migrations
- indexing
- retention
- backup
- audit data
- reference data
- classification
- schema governance

The database layer does not redefine Core Banking financial ownership.

Where the CBA is authoritative, TOVARYN persistence shall remain a controlled operational or derived representation unless explicitly defined otherwise.

---

# 2. Directory Structure

```text id="dbreadme1"
docs/
└── 07-Database/
    ├── README.md
    ├── 01-Database_Architecture.md
    ├── 02-Data_Ownership_Model.md
    ├── 03-Logical_Data_Model.md
    ├── 04-Naming_Conventions.md
    ├── 05-Primary_Key_and_Identifier_Strategy.md
    ├── 06-Multi_Tenant_Data_Model.md
    ├── 07-Migration_Strategy.md
    ├── 08-Indexing_and_Query_Strategy.md
    ├── 09-Data_Retention_and_Archival.md
    ├── 10-Backup_and_Recovery.md
    ├── 11-Audit_Data_Model.md
    ├── 12-Reference_Data_Model.md
    ├── 13-Data_Classification.md
    ├── 14-Schema_Governance.md
    └── CHANGELOG.md
```

Supporting machine-readable assets may live under:

```text id="dbreadme2"
schemas/
├── database/
├── events/
└── openapi/
```

---

# 3. Database Principles

## DB-PRN-001 — Explicit Ownership

Every persistent object shall have an identifiable owner.

---

## DB-PRN-002 — No Shared Mutable Free-for-All

Shared physical infrastructure shall not mean every service may write every table.

---

## DB-PRN-003 — Authoritative Source Is Explicit

Every important data element shall identify whether it is:

- Authoritative
- operational copy
- cached
- derived
- analytical
- audit evidence

---

## DB-PRN-004 — Financial Truth Remains with the Appropriate System of Record

Where the Core Banking Application owns:

- Ledger
- account balance
- interest
- financial posting

TOVARYN shall not create a competing uncontrolled source of truth.

---

## DB-PRN-005 — Integrity Is Enforced at Multiple Layers

Database constraints and application domain rules shall work together.

---

## DB-PRN-006 — Historical Meaning Matters

Schema and data evolution shall preserve the ability to interpret important historical records.

---

# 4. Logical Ownership

TOVARYN should conceptually maintain domain-owned data boundaries.

Example:

```text id="dbreadme3"
IAM
→ identities, roles, assignments

CRM
→ relationship data, notes, opportunities

Case
→ cases, tasks, comments

Workflow
→ definitions, instances, approvals

BaaS
→ partners, applications, entitlements

ECM
→ document metadata

Reconciliation
→ runs, matches, exceptions
```

Exact physical deployment may combine databases initially.

Logical ownership shall remain intact.

---

# 5. Physical Deployment

TOVARYN may use:

- Shared relational cluster
- separate logical databases
- separate schemas
- dedicated databases per domain
- dedicated tenant databases

depending on architecture decisions.

Physical consolidation shall not weaken access boundaries.

---

# 6. Database Technology

The product documentation does not mandate one relational database technology.

The selected default transactional database shall be formalized through an ADR.

---

# 7. Storage Categories

TOVARYN persistence may include:

## Transactional Database

For structured operational state.

## Object Storage

For files and large binary artifacts.

## Search Index

For derived search capability.

## Cache

For temporary performance state.

## Analytical Store

For historical analytics.

## Audit Store

For durable evidence.

---

# 8. Domain Tables

A domain table shall normally only be mutated through the owning service.

---

# 9. Cross-Domain References

Cross-domain relationships should store stable IDs without requiring physical foreign keys across independently owned database boundaries.

Example:

```text id="dbreadme4"
case.customer_id
```

may reference the Customer domain logically without Case owning the customer record.

---

# 10. Direct Cross-Domain Reads

Direct table reads across domain ownership shall be exceptional.

Preferred mechanisms:

- API
- event/read model
- analytical pipeline

---

# 11. Read Models

TOVARYN may create derived read models for:

- Customer 360
- Command Center
- Search
- dashboards

Read models remain derived data.

---

# 12. Database Isolation

Production database access shall follow:

- Least privilege
- service-specific credentials
- network controls
- audit for privileged human access

---

# 13. Schema Versioning

All production schema changes shall use version-controlled migration artifacts.

---

# 14. Migration Ownership

The owning domain/service owns its schema migration lifecycle.

---

# 15. Identifiers

Database design shall clearly distinguish:

```text id="dbreadme5"
TOVARYN internal ID
external system ID
partner reference
business reference
correlation ID
```

These identifiers shall not be overloaded into one field.

---

# 16. Monetary Data

Money shall use exact storage representation.

Currency shall be explicit where required.

---

# 17. Time

The database model shall distinguish:

- Event timestamp
- created timestamp
- business date
- value date
- settlement date

where applicable.

---

# 18. Multi-Tenancy

Tenant-aware records shall preserve tenant scope according to the chosen tenancy ADR.

The database layer shall support:

- Shared database isolation
- separate schema/database isolation
- dedicated deployments

where required.

---

# 19. Tenant Query Safety

Shared-data models shall provide systematic tenant filtering.

Manual developer memory is not considered a sufficient control.

---

# 20. Sensitive Data

Sensitive fields shall be classified and handled according to:

- Security Architecture
- Data Classification
- applicable institutional policy

---

# 21. Audit Data

Audit evidence shall be designed separately from ordinary application logs.

Audit data should preserve:

- Actor
- action
- resource
- before/after context where allowed
- timestamp
- correlation
- tenant

---

# 22. Reference Data

Reference data shall be governed.

Examples:

- Reason codes
- case types
- business calendars
- transaction categories

Reference data that drives business behavior shall be versioned where necessary.

---

# 23. Soft Delete

Soft deletion shall only be used where domain history requires it.

It shall not become an automatic default for every table.

---

# 24. Retention

Every material data category shall have an explicit retention policy.

A single global retention duration is not appropriate for all TOVARYN data.

---

# 25. Archival

Historical operational data may move to archive storage if:

- Retrieval requirements are preserved
- audit requirements are preserved
- source ownership remains clear

---

# 26. Backup

Stateful production databases shall have:

- Automated backup
- monitored backup age
- defined retention
- tested restore procedures

---

# 27. Recovery

Database recovery shall align with approved:

- RPO
- RTO

for the owning service.

---

# 28. Replication

Replication may improve availability.

Replication shall not be treated as backup.

---

# 29. Indexing

Indexes shall be designed from real query patterns.

Indexing strategy shall consider:

- Tenant
- status
- timestamps
- identifiers
- queue/work state
- search-like access

---

# 30. Query Limits

Operational data APIs shall not expose arbitrary unbounded database queries.

---

# 31. Schema Governance

Material changes shall consider:

- Domain ownership
- compatibility
- migration
- API/event impact
- analytics impact
- retention
- data classification

---

# 32. Database Documentation

Every production domain database should eventually document:

```text id="dbreadme6"
Tables
Relationships
Ownership
Key indexes
Sensitive fields
Retention
Authoritative/derived classification
```

---

# 33. Machine-Readable Schema

Where practical, database schemas should have versioned machine-readable definitions generated from:

- Migrations
- ORM schema
- database introspection

The chosen workflow shall be defined per implementation stack.

---

# 34. Database vs API Model

Database schemas shall not automatically define public API contracts.

Example:

```text id="dbreadme7"
Internal database column
≠
Automatically public JSON field
```

---

# 35. Database vs Event Model

Similarly, event payloads shall not simply serialize full database rows.

---

# 36. Production Access

Normal application operation shall use dedicated service identities.

Human database administrator access shall be:

- Restricted
- attributable
- auditable

---

# 37. Operational Data Fixes

Production data corrections shall use controlled:

- Scripts
- migration jobs
- operational procedures

rather than untracked manual SQL where possible.

---

# 38. Data Fix Evidence

A material production data correction should record:

- Why
- who
- affected records
- before/after validation
- change reference

---

# 39. Database Observability

Critical data stores shall expose applicable:

- Connection health
- latency
- slow queries
- deadlocks
- replication lag
- storage
- backup health

---

# 40. Development Data

Development and testing should use:

- Synthetic
- generated
- approved masked data

rather than uncontrolled copies of production customer information.

---

# 41. Database ADRs

Important decisions requiring ADRs may include:

- Primary relational database
- tenancy isolation
- database-per-service policy
- audit storage technology
- archival technology
- CDC strategy

---

# 42. Database Documentation Sequence

The remaining documents in this layer will define:

1. Database Architecture
2. Data Ownership Model
3. Logical Data Model
4. Naming Conventions
5. Identifier Strategy
6. Multi-Tenant Data Model
7. Migration Strategy
8. Indexing and Query Strategy
9. Retention and Archival
10. Backup and Recovery
11. Audit Data Model
12. Reference Data Model
13. Data Classification
14. Schema Governance

---

# 43. Database Layer Acceptance Criteria

The database documentation layer will be considered complete when:

1. Domain data ownership is explicit.
2. Logical data models are documented.
3. Naming standards exist.
4. Identifier strategy is consistent.
5. Multi-tenant data isolation is defined.
6. Migration behavior is governed.
7. Index/query strategy is defined.
8. Retention and archival are documented.
9. Backup and recovery are documented.
10. Audit and reference-data models are defined.
11. Sensitive data is classified.
12. Schema changes have governance.
