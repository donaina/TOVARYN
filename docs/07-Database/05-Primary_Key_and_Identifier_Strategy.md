---
id: BOS-DB-ID-001
title: Primary Key and Identifier Strategy
version: 1.0.0
status: Draft
owner: Data Architecture & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Primary Key and Identifier Strategy

## 1. Purpose

This document defines how TOVARYN identifies:

- Internal entities
- External-system records
- Partner objects
- Requests
- Events
- Transactions
- Correlations
- Idempotent operations

The objective is to prevent ambiguous identity and unsafe reuse of identifiers across domains.

---

# 2. Core Principle

> A technical identifier identifies a TOVARYN object. An external or business reference identifies that object in another context.

These shall not be treated as interchangeable.

---

# 3. Identifier Categories

TOVARYN shall distinguish at least:

```text
Internal Technical ID
External System ID
Business Reference
Partner Reference
Correlation ID
Event ID
Request ID
Idempotency Key
```

---

# 4. Internal Technical ID

Every persistent TOVARYN entity shall have an immutable internal technical identifier where practical.

Example:

```text
case.id
partner.id
workflow_instance.id
```

---

# 5. Identifier Properties

A good TOVARYN technical ID should be:

- Unique within its scope
- Immutable
- Non-semantic
- Safe for API exposure where intended
- Independent of mutable business properties

---

# 6. Do Not Use Mutable Data as Primary Key

The following shall not normally be primary technical keys:

- Email
- Phone number
- Account display number
- Customer name
- Branch code
- Partner name

---

# 7. UUID / ULID / Sequence

TOVARYN architecture supports several implementation choices:

- UUID-style identifiers
- ULID/time-sortable identifiers
- database-generated sequences

The final default shall be captured through an ADR or implementation standard.

---

# 8. Selection Criteria

Identifier technology shall consider:

- Global uniqueness
- distributed generation
- index locality
- readability
- storage size
- exposure outside the database
- migration

---

# 9. Distributed Generation

If multiple service instances must create IDs independently without coordination, globally unique application-generated identifiers are attractive.

---

# 10. Sequential IDs

Database sequences may be appropriate for local/internal entities but should not be assumed globally unique across:

- Tenants
- services
- databases

unless scope is explicit.

---

# 11. Public vs Internal IDs

TOVARYN may expose the same technical ID internally and externally where safe.

Alternatively, a separate public identifier may be introduced if:

- Enumeration risk
- migration
- external stability
- multi-database uniqueness

requires it.

---

# 12. Prefixed IDs

Human-readable type prefixes may be adopted.

Examples:

```text
cus_...
case_...
wf_...
ptr_...
```

Potential benefits:

- Easier debugging
- reduced accidental type mixing

Potential costs:

- Longer values
- more encoding rules

Adoption requires consistent platform-wide implementation.

---

# 13. External System Identifier

Identifiers assigned by external systems shall be stored separately.

Examples:

```text
cba_customer_id
cba_account_id
processor_card_id
provider_transaction_id
```

---

# 14. Source Context

An external identifier shall be associated with its source system.

The pair:

```text
source_system
+
external_id
```

may be required for uniqueness.

---

# 15. CBA Identifier

Different CBA adapters may produce different identifier structures.

TOVARYN shall treat CBA identifiers as opaque values unless adapter logic explicitly documents semantics.

---

# 16. Account Numbers

Account numbers are business identifiers, not necessarily database primary keys.

They may:

- change format
- have check digits
- be reused under some institutional policies
- carry jurisdiction/provider constraints

TOVARYN should maintain an internal account reference separately.

---

# 17. Transaction References

Financial transactions may contain several references:

```text
TOVARYN transaction ID
CBA transaction ID
payment-network reference
partner reference
correlation ID
```

All may be needed simultaneously.

---

# 18. TOVARYN Transaction ID

Where TOVARYN represents a transaction operation, it shall generate a stable TOVARYN identifier independent of downstream provider reference.

---

# 19. Partner Reference

Partners may submit a partner-generated reference.

It shall be scoped to:

- Tenant
- Partner
- Application
- operation type

as appropriate.

---

# 20. Partner Reference Uniqueness

If partner references participate in duplicate detection or reconciliation, their uniqueness constraint shall be explicit.

---

# 21. Business Reference

Some business entities may have human-friendly references.

Examples:

```text
CASE-2026-000123
REQ-2026-004422
```

These are presentation/business references.

They shall not replace immutable technical IDs unless explicitly designed.

---

# 22. Human-Friendly Reference Generation

Human references may include:

- Prefix
- sequence
- year
- institution code

but shall avoid embedding sensitive information.

---

# 23. Reference Collision

Reference generation shall be concurrency-safe.

---

# 24. Correlation ID

A correlation ID links activity across services.

It is not a persistent business entity ID.

A single customer request may create:

```text
correlation_id = one value
```

while involving:

- Case ID
- Workflow ID
- Integration request ID
- Notification ID

---

# 25. Request ID

A request ID identifies a specific technical request.

Multiple technical requests may share one correlation ID.

---

# 26. Event ID

Every event shall have its own immutable event identifier.

Repeated delivery shall preserve the same event ID.

---

# 27. Webhook Delivery ID

Webhook delivery identity is different from event identity.

Concept:

```text
event_id
→ one business event

delivery_id
→ one attempt/delivery record
```

---

# 28. Idempotency Key

An idempotency key is supplied/generated to identify one logical command for deduplication.

It shall not become the resource's primary key automatically.

---

# 29. Idempotency Scope

Effective uniqueness may be:

```text
tenant_id
+
application_id
+
operation_type
+
idempotency_key
```

depending on API context.

---

# 30. Version IDs

Versioned entities should distinguish:

- Definition ID
- version ID
- version number

Example:

```text
WorkflowDefinition
  id = wf_def_1

WorkflowDefinitionVersion
  id = wf_ver_7
  version_number = 3
```

---

# 31. Immutable Historical Reference

A workflow instance shall reference the exact version ID used, not only the mutable definition ID.

---

# 32. Composite Keys

Composite primary keys may be appropriate for narrow technical mapping tables.

Core business entities should generally have a stable single technical ID for portability and API use.

---

# 33. Natural Keys

Natural keys may be protected through unique constraints without becoming the primary key.

Example:

```text
tenant_id + configuration_key
```

may be unique while the record still has an `id`.

---

# 34. Case Sensitivity

Identifier comparison semantics shall be documented.

Opaque generated IDs should normally use a canonical case.

---

# 35. Trimming and Normalization

Externally supplied references shall define normalization rules before uniqueness checks.

For example:

- Whitespace trimming
- allowed characters
- case sensitivity

shall be explicit.

---

# 36. Identifier Length

Database and API contracts shall define sensible maximum lengths for externally supplied identifiers.

---

# 37. No Identifier Reuse

Technical IDs shall not be reused after deletion or archival.

---

# 38. Soft-Deleted Identity

A soft-deleted entity retains its technical identifier permanently.

---

# 39. Migration

During migrations, legacy IDs may be retained in mapping tables.

Example:

```text
legacy_customer_id
→ tovaryn_customer_id
```

---

# 40. Identifier Mapping Table

For complex migration/integration, use a controlled mapping concept:

```text
EntityIdentifierMap
- entity_type
- tovaryn_id
- source_system
- external_id
```

This may be implemented per domain rather than globally.

---

# 41. Security

Identifiers should not be treated as secrets.

Authorization must not rely on an attacker being unable to guess an ID.

---

# 42. Enumeration

Publicly exposed sequential IDs may create enumeration concerns.

Authorization remains mandatory even when opaque IDs are used.

---

# 43. Logging

Technical IDs and correlation IDs may generally be logged.

Sensitive business identifiers may require masking depending on classification.

---

# 44. Search

Enterprise Search may index relevant identifiers for exact lookup.

Search still enforces authorization.

---

# 45. Acceptance Criteria

The identifier strategy is acceptable when:

1. Internal and external IDs are distinct.
2. Technical IDs are immutable.
3. Mutable business values are not primary keys.
4. Transaction and integration references can coexist.
5. Correlation, request, event, and idempotency identities remain distinct.
6. Versioned entities reference exact historical versions.
7. Partner reference scope is explicit.
8. Identifier authorization does not rely on obscurity.
9. Migration mappings are supported.
10. The final default ID generation technology can be selected through ADR without changing these semantics.
