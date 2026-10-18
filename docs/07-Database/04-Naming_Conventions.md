---
id: BOS-DB-NAME-001
title: Database Naming Conventions
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Database Naming Conventions

## 1. Purpose

This document defines naming conventions for TOVARYN database objects.

The objective is to make schemas:

- Predictable
- Readable
- Searchable
- Reviewable
- Portable across engineering teams

These conventions are intended primarily for relational databases. Technology-specific exceptions may be documented separately.

---

# 2. Core Principles

## DB-NAME-PRN-001 — Names Express Meaning

Names shall describe the business or technical concept clearly.

## DB-NAME-PRN-002 — Consistency Over Preference

A consistent convention is more important than individual stylistic preference.

## DB-NAME-PRN-003 — Avoid Vendor-Specific Naming

Names should remain understandable independent of a specific database vendor.

## DB-NAME-PRN-004 — Avoid Ambiguous Abbreviations

Use shortened names only when the abbreviation is established and clear across TOVARYN.

---

# 3. Case Convention

Relational database objects should use:

```text
snake_case
```

Examples:

```text
workflow_instance
partner_application
reconciliation_exception
```

---

# 4. Table Naming

Tables should normally use singular nouns where the ORM/database standard supports it consistently.

Recommended:

```text
customer_reference
case_record
workflow_instance
```

A repository may use plural table names if selected consistently through an implementation standard.

The platform shall not mix singular and plural naming arbitrarily.

---

# 5. Reserved Words

Database reserved words shall not be used as ordinary object names.

Avoid names such as:

```text
user
order
group
transaction
```

when they conflict with the selected database engine.

Prefer explicit domain names such as:

```text
staff_user
product_order
role_group
transaction_reference
```

---

# 6. Primary Key Naming

The preferred primary technical identifier column is:

```text
id
```

where the owning table makes the entity context obvious.

Example:

```text
workflow_instance.id
```

---

# 7. Foreign Key Naming

Foreign-key/reference columns should use:

```text
<entity>_id
```

Examples:

```text
tenant_id
customer_id
workflow_instance_id
partner_id
```

---

# 8. External Identifier Naming

Identifiers from other systems shall include source/context.

Examples:

```text
cba_customer_id
cba_account_id
provider_reference
partner_reference
external_identity_id
```

Avoid generic:

```text
external_id
```

when several external systems may exist.

---

# 9. Tenant Column

Where row-level tenant context is required, use:

```text
tenant_id
```

unless an ADR establishes a different canonical tenancy model.

---

# 10. Status Columns

Current lifecycle state should use:

```text
status
```

when the table has one primary state machine.

Where multiple states exist, qualify them.

Examples:

```text
verification_status
delivery_status
onboarding_status
```

---

# 11. Boolean Columns

Boolean names should express a true/false proposition.

Preferred:

```text
is_active
is_deleted
requires_approval
has_expired
```

Avoid:

```text
active_flag
approval_indicator
```

unless legacy integration requires such naming.

---

# 12. Timestamp Columns

Standard lifecycle timestamps:

```text
created_at
updated_at
deleted_at
```

Additional domain timestamps should describe the actual event.

Examples:

```text
approved_at
closed_at
delivered_at
published_at
```

---

# 13. Actor Columns

Where actor attribution is stored:

```text
created_by
updated_by
approved_by
deleted_by
```

The referenced identity type shall be documented if humans and service identities share the same field.

---

# 14. Date Columns

Date-only fields should use `_date`.

Examples:

```text
business_date
value_date
settlement_date
```

---

# 15. Time Zone Fields

Where a named zone must be persisted:

```text
time_zone
```

The actual value should use an approved IANA-style zone identifier where applicable.

---

# 16. Money Columns

A money model should use explicit names.

Examples:

```text
amount
currency
```

or qualified:

```text
available_balance
ledger_balance
billing_amount
```

Currency should use:

```text
currency
```

or:

```text
currency_code
```

according to the finalized platform convention.

---

# 17. Percentage and Rate Columns

Rate semantics shall be explicit.

Examples:

```text
interest_rate_percent
fee_rate_bps
discount_rate_decimal
```

Avoid ambiguous:

```text
rate
```

when unit interpretation is unclear.

---

# 18. Sequence Columns

Sequence-like fields should identify the sequence domain.

Examples:

```text
version_number
attempt_number
sequence_number
```

---

# 19. Version Columns

Optimistic concurrency should normally use:

```text
version
```

Published business-definition version numbers may use:

```text
version_number
```

to distinguish semantic version from concurrency metadata where needed.

---

# 20. Soft-Delete Naming

If soft deletion is used:

```text
deleted_at
deleted_by
```

A separate `is_deleted` flag should not normally duplicate the same state unless query requirements justify it.

---

# 21. Archive Naming

Archived state may use:

```text
archived_at
archived_by
```

or an explicit lifecycle status.

---

# 22. JSON Columns

JSON/JSONB-like fields shall describe content.

Preferred:

```text
configuration
request_metadata
provider_response_metadata
```

Avoid generic:

```text
data
json
payload
```

unless the table itself establishes clear meaning.

---

# 23. Payload Columns

Event/outbox/integration tables may legitimately use:

```text
payload
```

because the table context defines the meaning.

Sensitive payload storage shall follow data-classification standards.

---

# 24. Secret Reference Columns

Never name a normal database column:

```text
api_secret
private_key
password
```

if the intent is to store plaintext secret material.

Prefer references:

```text
secret_reference
signing_secret_reference
credential_reference
```

---

# 25. URL Columns

Use meaningful names such as:

```text
callback_url
webhook_url
provider_base_url
```

---

# 26. Hash Columns

Hash columns shall identify what is hashed.

Examples:

```text
request_hash
content_hash
checksum
```

If the algorithm matters to interpretation, store algorithm metadata separately or standardize it.

---

# 27. IP Address Columns

Use:

```text
ip_address
```

or qualified:

```text
source_ip_address
```

Do not assume IPv4-only storage.

---

# 28. Schema Naming

Domain schemas should use clear domain names.

Examples:

```text
workflow
case_management
baas
iam
ecm
```

Short ambiguous names should be avoided.

---

# 29. Index Naming

Recommended pattern:

```text
idx_<table>_<columns>
```

Examples:

```text
idx_case_record_tenant_status
idx_workflow_task_assignee_status
```

---

# 30. Unique Index Naming

Recommended:

```text
uq_<table>_<columns>
```

Example:

```text
uq_partner_application_partner_name_environment
```

---

# 31. Foreign Key Constraint Naming

Recommended:

```text
fk_<table>_<referenced_entity>
```

Example:

```text
fk_workflow_task_workflow_instance
```

---

# 32. Check Constraint Naming

Recommended:

```text
ck_<table>_<rule>
```

Example:

```text
ck_billing_usage_quantity_nonnegative
```

---

# 33. Primary Key Constraint Naming

Where explicit names are useful:

```text
pk_<table>
```

---

# 34. Migration File Naming

Recommended conceptual format:

```text
<sequence>_<description>.sql
```

Example:

```text
0042_add_case_priority_index.sql
```

If a migration framework generates identifiers automatically, the repository shall follow that framework consistently.

---

# 35. View Naming

Read-only database views may use:

```text
vw_<description>
```

if the platform standard adopts prefixes.

Alternatively, descriptive names without prefixes may be used if clearly governed.

The selected pattern shall remain consistent.

---

# 36. Materialized View Naming

If used:

```text
mv_<description>
```

may distinguish materialized projections from ordinary views.

---

# 37. Temporary Tables

Temporary/internal migration tables shall have names that clearly identify their transitional purpose.

Example:

```text
migration_customer_backfill_stage
```

They shall be removed once no longer needed.

---

# 38. Audit Tables

Audit-specific tables should use explicit names such as:

```text
audit_event
audit_resource_reference
```

rather than suffixing every operational table with arbitrary `_audit` tables unless that pattern is intentionally chosen.

---

# 39. History Tables

Where status history tables are used:

```text
<entity>_history
```

is acceptable.

Example:

```text
partner_status_history
```

---

# 40. Domain Event Tables

Outbox tables should be clearly identifiable.

Example:

```text
outbox_event
processed_event
```

within each domain-owned schema.

---

# 41. Avoid Implementation Leakage

Names should describe business meaning rather than framework internals.

Avoid:

```text
typeorm_entity_customer
sequelize_case_row
```

---

# 42. Abbreviation Policy

Acceptable common abbreviations may include:

- API
- CBA
- IAM
- CRM
- ECM
- SLA
- KYC

But table and column names should remain readable.

Example:

```text
cba_account_id
```

is preferable to:

```text
core_banking_application_account_identifier
```

---

# 43. Legacy Mapping

Where a legacy system uses incompatible names, keep the legacy naming isolated in:

- integration mapping
- staging table
- adapter

rather than propagating it through TOVARYN schemas.

---

# 44. Naming Review

Schema reviews shall check:

- Clarity
- consistency
- domain ownership
- ambiguity
- unnecessary abbreviation
- future extensibility

---

# 45. Acceptance Criteria

Database Naming Conventions are acceptable when:

1. Object names are consistent and readable.
2. External IDs are clearly distinguished from internal IDs.
3. Tenant, timestamp, status, and version fields follow predictable naming.
4. Money/rate columns make units clear.
5. Constraint and index names are discoverable.
6. Secrets are represented by references rather than plaintext-oriented names.
7. Legacy naming remains isolated.
8. Reserved words are avoided.
9. Migration naming is consistent.
10. Domain terminology remains aligned with TOVARYN documentation.
