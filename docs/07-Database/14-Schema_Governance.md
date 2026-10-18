---
id: BOS-DB-GOV-001
title: Schema Governance
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Schema Governance

## 1. Purpose

This document defines how TOVARYN database schemas are designed, reviewed, changed, documented, and retired.

Schema governance ensures that database structure remains aligned with:

- Domain ownership
- APIs
- events
- security
- data classification
- multi-tenancy
- retention
- analytics
- operational requirements

---

# 2. Core Principle

> A production schema is an engineering contract and shall evolve through controlled, traceable change.

---

# 3. Governance Scope

This policy applies to:

- Tables
- columns
- views
- indexes
- constraints
- sequences
- database functions
- partitions
- materialized views
- schema permissions
- migration artifacts

---

# 4. Schema Ownership

Every database object shall have an owning domain.

Example:

```text
workflow.workflow_instance
→ Workflow Domain

baas.partner_application
→ BaaS Domain
```

---

# 5. Technical Owner

Each production schema shall have an identifiable technical owner/team responsible for:

- Migrations
- performance
- backup requirements
- access
- documentation

---

# 6. Business Owner

Critical data domains should also identify the business/data owner where applicable.

---

# 7. Schema Registry

TOVARYN should maintain a discoverable schema inventory.

Conceptual metadata:

```text
Schema
Domain
Owner
Database
Classification
Tenancy Model
Migration Repository
Lifecycle
```

---

# 8. Lifecycle

Schema objects may have lifecycle:

```text
PLANNED
ACTIVE
DEPRECATED
RETIRED
```

---

# 9. New Table Review

A new production table shall define:

- Purpose
- owner
- authoritative/derived classification
- tenant scope
- primary key
- important constraints
- sensitive fields
- retention
- expected query patterns

---

# 10. New Column Review

A new column shall have:

- Meaning
- type
- nullability
- default semantics
- classification
- migration behavior

where applicable.

---

# 11. Data Type Selection

Types shall represent the domain accurately.

Examples:

- Exact decimal for monetary amounts
- timestamp for event time
- date for business date
- boolean for binary state

Avoid storing everything as text.

---

# 12. Money

Money shall use exact numeric representation.

Floating-point storage is inappropriate for authoritative monetary amounts.

---

# 13. Currency

Currency shall be explicit whenever an amount cannot safely inherit a fixed known currency from its owning object.

---

# 14. Time

Schema design shall distinguish:

```text
timestamp
date
business_date
value_date
effective_from
effective_to
```

where semantics differ.

---

# 15. Time Zone

Stored timestamps should represent an unambiguous instant.

Local presentation belongs at the application boundary.

---

# 16. Nullability

`NULL` shall have defined meaning.

A column shall not be nullable merely to simplify migration if domain semantics require a value permanently.

Migration may temporarily introduce nullability as part of expand-and-contract.

---

# 17. Defaults

Database defaults shall be safe and intentional.

Avoid defaults that hide missing business input.

---

# 18. Status Values

Lifecycle state shall use:

- Constrained string
- lookup
- database enum

according to expected change frequency and selected technology.

---

# 19. State Machine Integrity

Where possible, database constraints should prevent structurally invalid states.

Complex transition rules remain application/domain responsibilities.

---

# 20. Constraints

Use database constraints for durable structural invariants such as:

- NOT NULL
- UNIQUE
- CHECK
- valid foreign key

where they fit domain ownership.

---

# 21. Application Validation

Database constraints complement application validation.

They do not replace user-friendly application error handling.

---

# 22. Foreign Keys

Foreign keys should normally be used inside one domain-owned relational boundary when they protect meaningful integrity.

---

# 23. Cross-Domain Foreign Keys

Avoid physical foreign keys crossing independently deployable domain ownership boundaries.

Use stable logical IDs.

---

# 24. Cascade Delete

`ON DELETE CASCADE` or equivalent shall be used cautiously.

Cascade behavior shall not erase records required for:

- Audit
- retention
- investigation
- historical interpretation

---

# 25. Unique Constraints

Business uniqueness shall be represented in the database where feasible.

Application-only uniqueness checks are susceptible to race conditions.

---

# 26. Tenant Scope

Shared tenant-owned tables shall explicitly implement tenancy requirements.

Schema review shall verify:

- `tenant_id`
- uniqueness scope
- indexes
- cross-tenant relationship prevention

as applicable.

---

# 27. Identifier Strategy

Schema identifiers shall comply with the Primary Key and Identifier Strategy.

---

# 28. Naming

All database objects shall follow TOVARYN Database Naming Conventions.

---

# 29. Index Governance

Every non-trivial index should correspond to:

- Constraint
- known query pattern
- documented performance requirement

---

# 30. Index Review

Schema review shall consider:

- Write amplification
- storage
- redundancy
- tenant query patterns
- sort requirements

---

# 31. Derived Columns

Generated/derived database columns may be used when:

- Semantics are deterministic
- behavior is documented
- portability impact is understood

---

# 32. JSON Fields

JSON storage is appropriate for flexible metadata, not as a substitute for designing known queryable core fields.

---

# 33. JSON Schema

Business-critical JSON content should have:

- Versioning
- validation
- bounded size

where practical.

---

# 34. Large Objects

Large files and binary documents should normally reside in object storage.

The relational schema should retain metadata/reference.

---

# 35. Sensitive Columns

Schema documentation shall identify sensitive fields.

These may require:

- Masking
- encryption
- restricted access
- audit

---

# 36. Secret Columns

Plaintext application secrets shall not be introduced into normal business schemas.

Use secret references.

---

# 37. Audit Fields

Operational tables may include applicable:

```text
created_at
created_by
updated_at
updated_by
version
```

according to domain requirements.

---

# 38. Audit Evidence

Ordinary audit columns do not replace the Audit Platform for material actions.

---

# 39. Soft Delete

Soft delete shall be a domain decision.

Schema review shall ask:

```text
Why can this record not be physically deleted?

How will uniqueness behave after deletion?

How will queries exclude deleted rows?
```

---

# 40. Historical Tables

If business history is required, an explicit history/event model may be clearer than relying on soft deletion.

---

# 41. Schema Versioning

Schema version changes occur only through governed migrations.

---

# 42. Migration Review

Schema changes shall comply with Database Migration Strategy.

---

# 43. Breaking Schema Change

A schema change is potentially breaking when it:

- Removes field
- changes type
- introduces incompatible constraint
- changes nullability
- changes semantics
- alters ownership

---

# 44. Consumer Impact

Before major schema change, review impact on:

- Application
- API
- events
- reporting
- analytics
- search
- data exports
- operational scripts

---

# 45. Analytics Consumers

Operational schema shall not be considered a permanent public analytical contract.

Analytics should consume governed pipelines/read models where possible.

---

# 46. CDC Impact

Schema changes affecting change-data-capture consumers require compatibility review.

---

# 47. ORM Governance

ORM models shall not become the only undocumented schema definition.

Production schema remains governed independently of framework convenience.

---

# 48. Automatic ORM Migration

Unreviewed automatic schema synchronization shall not modify production databases.

Production changes require migration artifacts.

---

# 49. Schema Diff

CI may generate schema diffs to identify unexpected database changes.

---

# 50. Documentation

A production schema shall have documentation sufficient to identify:

- Entity purpose
- owner
- key relationships
- sensitive fields
- major indexes
- retention

---

# 51. Entity Relationship Diagrams

ERDs may be generated for:

- Individual domain schemas
- selected cross-domain logical relationships

Avoid one unreadable enterprise ERD containing every table if domain-specific diagrams communicate better.

---

# 52. Schema Review Process

Material schema change should follow:

```text
Design
  ↓
Domain Review
  ↓
Data / Database Review
  ↓
Security Review if sensitive
  ↓
Migration Review
  ↓
Implementation
  ↓
CI Validation
  ↓
Deployment
```

---

# 53. Specialist Review

Additional review may be required for:

- Multi-tenancy
- encryption
- financial records
- audit data
- high-volume tables
- partitions
- destructive changes

---

# 54. Schema ADR

An ADR shall be used where a decision creates significant long-term architecture impact.

Examples:

- Database-per-service policy
- multi-tenant isolation
- audit storage
- identifier format
- partitioning architecture

---

# 55. Temporary Tables and Columns

Temporary migration structures shall have:

- Owner
- purpose
- planned removal

Temporary production schema shall not become permanent by accident.

---

# 56. Deprecated Columns

A deprecated column should:

1. Stop receiving new consumer dependencies.
2. stop being written where appropriate.
3. be monitored for remaining usage.
4. be removed through later migration.

---

# 57. Deprecated Tables

A table shall not be dropped until known dependencies are removed.

---

# 58. Data Ownership Change

Moving data ownership between domains requires more than renaming a schema.

It requires:

- Architecture decision
- API/event ownership change
- migration
- cutover
- reconciliation

---

# 59. Schema Access Permissions

Database permissions shall align with ownership.

Example:

```text
Case Service
→ write case schema

Reporting Service
→ approved read models
```

---

# 60. Read-Only Access

Read-only accounts shall not be granted write privileges "just in case."

---

# 61. Human Access

Direct human access shall be:

- Limited
- attributable
- preferably read-only by default

---

# 62. Production Data Fix

A data fix shall not silently redefine schema semantics.

If the fix reveals a missing constraint or business rule, the structural issue shall be corrected through proper schema/application changes.

---

# 63. Schema Quality Checks

Automated schema checks may validate:

- Naming
- missing primary keys
- missing tenant columns
- dangerous data types
- unexpected nullable fields
- missing migration

---

# 64. Security Checks

Schema review should detect:

- plaintext secret fields
- unclassified sensitive data
- unsafe grants
- missing tenant controls

---

# 65. Data Classification Integration

Schema metadata shall reference the Data Classification framework.

---

# 66. Retention Integration

High-volume and sensitive tables shall identify applicable retention policies.

---

# 67. Backup Integration

Authoritative schema owners shall ensure backup/recovery requirements are documented.

---

# 68. Performance Integration

Schema design shall consider expected scale before production.

High-volume tables require estimated:

- Write rate
- read patterns
- data growth
- retention

---

# 69. Capacity Review

Growth estimates shall be revisited as production usage becomes measurable.

---

# 70. No Premature Complexity

Do not introduce:

- Sharding
- excessive partitioning
- complex cross-database topology

without measurable need.

---

# 71. Schema Changelog

Material schema decisions should be reflected in:

- Migration history
- release notes
- relevant database documentation

---

# 72. Acceptance Criteria

Schema Governance is acceptable when:

1. Every database object has ownership.
2. New tables define tenancy, classification, retention, and query expectations.
3. Schema changes use versioned migrations.
4. Naming and identifier strategies are followed.
5. Sensitive fields are documented.
6. Cross-domain write ownership remains protected.
7. Automatic production schema synchronization is prohibited.
8. Consumer impact is reviewed for breaking changes.
9. Deprecated schema elements follow controlled retirement.
10. Significant structural decisions are traceable through ADRs and documentation.
