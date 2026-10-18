---
id: BOS-ARCH-LOG-001
title: Logical Architecture
version: 1.0.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN System Context
last_updated: 2026-09-21
---

# TOVARYN Logical Architecture

## 1. Purpose

This document decomposes TOVARYN into logical architectural layers and capability groups.

Logical architecture defines responsibility boundaries without committing to one physical deployment model or one-to-one microservice mapping.

A logical component may ultimately be implemented as:

- Independent service
- Shared service
- Module within a deployable application
- Managed infrastructure component
- External platform integration

---

# 2. Architecture Goals

The logical architecture shall optimize for:

- Clear domain ownership
- Controlled coupling
- Vendor neutrality
- Security
- Auditability
- Operational resilience
- Independent evolution
- Reuse of shared services
- Integration isolation
- Scalability

---

# 3. Logical Layers

TOVARYN is organized into the following logical layers:

```text
┌──────────────────────────────────────────────┐
│              Experience Layer                │
├──────────────────────────────────────────────┤
│            Business Capability Layer         │
├──────────────────────────────────────────────┤
│             Shared Services Layer            │
├──────────────────────────────────────────────┤
│          Integration & Messaging Layer       │
├──────────────────────────────────────────────┤
│          Data & Intelligence Layer           │
├──────────────────────────────────────────────┤
│       Platform, Security & Operations        │
└──────────────────────────────────────────────┘
                       │
                       ▼
              External Systems
```

---

# 4. Experience Layer

The Experience Layer contains user-facing and consumer-facing interfaces.

Potential components:

- Staff Portal
- Partner Portal
- Developer Portal
- Mobile Backend
- Internet Banking Backend
- Administrative Console
- Command Center

The Experience Layer shall avoid embedding authoritative financial logic.

---

# 5. Business Capability Layer

This layer owns TOVARYN business behavior.

Logical domains include:

- Customer / CRM
- Operations
- Workflow
- Cases
- BaaS
- Documents
- Reconciliation
- Treasury
- Risk
- Cards
- Product Factory
- Pricing & Billing

Each logical domain owns its business rules and state.

---

# 6. Shared Services Layer

Shared capabilities used by multiple modules include:

- IAM
- Notifications
- Search
- Scheduler
- Audit
- Configuration
- Document services where treated as platform-wide
- Reporting interfaces

Shared services shall avoid becoming uncontrolled dumping grounds for unrelated logic.

---

# 7. Integration & Messaging Layer

This layer isolates TOVARYN from external-system specifics.

Components may include:

- API Gateway
- Enterprise Integration Hub
- CBA Adapters
- Connector Runtime
- Event Bus
- Message Broker
- Webhook Service
- Transformation Engine
- Retry/DLQ Infrastructure

---

# 8. Data & Intelligence Layer

Potential components:

- Enterprise Data Platform
- Analytical Store
- Search Indexes
- AI Platform
- Knowledge Retrieval
- Reporting Models

This layer consumes governed domain data.

It shall not bypass domain ownership merely for convenience.

---

# 9. Platform, Security & Operations Layer

Potential components:

- Configuration Platform
- Security Platform
- Observability
- Developer Platform
- Testing Platform
- DevOps Platform
- Business Continuity
- Service Catalog
- Command Center

---

# 10. Logical Request Flow

A typical staff operation may follow:

```text
Staff Portal
    ↓
Business API
    ↓
Operations Domain
    ↓
Workflow
    ↓
Integration Hub
    ↓
CBA Adapter
    ↓
Core Banking Application
```

Supporting services may participate asynchronously:

```text
Operations Domain
    ├──→ Audit
    ├──→ Event Bus
    ├──→ Notification
    └──→ Analytics
```

---

# 11. Customer Digital Transaction Flow

```text
Mobile / Web Channel
       ↓
Digital Channel API
       ↓
Authentication / Risk Controls
       ↓
Transaction Orchestration
       ↓
Enterprise Integration Hub
       ↓
CBA / Payment Network
       ↓
Result Normalization
       ↓
Customer Channel
```

Supporting events may trigger:

- Notification
- Analytics
- Audit
- Reconciliation
- Risk monitoring

---

# 12. Partner API Flow

```text
Partner Application
       ↓
API Gateway
       ↓
Partner Authentication
       ↓
BaaS Entitlement
       ↓
TOVARYN Business Service
       ↓
Integration Hub
       ↓
CBA / External Provider
```

---

# 13. Data Ownership Principle

Each logical domain shall own its business state.

Examples:

```text
Workflow → workflow instances
CRM → CRM notes/opportunities
BaaS → partner configuration
Cases → case state
ECM → document metadata
Reconciliation → reconciliation state
```

Domains shall not use another domain's persistence layer as a substitute for an API or event contract.

---

# 14. Shared Database Restriction

A shared physical database may exist in some deployment models, especially early releases.

However:

> Logical data ownership must remain explicit even when physical infrastructure is shared.

Direct table coupling between domains shall be avoided.

---

# 15. Canonical Model Boundary

Canonical banking models belong at integration and cross-domain contract boundaries.

A canonical model shall not become a giant enterprise object containing every field every subsystem may ever expose.

Canonical models should represent stable concepts required by consumers.

---

# 16. Event Boundary

Domain events represent meaningful state changes.

Examples:

- `customer.service-request.created`
- `workflow.approved`
- `partner.activated`
- `document.verified`

Events are not substitutes for querying the current authoritative domain state when exact current state is required.

---

# 17. Orchestration vs Choreography

TOVARYN may use both patterns.

## Orchestration

Suitable when:

- Sequence is controlled
- Business state must be explicit
- Workflow requires visibility

## Choreography

Suitable when:

- Independent consumers react to a domain event
- Producer should not know every downstream consumer

Complex critical processes shall not be fragmented across invisible event chains without adequate traceability.

---

# 18. Cross-Cutting Concerns

The following concerns apply across logical components:

- Authentication
- Authorization
- Audit
- Correlation
- Logging
- Metrics
- Tracing
- Configuration
- Error handling
- Data classification
- Resilience

These shall use shared patterns rather than module-specific reinvention.

---

# 19. Logical Error Model

TOVARYN shall distinguish:

```text
Validation Error
Authentication Error
Authorization Error
Business Rejection
Dependency Failure
Timeout
Unknown Outcome
Internal Error
```

An ambiguous financial outcome shall not be collapsed into a generic failure.

---

# 20. Logical Consistency Model

TOVARYN shall not assume distributed ACID transactions across independent systems.

Cross-system consistency may require:

- Idempotency
- Events
- Status enquiry
- Compensation
- Reconciliation
- Saga-style orchestration

---

# 21. Logical Scalability

High-volume logical capabilities should be separable from low-volume administrative capabilities.

Examples:

- API traffic
- Webhooks
- Notifications
- Search
- Event processing
- Reporting

shall be capable of independent scaling where the implementation requires it.

---

# 22. Logical Security Zones

A conceptual zoning model may include:

```text
External Zone
   ↓
Edge / API Zone
   ↓
Application Zone
   ↓
Integration Zone
   ↓
Data Zone
   ↓
Management / Security Zone
```

Physical network implementation is defined in Deployment and Security Architecture.

---

# 23. Logical Architecture Constraints

The architecture shall avoid:

- UI-to-CBA direct coupling
- Shared credentials
- Unbounded retries
- Hidden financial posting
- Cross-domain database ownership
- Module-specific duplicate IAM
- Module-specific duplicate notification engines
- Uncontrolled direct external integration

---

# 24. Evolution Strategy

TOVARYN may begin with fewer deployable components than logical domains.

For example:

```text
Logical domains: 15
Initial deployable services: fewer
```

This is acceptable if:

- Domain boundaries remain clear.
- Internal interfaces preserve separation.
- Future extraction remains feasible.
- Shared code does not create uncontrolled coupling.

---

# 25. Logical Architecture Acceptance Criteria

This architecture is acceptable when:

1. Business domains have clear ownership.
2. Shared services have narrow responsibilities.
3. External integration is isolated.
4. Data ownership is explicit.
5. Cross-domain interaction uses contracts.
6. Asynchronous patterns remain traceable.
7. Financial ambiguity is handled explicitly.
8. Logical boundaries can survive future physical decomposition.
9. Shared infrastructure does not erase domain boundaries.
10. Lower-level service architecture can map cleanly to this model.
