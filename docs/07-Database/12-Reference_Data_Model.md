---
id: BOS-DB-REF-001
title: Reference Data Model
version: 1.0.0
status: Draft
owner: Data Governance & Platform Administration
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Reference Data Model

## 1. Purpose

This document defines how TOVARYN models and governs reusable reference data.

Reference data includes controlled values that shape platform behavior but are not ordinary transactional records.

Examples include:

- Case categories
- reason codes
- business calendars
- channel types
- institution-defined classifications
- supported countries/currencies
- product categories

The objective is to avoid uncontrolled hardcoded values while preserving stability and auditability.

---

# 2. Core Principle

> Reference data is configuration with business meaning and lifecycle.

It shall not be treated as random rows editable without governance.

---

# 3. Reference Data Categories

Reference data may be:

## Global Standard Reference

Examples:

- ISO-derived currency codes
- country codes

## Platform Reference

Shared across TOVARYN deployments.

## Tenant Reference

Defined by an institution/tenant.

## Domain Reference

Owned by a specific domain.

---

# 4. Reference Dataset

Conceptual entity:

```text
ReferenceDataSet
- id
- key
- name
- owner_domain
- scope_type
- status
```

Examples:

```text
case_category
complaint_reason
document_type
transaction_reason
```

---

# 5. Reference Data Version

Where history matters:

```text
ReferenceDataVersion
- id
- reference_data_set_id
- version_number
- status
- effective_from
- published_at
```

---

# 6. Reference Item

Conceptual:

```text
ReferenceDataItem
- id
- version_id
- code
- display_name
- description
- sort_order
- status
```

---

# 7. Stable Code

Reference items shall have stable machine-readable codes.

Example:

```text
TRANSFER_DISPUTE
ADDRESS_CHANGE
CARD_REPLACEMENT
```

---

# 8. Display Label

Human-readable labels may change without changing the stable code.

Example:

```text
code:
TRANSFER_DISPUTE

display_name:
Transfer Dispute
```

---

# 9. Code Immutability

Once a reference code is used in persisted business records, it should normally remain immutable.

Rename the display label instead.

---

# 10. Retiring Values

Values should use lifecycle status instead of deletion where historical records reference them.

Example:

```text
ACTIVE
INACTIVE
RETIRED
```

---

# 11. Historical Interpretation

A historical case referencing a retired category shall remain interpretable.

---

# 12. Tenant Scope

Tenant-defined reference data shall include tenant context.

---

# 13. Global Reference

Platform/global reference rows shall be explicitly distinguished from tenant-owned rows.

---

# 14. Tenant Override

Some global reference sets may permit tenant-specific:

- Display label
- enable/disable
- ordering

Others may not.

Override permissions shall be defined per dataset.

---

# 15. Platform Standard Values

Platform-wide protocol/system values should not be freely tenant-editable.

Examples may include:

- Internal lifecycle states
- API error categories

These are not ordinary business reference data.

---

# 16. Reference Data vs Enum

Use application/database enums when values are:

- Small
- platform-controlled
- rarely changing
- intrinsic to code behavior

Use reference data when values are:

- Business-managed
- tenant-specific
- displayable
- configurable
- expected to evolve

---

# 17. Reference Data vs Configuration

Reference data represents controlled sets of business values.

Configuration represents settings or behavior parameters.

Example:

```text
Reference Data:
Complaint Category = SERVICE_QUALITY

Configuration:
Complaint Response SLA = ...
```

---

# 18. Hierarchical Reference Data

Some datasets may have parent-child relationships.

Example:

```text
Case Category
  ↓
Case Subcategory
```

Conceptual:

```text
parent_item_id
```

---

# 19. Hierarchy Validation

The system shall prevent invalid cycles in hierarchical reference data.

---

# 20. Metadata

Reference items may include controlled metadata.

Example:

```json
{
  "requires_document": true
}
```

Metadata affecting core business behavior shall have governed schema rather than arbitrary unvalidated JSON.

---

# 21. Localization

Reference data may support localized labels.

Conceptual:

```text
ReferenceDataItemTranslation
- item_id
- locale
- display_name
- description
```

---

# 22. Default Locale

Each tenant/deployment shall have a default locale for display fallback.

---

# 23. Effective Dating

Some reference values may need effective periods.

Conceptual:

```text
effective_from
effective_to
```

---

# 24. Future Changes

Reference values can be scheduled for future activation where business operations require it.

---

# 25. Versioned Publication

For high-impact datasets, edits should occur in draft versions and become visible only after publication.

Conceptual lifecycle:

```text
DRAFT
→ APPROVED
→ PUBLISHED
→ RETIRED
```

---

# 26. Approval

Sensitive reference-data changes may require maker-checker.

Examples:

- Financial reason codes
- regulatory classifications
- high-impact operational categories

---

# 27. Audit

Reference data changes shall record:

- Actor
- dataset
- item
- old value
- new value
- time
- approval where applicable

---

# 28. Import

Bulk import may be supported.

Imports shall validate:

- Duplicate codes
- required fields
- hierarchy
- allowed metadata
- tenant scope

---

# 29. Export

Reference data may be exported for:

- Review
- migration
- tenant setup
- integration

Exports shall preserve stable codes.

---

# 30. Seed Data

TOVARYN may provide baseline reference data.

Seed values shall be:

- Version-controlled
- idempotent
- distinguishable from tenant-created values

---

# 31. Tenant Provisioning

Tenant onboarding may initialize:

- Required global references
- tenant defaults
- institution templates

without hardcoding tenant-specific production values into migrations.

---

# 32. Lookup API

Reference data may be exposed through a controlled API.

Conceptual:

```text
GET /reference-data/{dataset}
```

---

# 33. API Response

Example:

```json
{
  "data": [
    {
      "code": "TRANSFER_DISPUTE",
      "display_name": "Transfer Dispute"
    }
  ]
}
```

---

# 34. Internal ID vs Code

Clients should normally persist/use stable reference codes or IDs according to domain design.

If the code is the external contract, internal technical IDs remain implementation details.

---

# 35. Cache

Frequently read reference data may be cached.

Cache invalidation shall occur when a new version becomes effective.

---

# 36. Cache Failure

Reference data required for core validation shall remain retrievable from an authoritative persistent source if cache is unavailable.

---

# 37. Search

Reference values may be indexed for administrative discovery.

Search is not the authoritative store.

---

# 38. Integration Mapping

External providers may use different codes.

Maintain mappings:

```text
TOVARYN Code
↔
Provider Code
```

inside integration configuration.

Do not replace TOVARYN reference codes with provider-specific values globally.

---

# 39. CBA Mapping

Where the CBA requires code mapping:

```text
ReferenceDataMapping
- reference_item
- target_system
- target_code
```

may be used.

---

# 40. Mapping Scope

Mappings may vary by:

- Tenant
- provider
- environment

---

# 41. Referential Usage

Operational records should preserve the reference identity/code used at the time of the business action.

---

# 42. Display Snapshot

For selected legally/audit-sensitive documents, the system may also preserve the displayed label snapshot if labels can change historically.

---

# 43. Deletion

Used reference values should normally be retired rather than physically deleted.

---

# 44. Unused Draft Values

Never-published reference values may be deletable according to platform policy.

---

# 45. Constraints

Reference codes should have uniqueness rules within their scope.

Conceptual:

```text
UNIQUE(
  tenant_id,
  reference_data_set_id,
  code
)
```

for tenant-scoped datasets.

---

# 46. Indexing

Typical indexes may include:

```text
(dataset_id, status, sort_order)
(tenant_id, dataset_id, code)
```

according to physical schema.

---

# 47. Data Quality

Reference governance shall detect:

- Duplicate codes
- missing labels
- invalid hierarchy
- broken mappings
- overlapping effective periods

---

# 48. Ownership

Each reference dataset shall have an owning domain/business function.

Examples:

```text
case_category
→ Case Management

document_type
→ ECM

partner_type
→ BaaS
```

---

# 49. Platform Administration

Platform Administration should provide controlled UI/API management for business-editable reference datasets.

---

# 50. Hardcoded Reference Values

Application code should not hardcode tenant-managed business values.

Bad:

```text
if case.category == "002":
```

Preferred:

```text
if case.category == "TRANSFER_DISPUTE":
```

or governed semantic configuration where behavior is configurable.

---

# 51. Business Logic Coupling

Even stable codes should not become uncontrolled hidden business rules scattered through the codebase.

Domain rules shall remain documented and testable.

---

# 52. Reference Data Acceptance Criteria

The Reference Data Model is acceptable when:

1. Reference datasets have clear scope and ownership.
2. Machine-readable codes remain stable.
3. Display labels can evolve independently.
4. Used values are retired rather than deleted.
5. Tenant overrides are explicit.
6. High-impact changes can be versioned and approved.
7. External/CBA codes use mappings rather than contaminating TOVARYN semantics.
8. Imports and provisioning are validated.
9. Changes are audited.
10. Historical business records remain interpretable after reference values evolve.
