---
id: BOS-DB-TENANT-001
title: Multi-Tenant Data Model
version: 1.0.0
status: Draft
owner: Data Architecture & Security
category: Database
parent: TOVARYN Multi-Tenancy Architecture
last_updated: 2026-09-25
---

# TOVARYN Multi-Tenant Data Model

## 1. Purpose

This document defines database-level patterns for tenant isolation in TOVARYN.

It translates the Multi-Tenancy Architecture into data-model requirements without prematurely fixing one physical isolation model.

The final default model shall be selected through ADR before production multi-tenant deployment.

---

# 2. Core Principle

> Every tenant-owned record shall be unambiguously attributable to exactly one tenant unless the record is explicitly platform-global.

---

# 3. Tenant Data Classes

Records may be classified as:

## Platform-Global

Shared across the entire TOVARYN platform.

Examples may include:

- Platform schema definitions
- global capability metadata

## Tenant-Owned

Belong to one tenant.

Examples:

- Case
- workflow instance
- partner
- customer reference

## Tenant-Scoped Shared Reference

Shared logically but with tenant-specific configuration or enablement.

## Cross-Tenant Administrative Metadata

Accessible only through explicitly privileged platform functions.

---

# 4. Isolation Models

TOVARYN shall support architecture compatible with:

### Model A

Shared database + shared schema + `tenant_id`.

### Model B

Shared database + separate schema per tenant.

### Model C

Separate database per tenant.

### Model D

Dedicated full deployment.

---

# 5. Shared Row Model

In a shared-row model, tenant-owned tables include:

```text
tenant_id
```

Example:

```text
case_record
- id
- tenant_id
- status
- ...
```

---

# 6. Tenant ID Requirement

`tenant_id` shall be:

- Non-null for tenant-owned records
- Immutable after creation except controlled migration
- included in applicable uniqueness rules
- included in critical lookup paths

---

# 7. Tenant Creation Context

The tenant ID used during record creation shall originate from trusted authenticated/application context.

It shall not be blindly copied from untrusted request payloads.

---

# 8. Tenant Immutability

Normal application APIs shall not support moving an arbitrary business record from one tenant to another.

Such migration is an exceptional administrative process.

---

# 9. Tenant-Aware Uniqueness

Business uniqueness frequently applies within a tenant.

Example:

```text
UNIQUE(tenant_id, partner_reference)
```

rather than:

```text
UNIQUE(partner_reference)
```

unless the value is truly platform-global.

---

# 10. Tenant-Aware Foreign Keys

Within a shared domain schema, tenant consistency should be enforced where practical.

Conceptual relationship:

```text
case_record
tenant_id + customer_id

customer_reference
tenant_id + id
```

Physical implementation may use composite constraints or application/repository enforcement depending on database design.

---

# 11. Cross-Tenant Relationship Prohibition

A tenant-owned entity shall not reference an entity owned by another tenant unless the relationship is an explicitly approved platform-level construct.

---

# 12. Repository Filtering

Shared-row database access shall enforce tenant filtering centrally.

Preferred conceptual pattern:

```text
repository.findById(tenantContext, entityId)
```

rather than unrestricted:

```text
repository.findById(entityId)
```

for tenant-owned entities.

---

# 13. Raw Query Risk

Raw SQL against shared tenant tables requires explicit tenant filtering and review.

High-risk shared-table queries should have automated isolation tests.

---

# 14. Row-Level Security

Database-native row-level security may be used where supported and operationally appropriate.

It can provide defense in depth but does not remove the need for application authorization.

---

# 15. Tenant Context in Database Session

If database-native tenant policy relies on session context, the application shall safely set/reset tenant identity per connection/request.

Connection pooling must not leak tenant context between requests.

---

# 16. Schema-per-Tenant

Under schema isolation:

```text
tenant_a.case_record
tenant_b.case_record
```

may isolate tenant data.

The platform shall manage:

- Schema provisioning
- migrations
- connection routing
- backups
- lifecycle

---

# 17. Database-per-Tenant

Dedicated databases provide stronger separation but increase:

- connection management
- migration count
- backup count
- operational complexity

---

# 18. Hybrid Isolation

TOVARYN may support a tiered model.

Example:

```text
Shared Database
→ smaller tenants

Dedicated Database
→ high-volume/sensitive tenant
```

Tenant identity remains stable if physical placement changes.

---

# 19. Tenant Routing Registry

A multi-database deployment may maintain tenant routing metadata:

```text
TenantDataPlacement
- tenant_id
- isolation_mode
- database_reference
- schema_reference
- region
- status
```

Credentials shall remain secret references.

---

# 20. Routing Security

Tenant routing metadata shall not be client-controlled.

---

# 21. Tenant Provisioning

Provisioning may require:

```text
Create Tenant
↓
Allocate Data Placement
↓
Create Schema/Database if needed
↓
Apply Migrations
↓
Create Baseline Configuration
↓
Verify Isolation
```

---

# 22. Migration Version

Every tenant database/schema shall track applied schema version.

---

# 23. Tenant Upgrade

Schema upgrades shall support consistent tracking across all tenant placements.

Failed upgrades shall be visible and recoverable.

---

# 24. Tenant Data Migration

Moving a tenant between database isolation models shall use a controlled migration process.

Example:

```text
Shared DB
→ dedicated DB
```

---

# 25. Tenant Migration Steps

A migration may require:

1. Provision destination.
2. synchronize data.
3. reconcile counts/checksums.
4. quiesce or coordinate writes.
5. final sync.
6. switch routing.
7. verify.
8. retain rollback window.
9. retire old placement.

Exact procedure depends on implementation.

---

# 26. No Tenant ID Change

Physical data migration shall not require changing the tenant's logical `tenant_id`.

---

# 27. Tenant Backup

Backup architecture shall identify whether recovery can occur:

- Platform-wide
- database-wide
- tenant-specific

Shared-row tenant restore is materially more complex than dedicated database restore.

---

# 28. Tenant Restore

A request to restore one tenant from a shared database backup shall not be assumed trivial.

It may require:

- Extract
- transform
- selective replay
- reconciliation

---

# 29. Tenant Retention

Retention/deletion policies may vary by tenant or jurisdiction where configuration allows.

Platform minimum requirements may still override tenant preferences.

---

# 30. Tenant Deletion

Tenant offboarding shall not immediately execute uncontrolled cascade deletion.

The lifecycle shall consider:

- Legal retention
- audit
- backups
- documents
- analytics
- external obligations

---

# 31. Shared Reference Data

Some reference data may be platform-global.

Example:

```text
ISO currency code
```

Other reference data may be tenant-specific.

Example:

```text
case reason code
```

The ownership shall be explicit.

---

# 32. Configuration Scope

Configuration records may use:

```text
scope_type
scope_id
```

or equivalent typed scope model.

Tenant scope shall remain explicit.

---

# 33. Partner Isolation

Partner data exists inside a tenant boundary.

Conceptual:

```text
Tenant
  ↓
Partner
  ↓
Application
```

Queries shall scope by tenant and partner where appropriate.

---

# 34. Customer Isolation

A customer reference normally belongs to one tenant context unless TOVARYN later introduces an explicitly governed cross-institution identity model.

Cross-tenant customer matching shall not be assumed.

---

# 35. Audit Data

Tenant-aware audit records shall include:

```text
tenant_id
```

where applicable.

Platform-global administrative events may use null or a dedicated platform scope only if explicitly modeled.

---

# 36. Search Indexing

Search documents shall include trusted tenant context.

A search query shall enforce tenant filtering before returning results.

---

# 37. Cache Keys

Tenant-owned cached data shall include tenant context in the key namespace.

Example:

```text
tenant:{tenant_id}:case:{case_id}
```

---

# 38. Event Data

Tenant-aware events shall contain trusted tenant identity in the event envelope.

---

# 39. Analytics

Analytical records shall retain tenant provenance.

Cross-tenant analytics require explicit platform authorization.

---

# 40. AI / Vector Data

Vector embeddings or AI retrieval indexes containing tenant information shall preserve tenant access boundaries.

Semantic similarity shall never override tenancy.

---

# 41. Object Storage

Object keys may include tenant namespaces for organization.

Example conceptual path:

```text
tenants/{tenant_id}/documents/...
```

Object path separation alone is not sufficient authorization.

---

# 42. Data Residency

Tenant placement may contain region metadata where residency policy requires it.

Example:

```text
region = "..."
```

Region routing shall be governed centrally.

---

# 43. Encryption Keys

Higher-isolation tiers may use tenant-specific encryption keys.

The decision shall be based on security and operational requirements.

---

# 44. Noisy Neighbor Data Controls

Shared databases shall monitor per-tenant resource pressure where practical.

Potential controls:

- Rate limiting
- query limits
- workload queues
- partitioning
- dedicated migration to stronger isolation

---

# 45. Partitioning by Tenant

Tenant-based partitioning may help scale some tables.

It shall not be adopted automatically without measured need and migration analysis.

---

# 46. Index Strategy

Shared tenant tables commonly require indexes beginning with or including `tenant_id` according to query pattern.

Example:

```text
(tenant_id, status, created_at)
```

Actual ordering shall follow real queries.

---

# 47. Global Lookup by ID

If IDs are globally unique, an internal lookup could technically find an entity without tenant criteria.

Application authorization shall still validate tenant ownership.

For shared-row repositories, explicit tenant-scoped lookup remains preferred.

---

# 48. Platform Support Queries

Cross-tenant support queries require separate privileged repository/API paths.

They shall not reuse ordinary tenant-scoped paths by simply omitting `tenant_id`.

---

# 49. Cross-Tenant Administration Audit

Privileged access shall record:

- Administrator
- tenant accessed
- reason where required
- resource
- action
- timestamp

---

# 50. Tenant Testing

Automated tests shall cover:

```text
Tenant A creates resource
Tenant B queries same ID
→ access denied / hidden
```

and:

```text
Tenant A search
→ no Tenant B results
```

---

# 51. Migration Testing

Multi-tenant migrations shall test:

- Existing tenant data
- newly provisioned tenant
- partial migration failure
- tenant isolation after migration

---

# 52. Tenant Seed Data

Tenant baseline data shall be provisioned through controlled repeatable mechanisms.

---

# 53. Hardcoded Tenant IDs

Application code and migrations shall not contain hardcoded production tenant IDs except controlled migration cases with explicit review.

---

# 54. Platform-Global Tables

Platform-global tables shall be explicitly classified.

They shall not accidentally contain tenant-owned sensitive data.

---

# 55. Data Access Review

Schema review for tenant-owned tables shall verify:

- Tenant column/policy
- uniqueness scope
- indexes
- foreign/reference consistency
- isolation tests

---

# 56. Architecture Decision Required

Before production multi-tenancy, the relevant ADR shall define:

- Default physical isolation
- row/schema/database strategy
- tenant routing
- tenant-aware uniqueness
- database-native isolation controls
- restore implications
- tenant migration path

---

# 57. Acceptance Criteria

The Multi-Tenant Data Model is acceptable when:

1. Every tenant-owned record has clear tenant attribution.
2. Tenant identity comes from trusted context.
3. Cross-tenant references are prohibited by default.
4. Tenant-aware uniqueness is explicit.
5. Shared database queries enforce tenant context systematically.
6. Search, cache, events, analytics, and AI preserve tenant ownership.
7. Physical isolation can evolve without changing logical tenant identity.
8. Tenant-specific backup/restore limitations are documented.
9. Cross-tenant administration uses privileged audited paths.
10. Automated isolation tests are mandatory.
