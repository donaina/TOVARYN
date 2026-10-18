---
id: BOS-DB-OWN-001
title: Data Ownership Model
version: 1.0.0
status: Draft
owner: Data Architecture
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Data Ownership Model

## 1. Purpose

This document defines which TOVARYN domain owns each major category of persistent data and how copies are classified.

The goal is to prevent:

- Competing sources of truth
- Unauthorized cross-domain mutation
- Ambiguous ownership
- Derived data being treated as authoritative

---

# 2. Ownership Definitions

## Authoritative Owner

The system/domain whose state is treated as official for that concept.

## Operational Copy

A locally persisted copy used for workflow, performance, or service operation.

## Derived Read Model

A representation built from authoritative data for read optimization.

## Cache

Temporary representation that may be discarded and rebuilt.

## Analytical Copy

A representation used for reporting, BI, or AI.

## Audit Evidence

Historical evidence of actions or state transitions.

---

# 3. Ownership Rule

> Every material data concept shall have exactly one clearly defined authoritative owner within a given business context.

Multiple systems may store copies.

They shall not all claim authority.

---

# 4. Core Banking Ownership

Where implemented by the institution's CBA, the CBA remains authoritative for:

- Core account
- ledger balance
- official postings
- savings state
- loan financial state
- fixed deposit financial state
- interest calculation
- official transaction history

Exact capability ownership may vary by CBA deployment.

---

# 5. Customer Identity Ownership

Customer data may span several systems.

A deployment shall explicitly define authority for:

- Legal identity
- KYC result
- contact data
- relationship metadata
- core banking customer ID

TOVARYN CRM must not silently assume ownership of every customer attribute.

---

# 6. Customer 360

Customer 360 is a composite view.

It may combine:

```text id="own1"
CBA Customer Data
+
CRM Relationship Data
+
Case History
+
Documents
+
Channel Context
```

Customer 360 itself is not automatically the authoritative owner of all displayed fields.

---

# 7. CRM Ownership

CRM is authoritative for TOVARYN-owned relationship data such as applicable:

- Relationship manager assignment
- relationship notes
- opportunities
- appointment records
- customer interaction context

---

# 8. Workflow Ownership

Workflow Service is authoritative for:

- Workflow definitions
- workflow versions
- instances
- steps
- tasks
- approval state
- delegation
- escalation state

---

# 9. Case Ownership

Case Management is authoritative for:

- Case identity
- case state
- assignment
- comments
- tasks
- complaint state
- resolution evidence

---

# 10. Operations Ownership

Operations may own:

- Operational request metadata
- queue state
- investigation context

Where Operations uses shared Case/Workflow entities, those entities remain owned by their respective services.

---

# 11. BaaS Ownership

BaaS is authoritative for:

- Partner
- partner application
- partner environment
- entitlement
- API subscription metadata
- partner lifecycle

Credential secret values may be owned by a secret-management system while BaaS owns credential metadata.

---

# 12. IAM Ownership

IAM is authoritative for:

- Staff identity metadata
- role definitions
- permission definitions
- assignment
- scope
- access review records
- machine identity metadata

Authentication credentials may remain authoritative in an external IdP.

---

# 13. Digital Identity Ownership

Digital Identity is authoritative for TOVARYN-owned:

- Verification request
- verification state
- assurance level
- provider evidence references
- reverification state

External identity authorities remain authoritative for their source records.

---

# 14. ECM Ownership

ECM is authoritative for:

- Document metadata
- document version
- classification
- verification state
- retention state
- entity association

Object storage owns binary persistence mechanics, not document business semantics.

---

# 15. Notification Ownership

Notification Platform is authoritative for:

- Notification request
- template usage
- delivery attempts
- delivery status
- routing decision

External providers remain authoritative for provider-specific delivery evidence they produce.

---

# 16. Reconciliation Ownership

Reconciliation is authoritative for:

- Reconciliation definition
- run
- match
- exception
- resolution
- settlement evidence

It does not become authoritative for the underlying bank ledger transaction itself.

---

# 17. Treasury Ownership

Treasury is authoritative for TOVARYN-owned:

- Operational treasury views
- counterparty metadata
- treasury alerts
- limit configuration
- settlement tracking

Official financial balances remain owned by the appropriate underlying financial system.

---

# 18. Card Services Ownership

Card Services owns TOVARYN card operational state such as:

- Card reference
- servicing state
- customer controls
- replacement workflow

Card processor or CBA may remain authoritative for processor-side card state depending on integration.

---

# 19. Product Factory Ownership

Product Factory owns TOVARYN product configuration such as:

- Product catalog entry
- channel availability
- workflow mapping
- required documents
- CBA product mapping

The CBA remains authoritative for financial calculation rules it executes.

---

# 20. Pricing & Billing Ownership

Pricing & Billing is authoritative for:

- TOVARYN/BaaS platform pricing plans
- metered usage
- partner billing calculations
- billing statements

It shall not compete with CBA-owned customer account pricing unless a deployment explicitly assigns that responsibility.

---

# 21. Platform Administration Ownership

Platform Administration owns:

- Configuration registry
- configuration version
- feature flags
- reference data
- business calendars

Secret values remain in approved secret stores.

---

# 22. Audit Ownership

Audit Platform is authoritative for TOVARYN audit-event evidence.

Application logs are not the authoritative audit record.

---

# 23. Enterprise Search Ownership

Enterprise Search owns:

- Search index
- index metadata
- indexing state

It is never authoritative for the business records being indexed.

---

# 24. Reporting Ownership

Reporting owns:

- Report definitions
- report execution metadata
- generated report artifacts

It does not own the underlying business facts merely because it reports them.

---

# 25. Enterprise Data Platform Ownership

The Data Platform owns:

- Analytical datasets
- lineage
- data quality metadata
- transformations

Source domains remain authoritative for operational source data.

---

# 26. AI Ownership

AI systems may own:

- Prompt versions
- model configuration
- AI evaluations
- AI interaction metadata

AI-generated conclusions are not authoritative replacements for source business records.

---

# 27. Search and AI Retrieval Copies

Search indexes and vector stores shall be classified as derived stores.

If they conflict with the authoritative source, the authoritative source wins.

---

# 28. Command Center Ownership

Bank Command Center owns its aggregation/configuration state.

It does not become authoritative for:

- Workflow backlog
- treasury balance
- reconciliation exceptions
- service health

Those remain owned by source systems.

---

# 29. Scheduler Ownership

Scheduler owns:

- Job definitions
- schedule metadata
- execution history
- scheduler state

The business records modified by a job remain owned by the relevant domain.

---

# 30. Data Ownership Matrix

Illustrative baseline:

| Data Concept | Authoritative Owner |
|---|---|
| Account balance | CBA |
| Official financial posting | CBA |
| CRM note | CRM |
| Workflow state | Workflow |
| Case state | Case Management |
| Partner entitlement | BaaS |
| Staff permission assignment | IAM |
| Document metadata | ECM |
| Notification delivery state | Notification |
| Reconciliation match | Reconciliation |
| Configuration version | Platform Administration |
| Audit event | Audit |
| Search index | Enterprise Search |
| Analytical dataset | Enterprise Data Platform |
| AI prompt version | AI Platform |

Deployment-specific extensions shall preserve the same ownership discipline.

---

# 31. Copy Registration

Material operational copies should identify:

```text id="own2"
source_system
source_identifier
source_updated_at
copied_at
freshness_status
```

where applicable.

---

# 32. Ownership Transfer

Changing the authoritative owner of a business concept is an architectural migration.

It requires:

- ADR
- data migration
- API/event changes
- reconciliation
- cutover plan

---

# 33. Dual Write Prohibition

During migrations, uncontrolled dual writes to two candidate authoritative stores shall be avoided.

Where temporary dual-write exists, there shall be:

- Explicit primary
- reconciliation
- failure handling
- cutover date

---

# 34. Copy Synchronization

Derived copies may update through:

- API pull
- domain event
- CDC
- batch
- reconciliation

The method shall be documented.

---

# 35. Freshness

Every significant copy used operationally shall have an expected freshness level.

Examples:

```text id="own3"
Real-time
Near-real-time
Hourly
Daily
```

---

# 36. Stale Data

User interfaces shall not present stale derived data as real-time authoritative information without indication where that distinction matters.

---

# 37. Write Path

Every domain concept shall have a documented allowed write path.

Example:

```text id="own4"
Case Status
→ Case API only
```

not:

```text id="own5"
Case API
OR database script
OR CRM direct update
OR search update
```

---

# 38. Manual Overrides

Any authorized manual data override shall flow through controlled domain procedures or auditable operational tooling.

---

# 39. Data Stewardship

Business-critical domains should have:

- Business owner
- technical owner
- data steward where applicable

---

# 40. Ownership Documentation

Each domain schema shall identify:

- Tables owned
- critical fields
- authoritative concepts
- derived copies
- retention
- access restrictions

---

# 41. Ownership Acceptance Criteria

The Data Ownership Model is acceptable when:

1. Major data concepts have one clear authoritative owner.
2. CBA financial ownership is preserved.
3. Composite views do not become implicit sources of truth.
4. Search, analytics, and AI stores remain derived.
5. Cross-domain writes are controlled.
6. Material copies have source/freshness semantics.
7. Ownership transfers require formal migration.
8. Dual-write periods have explicit primary ownership.
9. Business and technical ownership can be identified.
10. Every production schema can document its owned concepts.
