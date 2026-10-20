---
id: BOS-API-CATALOG-INT-001
title: Internal API Catalog
version: 1.1.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-10-21
---

# TOVARYN Internal API Catalog

The [MVP Contract Baseline](12-MVP_Contract_Baseline.md) and its OpenAPI file are **Draft** design artifacts. Their presence does not make any endpoint Active or implemented.


## 1. Purpose

This document defines the initial catalog and governance model for internal TOVARYN service APIs.

The catalog is not intended to freeze every endpoint before implementation.

Its purpose is to establish:

- API ownership
- service boundaries
- principal capabilities
- expected consumers
- source-of-truth relationships
- prohibited direct access patterns

Machine-readable endpoint contracts shall live in OpenAPI specifications.

---

# 2. Catalog Principles

## CAT-PRN-001 — APIs Follow Domain Ownership

The API owner is the domain responsible for the business state.

## CAT-PRN-002 — No Database Bypass

Consumers shall use domain APIs/events instead of directly mutating another domain's database.

## CAT-PRN-003 — Internal Does Not Mean Unsecured

Internal APIs still require:

- Authentication
- authorization
- correlation
- observability

## CAT-PRN-004 — Business API vs Provider API

Business modules shall depend on TOVARYN domain/integration abstractions rather than vendor-specific provider contracts.

---

# 3. Catalog Fields

Every registered internal API should define:

```text id="icat1"
API ID
Domain
Service
Owner
Lifecycle
Major Version
Primary Consumers
Authentication
Data Authority
OpenAPI Location
```

---

# 4. Lifecycle Values

Recommended:

```text id="icat2"
PLANNED
EXPERIMENTAL
ACTIVE
DEPRECATED
RETIRED
```

---

# 5. Customer API

## API ID

`BOS-API-CUSTOMER`

## Domain

Customer / CRM

## Responsibilities

- Customer retrieval
- Customer search
- Customer profile context
- relationship information
- customer operational links

## Representative Operations

```text id="icat3"
GET  /customers/{customer_id}
GET  /customers
GET  /customers/{customer_id}/summary
```

Customer financial account truth remains sourced through the appropriate banking/core integration boundary.

---

# 6. Case Management API

## API ID

`BOS-API-CASE`

## Domain

Case & Complaint Management

## Responsibilities

- Case creation
- assignment
- status
- comments
- tasks
- complaint processing
- closure/reopen

Representative operations:

```text id="icat4"
POST /cases
GET  /cases/{case_id}
GET  /cases
POST /cases/{case_id}/assign
POST /cases/{case_id}/close
POST /cases/{case_id}/reopen
```

---

# 7. Workflow API

## API ID

`BOS-API-WORKFLOW`

Responsibilities:

- Start workflow
- retrieve workflow
- retrieve tasks
- approve/reject
- escalation
- cancellation

Representative:

```text id="icat5"
POST /workflow-instances
GET  /workflow-instances/{id}
GET  /workflow-tasks
POST /workflow-tasks/{id}/approve
POST /workflow-tasks/{id}/reject
```

---

# 8. Operations API

## API ID

`BOS-API-OPS`

Responsibilities:

- Operational request creation
- queue retrieval
- exception processing
- investigation context

Operations API shall coordinate domain capabilities without becoming a substitute for Workflow, Case, or CBA APIs.

---

# 9. Document API

## API ID

`BOS-API-ECM`

Responsibilities:

- Upload initialization
- metadata
- document retrieval
- verification
- lifecycle
- associations

Representative:

```text id="icat6"
POST /documents
GET  /documents/{document_id}
POST /documents/{document_id}/verify
GET  /entities/{entity_type}/{entity_id}/documents
```

Binary storage should be handled through controlled upload/download mechanisms.

---

# 10. Notification API

## API ID

`BOS-API-NOTIFICATION`

Responsibilities:

- Notification request
- template reference
- delivery status
- preference evaluation

Representative:

```text id="icat7"
POST /notifications
GET  /notifications/{id}
```

Callers should request communication intent rather than directly invoking provider-specific SMS/email APIs.

**B27a implementation status (2026-10-21).** The reference shape is:

```text
POST /api/v1/tenants/{tenantId}/notifications
GET  /api/v1/tenants/{tenantId}/notifications/{notificationId}
```

The contract is `18-Notifications.md`. The POST requires `notification.send` and
an `Idempotency-Key`; the GET requires `notification.view`. B27a is intentionally
a sandbox: the only channel is a deterministic email adapter and the only accepted
recipients are synthetic addresses under `example.test`. Preference evaluation,
consent, real providers and customer-facing provisional wording are decision
register **D16** and are not implemented. Delivery acceptance is not delivery;
the read model keeps attempts and receipts separate.

---

# 11. Integration Hub API

## API ID

`BOS-API-EIH`

Responsibilities:

- Controlled external integration
- CBA capability abstraction
- provider invocation
- status enquiry
- mapping

Representative conceptual capabilities:

```text id="icat8"
core_banking.get_customer
core_banking.get_account
core_banking.create_account
core_banking.get_transaction_status
```

Exact REST resource design may differ.

---

# 12. Core Banking Adapter API

CBA adapters are internal integration components.

Business domains shall not call vendor-specific adapter APIs directly unless the EIH architecture explicitly routes through that boundary.

---

# 13. BaaS Administration API

## API ID

`BOS-API-BAAS`

Responsibilities:

- Partner
- applications
- environments
- credentials metadata
- entitlement
- webhook configuration
- production promotion

Representative:

```text id="icat9"
POST /partners
GET  /partners/{partner_id}
POST /partners/{partner_id}/applications
POST /partner-applications/{id}/suspend
```

Secrets require specialized credential lifecycle handling.

---

# 14. IAM API

## API ID

`BOS-API-IAM`

Responsibilities:

- User metadata
- role assignment
- permission assignment
- scope
- service identity metadata
- access review

IAM API shall not expose raw authentication secrets.

---

# 15. Platform Administration API

## API ID

`BOS-API-ADMIN`

Responsibilities:

- Configuration registry
- version
- approval
- publication
- feature flags
- reference data
- business calendar

---

# 16. Audit API

## API ID

`BOS-API-AUDIT`

Responsibilities:

- Authorized audit search
- timeline reconstruction
- control evidence
- evidence export

Audit ingestion may use dedicated event interfaces rather than unrestricted general-purpose create endpoints.

---

# 17. Risk API

## API ID

`BOS-API-RISK`

Responsibilities:

- Alert retrieval
- disposition
- investigation
- operational risk event
- risk indicator context

---

# 18. Reconciliation API

## API ID

`BOS-API-RECON`

Responsibilities:

- Reconciliation definitions
- runs
- matching
- exception investigation
- manual resolution
- reports

Representative:

```text id="icat10"
POST /reconciliation-runs
GET  /reconciliation-runs/{id}
GET  /reconciliation-exceptions
POST /reconciliation-exceptions/{id}/resolve
```

---

# 19. Treasury API

## API ID

`BOS-API-TREASURY`

Responsibilities:

- Liquidity views
- settlement obligations
- funding positions
- counterparties
- limits
- alerts

Execution of external financial instructions shall use appropriate integration/core boundaries.

---

# 20. Card Services API

## API ID

`BOS-API-CARD`

Responsibilities:

- Card lifecycle
- freeze/unfreeze
- replacement
- limits
- customer controls
- card servicing

Sensitive card information shall be minimized.

---

# 21. Digital Channel API

## API ID

`BOS-API-CHANNEL`

Responsibilities:

- Channel configuration
- session/device context
- customer-facing orchestration
- transaction initiation abstraction

Digital channels shall not directly access CBA vendor APIs.

---

# 22. Reporting API

## API ID

`BOS-API-REPORT`

Responsibilities:

- Report catalog
- report generation
- report job status
- exports
- dashboard data

Large reports should use async operations.

---

# 23. Search API

## API ID

`BOS-API-SEARCH`

Responsibilities:

- Permission-aware search
- exact identifier search
- full-text search
- faceted search

Search responses remain derived state.

---

# 24. Scheduler API

## API ID

`BOS-API-SCHEDULER`

Responsibilities:

- Job definition
- schedule
- run history
- pause/resume
- manual execution

High-impact manual execution shall be permission-controlled.

---

# 25. Product Factory API

## API ID

`BOS-API-PRODUCT`

Responsibilities:

- Product definitions
- lifecycle
- CBA mapping
- eligibility
- workflow/document requirements
- publication

Product Factory does not become the authoritative financial calculation engine when that responsibility belongs to the CBA.

---

# 26. Pricing & Billing API

## API ID

`BOS-API-BILLING`

Responsibilities:

- TOVARYN pricing plans
- usage
- billing calculations
- partner statements
- adjustments

It shall remain separate from CBA-owned customer product pricing where that boundary applies.

---

# 27. Digital Identity API

## API ID

`BOS-API-DIGITAL-ID`

Responsibilities:

- Customer identity verification
- assurance
- provider requests
- reverification
- digital identity context

---

# 28. AI Gateway API

## API ID

`BOS-API-AI`

Responsibilities:

- Governed assistant requests
- model routing
- retrieval
- approved tool invocation
- AI audit context

It shall not expose unrestricted model/provider access to business modules.

---

# 29. Enterprise Data API

## API ID

`BOS-API-DATA`

Responsibilities may include:

- Curated dataset discovery
- governed analytical access
- lineage metadata
- quality metadata

Operational business commands shall not be executed through the data platform.

---

# 30. Observability API

Observability platform interfaces may expose:

- Service health
- summarized metrics
- incident context

Application modules shall not become dependent on the observability backend for primary business state.

---

# 31. Command Center API

## API ID

`BOS-API-CMD`

Responsibilities:

- Aggregated health
- operational summaries
- drill-down links
- freshness metadata

The Command Center shall consume authoritative module state rather than becoming a writable master system for those domains.

---

# 32. Service-to-Service Authorization

Each internal API shall define expected calling services and required permissions/scopes.

Network presence alone shall not grant access.

---

# 33. Internal API Gateway

TOVARYN may use:

- Internal gateway
- service mesh
- direct authenticated service discovery

depending on deployment.

Internal APIs remain governed regardless of routing technology.

---

# 34. Synchronous Dependency Review

The catalog shall help architecture identify dangerous chains such as:

```text id="icat11"
A → B → C → D → E
```

Critical user journeys should avoid unnecessarily deep synchronous dependencies.

---

# 35. API Dependency Registry

The catalog should eventually record:

```text id="icat12"
Consumer
→ Provider API
→ Operations Used
```

This supports:

- Impact analysis
- version migration
- service ownership
- incident response

---

# 36. Data Authority

Each API shall state whether returned information is:

- Authoritative
- Operational copy
- Derived
- Cached

where confusion could cause business risk.

---

# 37. Direct CBA Access Rule

The catalog shall not register direct UI or unrelated domain-to-CBA integrations as normal architecture.

Approved path:

```text id="icat13"
Domain
→ Integration Hub
→ CBA Adapter
→ Core Banking
```

---

# 38. Direct Database Access Rule

An API consumer shall not bypass a provider API by mutating the provider's database.

---

# 39. Internal Compatibility

The catalog shall identify current major API version.

Consumers shall reference documented versions rather than undocumented implementation routes.

---

# 40. OpenAPI Location

Every Active HTTP API entry should reference an authoritative OpenAPI contract.

Example conceptual:

```text id="icat14"
schemas/openapi/case/v1/openapi.yaml
```

---

# 41. Catalog Automation

The Developer Platform may eventually generate this catalog automatically from:

- OpenAPI metadata
- service registry
- deployment metadata
- ownership metadata

---

# 42. API Discovery

Developers shall be able to discover:

- Existing capabilities
- owners
- docs
- versions

before creating duplicate APIs.

---

# 43. Catalog Governance

New major internal APIs shall register:

- Domain
- owner
- purpose
- data authority
- version
- security
- contract location

before production readiness approval.

---

# 44. Catalog Acceptance Criteria

The Internal API Catalog is acceptable when:

1. Major TOVARYN domains have registered API boundaries.
2. Owners are identifiable.
3. CBA access remains mediated through the Integration Hub/adapters.
4. Cross-domain database mutation is prohibited.
5. Internal APIs still authenticate and authorize.
6. Data authority is clear.
7. Active HTTP APIs link to OpenAPI contracts.
8. API dependencies can be discovered.
9. Compatibility/version status is visible.
10. The catalog can evolve into machine-generated service discovery.
