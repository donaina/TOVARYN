---
id: BOS-IMPL-STRAT-001
title: Implementation Strategy
version: 1.0.0
status: Draft
owner: Engineering & Platform Architecture
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Implementation Strategy

## 1. Purpose

This document defines the recommended strategy for implementing TOVARYN incrementally while preserving enterprise architecture boundaries.

It addresses:

- Delivery sequencing
- platform foundations
- service implementation
- integration sequencing
- migration from specifications to executable software
- incremental release
- technical-risk management

It does not prescribe an unapproved programming language, cloud provider, database, or deployment platform.

---

# 2. Implementation Objective

TOVARYN should be implemented as an incrementally deployable banking platform rather than as one large all-at-once program.

The strategy is:

```text id="implstrat1"
Foundation
→ Core Platform
→ Operational MVP
→ Integration Expansion
→ Advanced Banking Capabilities
→ Ecosystem
```

---

# 3. Strategic Rule

> Build the control plane and safety foundations before rapidly expanding business modules.

TOVARYN should not build dozens of modules on inconsistent:

- Identity
- audit
- configuration
- event
- integration
- observability

foundations.

---

# 4. Phase 0 — Architecture Decisions

Before production implementation, resolve critical ADRs required by the initial scope.

Priority decisions include:

1. Initial deployment model.
2. transactional database.
3. event broker.
4. API gateway.
5. identity-provider strategy.
6. multi-tenancy model.
7. CBA adapter boundary.
8. cache responsibility.
9. object storage.
10. observability stack.

Not every future technology decision must be resolved before development begins.

---

# 5. Phase 1 — Engineering Foundation

Establish:

```text id="implstrat2"
Repository Structure
CI
Code Quality
Dependency Management
Artifact Registry
Development Environment
Configuration Framework
Secrets Integration
Base Service Template
Base Frontend Template
```

---

# 6. Service Template

A standard backend service template should include:

- Application bootstrap
- configuration
- structured logging
- correlation
- health endpoints
- error model
- authentication integration
- authorization hooks
- metrics
- tracing
- test structure
- containerization

where applicable.

---

# 7. Frontend Foundation

Establish:

- Application shell
- authentication
- authorization-aware routing
- design-system integration
- navigation
- error handling
- telemetry
- API client
- accessibility baseline

---

# 8. Database Foundation

Establish:

- Migration framework
- schema naming
- identifier strategy
- tenant conventions
- audit conventions
- migration CI

before uncontrolled schema growth.

---

# 9. Event Foundation

If event-driven architecture is part of the approved initial deployment, establish:

- Event envelope
- schema conventions
- publisher library
- consumer library
- outbox pattern
- idempotent-consumer pattern
- dead-letter handling

---

# 10. API Foundation

Establish:

- API conventions
- authentication
- authorization
- standard errors
- request IDs
- idempotency
- pagination
- OpenAPI generation/validation

---

# 11. Phase 2 — Platform Control Plane

Implement foundational shared capabilities before broad module expansion.

Priority capabilities:

```text id="implstrat3"
IAM
Platform Administration
Configuration
Audit
Notification Foundation
Workflow Foundation
Integration Hub Foundation
```

---

# 12. IAM First

IAM is required early because later modules depend on:

- Users
- roles
- permissions
- service identities
- tenant context

---

# 13. Audit Early

Audit should not be added after the platform is already operating.

Foundational audit capability should exist before high-risk operational actions are enabled.

---

# 14. Configuration Early

TOVARYN should avoid accumulating hardcoded:

- Product behavior
- workflow rules
- endpoints
- tenant values

during early development.

---

# 15. Workflow Foundation

Maker-checker and approval capabilities should exist before modules independently implement incompatible approval logic.

---

# 16. Integration Foundation

Establish EIH and adapter conventions before individual modules create direct provider integrations.

---

# 17. Phase 3 — Initial CBA Adapter

Implement one reference CBA adapter against the initial deployment target.

This is an implementation instance, not a permanent architectural dependency on that CBA vendor.

---

# 18. Adapter Contract

The initial adapter should validate the generic TOVARYN CBA integration model.

Potential capability categories:

```text id="implstrat4"
Customer Lookup
Account Lookup
Balance
Transaction History
Financial Command
Financial Command Status
Product Data
```

Only capabilities supported by the target CBA should be implemented.

---

# 19. No Fake Normalization

If different CBAs have materially different semantics, TOVARYN shall not hide those differences through misleading abstractions.

The canonical model should normalize what is genuinely common.

---

# 20. Simulator

A CBA simulator should be considered for:

- Development
- automated tests
- failure simulation
- timeout simulation
- unknown-outcome testing

---

# 21. Phase 4 — Staff Portal Foundation

Implement:

- Portal shell
- navigation
- role-aware home
- global search foundation
- common data grids
- forms
- timelines
- approval UX
- error/status UX

---

# 22. Phase 5 — Customer 360

Customer 360 is an early high-value capability because it validates:

- CBA reads
- CRM data
- permissions
- search
- document associations
- operational context

---

# 23. Customer Authority

During implementation, explicitly map each customer attribute to its authoritative source.

Do not assume the TOVARYN CRM database automatically becomes customer master data.

---

# 24. Phase 6 — Operations Requests

Implement controlled operations workflows such as:

```text id="implstrat5"
Request Creation
→ Validation
→ Approval
→ Execution
→ External Confirmation
→ Completion
```

This phase validates end-to-end orchestration.

---

# 25. First Financial Workflow

The first financially material workflow should deliberately test:

- Idempotency
- timeout
- duplicate request
- approval
- CBA integration
- unknown outcome
- reconciliation
- audit

before similar patterns are copied broadly.

---

# 26. Phase 7 — Case Management

Implement Case & Complaint Management to provide a durable operational exception/support model.

---

# 27. Phase 8 — Document Management

Implement document storage and association based on the approved object-storage architecture.

Avoid storing large binary documents directly in transactional tables unless an explicit design justifies it.

---

# 28. Phase 9 — Reporting Foundation

Introduce operational reporting using controlled read models or analytical stores rather than allowing uncontrolled heavy reporting against transactional databases.

---

# 29. Phase 10 — Reconciliation

Reconciliation should follow stable transaction/integration flows.

It should support:

- Source ingestion
- matching
- exceptions
- resolution
- evidence

---

# 30. Reconciliation as Safety Control

Reconciliation is not merely a reporting feature.

It is part of financial correctness and recovery.

---

# 31. Phase 11 — BaaS

Once internal API and integration contracts are stable, expose governed partner capabilities.

Implement:

- Partner management
- applications
- environments
- credentials
- entitlements
- partner API gateway policy
- webhooks
- sandbox

---

# 32. Partner APIs

Partner APIs should not simply expose internal service endpoints publicly.

They require:

- Stable contracts
- stronger compatibility
- security controls
- rate limits
- documentation
- lifecycle management

---

# 33. Phase 12 — Digital Channels

Customer channels should reuse stable TOVARYN APIs/orchestration rather than creating a second banking backend.

---

# 34. Phase 13 — Advanced Banking Operations

Expand into:

- Treasury
- card services
- advanced risk
- product factory
- pricing/billing
- advanced analytics

according to business priority.

---

# 35. Phase 14 — Enterprise Data & AI

Advanced data/AI capabilities should follow establishment of:

- Data governance
- reliable operational data
- classification
- access control
- observability

---

# 36. AI Dependency Rule

Critical banking execution shall not depend on a nonessential AI capability being available.

---

# 37. Phase 15 — Marketplace and White Label

Ecosystem capabilities such as:

- Marketplace
- internal app store
- advanced white-labeling

should build on stable platform contracts.

---

# 38. Vertical Slices

Within each phase, prefer complete vertical slices.

Example:

```text id="implstrat6"
Requirement
→ UX
→ API
→ Service
→ Database
→ Integration
→ Audit
→ Observability
→ Tests
→ Deployment
```

---

# 39. Avoid Horizontal-Only Delivery

Do not spend long periods building every database table, then every API, then every UI before validating a usable end-to-end workflow.

---

# 40. Walking Skeleton

An early walking skeleton should prove:

```text id="implstrat7"
Staff Sign-In
→ Authorized UI
→ API Gateway
→ Domain Service
→ Database
→ Integration Adapter
→ Audit
→ Telemetry
```

before scaling the architecture.

---

# 41. Implementation Backlog

Engineering backlog items should reference:

- Product requirement
- module requirement
- architecture decision
- API/event contract
- UX specification
- acceptance tests

where applicable.

---

# 42. Definition of Ready

A high-risk implementation item should not enter development without sufficient clarity on:

- Requirement
- authority/source of truth
- authorization
- state model
- failure semantics
- audit
- integration behavior
- acceptance criteria

---

# 43. Definition of Done

Applicable completion criteria include:

```text id="implstrat8"
Code Complete
Tests Passing
Security Checks Passing
Contracts Updated
Migrations Validated
Observability Added
Documentation Updated
Deployment Tested
Recovery Defined
```

---

# 44. Feature Flags

Use feature flags for:

- Incremental rollout
- tenant enablement
- controlled experiments
- operational kill switches where appropriate

Do not use feature flags to permanently replace proper product configuration.

---

# 45. Pilot Deployment

A limited pilot can validate:

- Operational workflows
- infrastructure
- integration reliability
- observability
- support model

before broad rollout.

---

# 46. Pilot Scope

Pilot scope should be deliberately constrained.

Example dimensions:

- Selected branch
- selected internal users
- selected product
- selected transaction type

The exact scope is a deployment decision.

---

# 47. Shadow Mode

Selected capabilities may initially operate in shadow/read-only mode.

Example:

```text id="implstrat9"
TOVARYN reads transaction data
→ Calculates reconciliation
→ Does not automatically resolve/post
```

until confidence is established.

---

# 48. Parallel Run

For high-risk migrations, TOVARYN may run alongside existing processes for a defined period.

Parallel run should have:

- comparison criteria
- discrepancy handling
- exit criteria

---

# 49. Cutover

Cutover plans should define:

- Scope
- prerequisites
- migration
- freeze requirements if any
- validation
- rollback
- communication
- ownership

---

# 50. Legacy Integration

Existing banking processes should not be replaced merely for architectural purity.

Integration and migration should prioritize operational safety.

---

# 51. Strangler Pattern

Where TOVARYN progressively replaces an existing operational portal, a strangler-style approach may be used:

```text id="implstrat10"
Legacy Function
→ TOVARYN Replacement
→ Controlled Migration
→ Legacy Function Retired
```

---

# 52. Data Migration

Data migration shall identify:

- Source
- authority
- mapping
- transformation
- validation
- reconciliation
- rollback/recovery

---

# 53. No Unverified Migration

Record counts alone do not prove migration correctness.

Validation should include business-level reconciliation.

---

# 54. Security Implementation

Security controls should be implemented as platform capabilities rather than repeated inconsistently in every module.

---

# 55. Observability Implementation

Telemetry should be added during development, not after production incidents.

---

# 56. Operational Readiness

Before production, each service should define:

- Owner
- SLO/operational expectations
- dashboards
- alerts
- runbook
- backup/recovery needs
- escalation

---

# 57. Performance Baseline

Performance should be measured before production.

Use realistic:

- Data volumes
- concurrency
- integration latency
- tenant distribution

---

# 58. Failure Testing

Critical flows should test:

- CBA unavailable
- timeout
- broker unavailable
- database failure
- duplicate event
- cache loss
- provider slow response
- malformed response

according to architecture.

---

# 59. Financial Failure Testing

Financial workflows shall specifically test:

```text id="implstrat11"
Request Sent
External Processing Occurs
Response Lost
```

because this is a primary source of unknown outcome.

---

# 60. Deployment Frequency

TOVARYN should enable frequent controlled releases.

Frequency itself is not a success metric if release safety deteriorates.

---

# 61. Module Independence

Modules should be deployable independently where the selected architecture supports it.

Shared deployment does not permit uncontrolled coupling.

---

# 62. Technology Introduction

New infrastructure technologies require justification.

Avoid introducing a new database/broker/framework simply because one module prefers it.

---

# 63. Platform Standardization

Prefer a small number of well-operated platform technologies over unnecessary infrastructure diversity.

---

# 64. Exceptions

A module may deviate from platform defaults where there is a documented technical reason and appropriate architecture review.

---

# 65. Documentation During Implementation

Documentation updates should be part of implementation work rather than a final project-cleanup phase.

---

# 66. Implementation Success Criteria

Implementation strategy succeeds when:

1. TOVARYN can deliver usable capabilities incrementally.
2. foundational security/audit/configuration/integration patterns precede uncontrolled module growth.
3. the initial CBA integration validates a vendor-neutral adapter model.
4. financially material workflows are proven against failure scenarios.
5. teams deliver vertical slices.
6. production deployment is automated and observable.
7. migrations and cutovers include reconciliation.
8. advanced modules build on stable platform contracts.
9. critical banking functionality remains independent of optional AI.
10. architecture documentation and executable implementation remain aligned.
