---
id: BOS-ROADMAP-001
title: TOVARYN Product Roadmap
version: 1.1.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN Product
last_updated: 2026-09-27
---

# TOVARYN Product Roadmap

## Purpose

This roadmap defines the staged evolution of TOVARYN from initial platform foundation to a broader enterprise Banking Operating Platform.

The roadmap is capability-based rather than tied to arbitrary calendar promises.

Release timing shall depend on:

- Engineering capacity
- Pilot feedback
- Regulatory requirements
- Institutional priorities
- Integration complexity
- Security readiness

---

# Roadmap Principles

TOVARYN roadmap decisions shall prioritize:

1. Foundational platform capabilities before advanced features.
2. Shared services before duplicate module-specific implementations.
3. Operational safety before feature breadth.
4. API and integration consistency.
5. Reusable configuration over hardcoded institution logic.
6. Architecture that does not prevent later enterprise-scale expansion.

---

# Phase 0 — Product & Architecture Foundation

## Objective

Establish the minimum product, architecture, engineering, and governance foundation required to build TOVARYN safely.

## Deliverables

- Master PRD
- Capability model
- Personas
- User journeys
- MVP definition
- Initial architecture specification
- Engineering standards
- API standards
- Event standards
- Security baseline
- Data classification
- ADR process
- Repository standards
- CI/CD foundation
- Environment strategy

## Exit Criteria

Phase 0 is complete when:

- MVP boundaries are approved.
- Architecture responsibilities are explicit.
- CBA ownership boundaries are agreed.
- ADRs that block the selected MVP pilot path are accepted; later capability
  decisions may remain proposed.
- Initial service boundaries are defined.
- Security baseline exists.
- Engineering can begin without major product ambiguity.

---

# Phase 1 — TOVARYN Core Platform

## Objective

Create the shared runtime and administrative foundation consumed by all TOVARYN modules.

## Capabilities

### Identity & Access

- Authentication
- User management
- Role management
- Permission model
- Machine identities
- Session controls

### Administration

- Institution configuration
- Environment configuration
- Feature management
- Platform settings
- User administration

### Audit

- Central audit capability
- Search
- Administrative audit
- Workflow audit
- Export

### Notification Foundation

- Templates
- Delivery orchestration
- Provider abstraction
- Delivery status

### Observability Foundation

- Structured logging
- Metrics
- Health endpoints
- Correlation
- Distributed tracing foundation

### Minimum CBA Integration Foundation

- Governed adapter boundary for one selected CBA
- Canonical customer and account enquiry contracts
- Correlation, error normalization, dependency health, and contract tests
- Idempotency, status enquiry, and unknown-outcome handling for the selected
  pilot servicing/write operation

This is the integration needed for Phase 2. It does not include the full
Enterprise Integration Hub work listed in Phase 3.

### Shared UI Platform

- Navigation
- Design system
- Authentication shell
- Dashboard framework
- Search framework
- Notification center
- Error model

---

# Phase 2 — Operations & Customer Foundation

## Objective

Deliver meaningful staff operational capability above the CBA.

## Capabilities

### Customer 360

- Customer search
- Unified customer profile
- Account overview
- Product overview
- Customer identifiers
- Operational history

### Operations Portal

- Work queues
- Request management
- Task assignment
- Exception views
- Operational dashboards

### Workflow & Approvals

- Workflow definitions
- Maker-checker
- Multi-level approval
- SLA monitoring
- Escalation
- Delegation foundation

### Basic Case Management

- Cases
- Comments
- Assignment
- Status
- Supporting evidence

---

# Phase 3 — Enterprise Integration Hub

## Objective

Expand the minimum CBA integration foundation into a reusable enterprise
integration capability for additional systems, operations, and partners.

## Capabilities

- API gateway integration
- Additional Core Banking adapters and operations beyond the pilot contract
- Connector registry
- Data transformations
- Canonical Banking Data Model
- Retry management
- Dead-letter processing
- Integration monitoring
- Contract testing
- Integration sandbox
- End-to-end execution timeline
- Certificates
- Secrets integration
- Version management

## Strategic Outcome

Business modules shall no longer require custom direct integration with each external system.

Phase 2 shall not bypass the Phase 1 adapter boundary while waiting for these
broader Phase 3 capabilities.

---

# Phase 4 — Document & Content Platform

## Objective

Provide enterprise-grade document lifecycle capabilities.

## Capabilities

- Document library
- Metadata
- Versioning
- Customer document association
- Workflow document association
- Secure access
- Retention
- Search
- Templates
- Expiry tracking
- Approval packages
- Archive

## Later Enhancements

- OCR
- Digital signatures
- AI extraction
- Smart classification
- AI redaction
- Knowledge graph relationships

---

# Phase 5 — CRM & Customer Service

## Objective

Expand Customer 360 into a complete operational CRM.

## Capabilities

- Interaction timeline
- Customer notes
- Leads
- Opportunities
- Relationship manager workspace
- Appointments
- Complaints
- Service requests
- Customer segments
- Surveys
- Retention workflows
- Collections CRM

## Advanced Capabilities

- Customer Health Score
- Next Best Action
- Journey mapping
- AI Relationship Assistant

---

# Phase 6 — Banking-as-a-Service

## Objective

Allow institutions to safely expose banking capabilities to external organizations.

## Capabilities

- Partner lifecycle
- Partner portal
- OAuth clients
- API credentials
- Product entitlements
- Rate limits
- Usage analytics
- Webhook subscriptions
- Webhook retry
- Webhook replay
- Sandbox
- Partner support tools

---

# Phase 7 — Reconciliation & Settlement

## Objective

Create a dedicated operational control platform for comparing TOVARYN, CBA, payment-network, and partner records.

## Capabilities

- Reconciliation rules
- Automated matching
- Exception queues
- Settlement reporting
- Break investigation
- Manual matching
- Adjustment workflows
- Reconciliation dashboards
- Historical evidence

---

# Phase 8 — Reporting & Enterprise Data

## Objective

Create a scalable reporting and analytics foundation.

## Capabilities

- Operational reporting
- Scheduled reports
- KPI dashboards
- Executive dashboards
- Semantic metric definitions
- Data warehouse / analytical store integration
- Historical trends
- Self-service reporting
- Export governance

---

# Phase 9 — Digital Channels Platform

## Objective

Provide reusable backend capabilities supporting multiple customer-facing channels.

## Channels

- Mobile Banking
- Internet Banking
- USSD
- Agency Banking
- ATM
- POS
- Contact Center
- QR
- Digital Wallet

## Shared Capabilities

- Authentication orchestration
- Device management
- Session management
- Limits
- Channel configuration
- Transaction orchestration
- Channel analytics
- Support tooling

## Principle

Channels shall consume reusable TOVARYN services rather than embedding duplicated banking logic independently.

---

# Phase 10 — Card Services

## Objective

Provide operational card lifecycle capabilities.

## Capabilities

- Card enquiry
- Card issuance orchestration
- Activation
- PIN-related servicing
- Freeze / unfreeze
- Replacement
- Virtual cards
- Card limits
- Card controls
- Dispute support
- Card operational analytics

Card processing ownership remains with the institution's approved processor or CBA where applicable.

---

# Phase 11 — Treasury Platform

## Objective

Provide treasury operational visibility and controlled workflows.

## Capabilities

- Liquidity dashboards
- Position monitoring
- Settlement obligations
- Treasury approvals
- Treasury alerts
- Counterparty information
- Historical analytics

Exact financial execution boundaries shall be defined with the institution's treasury architecture.

---

# Phase 12 — Financial Crime & Risk

## Objective

Provide shared controls for fraud, financial crime, and operational risk processes.

Potential capabilities include:

- Fraud alert management
- Risk rules
- Case investigation
- Watchlist integration
- Behavioral signals
- Threshold monitoring
- Escalation
- Control dashboards

This roadmap phase does not imply that TOVARYN automatically replaces specialist AML or fraud products.

---

# Phase 13 — Enterprise AI Banking Platform

## Objective

Introduce governed AI across TOVARYN.

## Capabilities

- AI assistant
- Enterprise knowledge retrieval
- Document intelligence
- Customer intelligence
- Risk intelligence
- Operations assistant
- Developer assistant
- Executive assistant
- Prompt management
- Model management
- AI audit
- AI monitoring
- Human-in-the-loop workflows

## Guardrails

AI shall:

- Respect user authorization.
- Preserve source attribution where required.
- Never become the authoritative source for banking records.
- Not independently bypass controlled approval requirements.

---

# Phase 14 — Product Factory

## Objective

Allow institutions to configure more banking experiences without requiring bespoke software releases.

Potential capabilities:

- Product templates
- Fees and charges
- Eligibility
- Workflow association
- Channel availability
- Limits
- Partner availability
- Configuration lifecycle

Financial product accounting remains owned by the appropriate CBA or product engine unless explicitly moved under a future architecture decision.

---

# Phase 15 — Platform Ecosystem

## Objective

Transform TOVARYN into an extensible banking platform ecosystem.

Potential capabilities include:

- Integration marketplace
- Internal app store
- Developer platform
- White-label platform
- Extension framework
- SDKs
- Partner developer portal
- Testing platform
- Enterprise scheduler

---

# Roadmap Dependencies

The roadmap is intentionally ordered around dependencies.

Example:

```text
Identity
   ↓
Core Platform
   ↓
Operations / Workflow
   ↓
Integration Hub
   ↓
CRM / BaaS / Documents
   ↓
Data / Digital Channels
   ↓
AI / Product Factory / Ecosystem
```

A later-phase module may be delivered earlier where business priority demands it, provided its required foundational dependencies are available.

---

# Roadmap Prioritization Model

Candidates should be evaluated using:

- Customer value
- Operational risk reduction
- Revenue potential
- Regulatory importance
- Strategic differentiation
- Technical dependency
- Implementation complexity
- Platform reuse potential

The scoring model itself shall remain a planning tool and does not override executive or governance decisions.

---

# Roadmap Change Control

Material roadmap changes should document:

- Capability affected
- Reason
- Business impact
- Technical impact
- Dependency impact
- Scope moved in or out
- Decision owner

---

# Roadmap Acceptance Criteria

This roadmap is complete when:

- MVP capabilities map to early roadmap phases.
- Major TOVARYN capabilities have a logical delivery stage.
- Shared platform dependencies precede dependent modules where practical.
- Future capabilities remain distinguishable from committed MVP scope.
- The roadmap can evolve without changing the TOVARYN product vision.

## Engineering release train

The [Full Platform Build Program](../09-Implementation/17-Full_Platform_Build_Program.md) expands Phases 0–15 into gated W0–W15 releases. The [Module Engineering Catalog](../09-Implementation/18-Module_Engineering_Catalog.md) covers every module PRD and requires a reviewed contract pack for each release slice.
