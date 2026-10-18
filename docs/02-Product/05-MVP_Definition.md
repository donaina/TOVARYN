---
id: BOS-MVP-001
title: TOVARYN MVP Definition
version: 1.3.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN Product
last_updated: 2026-09-28
---

# TOVARYN MVP Definition

## Purpose

This document defines the minimum viable TOVARYN platform required to validate the core product thesis:

> A financial institution can introduce a modern operational layer above its existing Core Banking Application without replacing the CBA.

The MVP is deliberately narrower than the full TOVARYN vision.

MVP inclusion does not imply that advanced capabilities are unimportant. It establishes the smallest coherent enterprise platform that demonstrates the architecture and delivers operational value.

---

# MVP Objectives

The MVP shall prove that TOVARYN can:

1. Integrate with an existing CBA through an adapter.
2. Provide a unified staff operations interface.
3. Provide Customer 360.
4. Orchestrate operational workflows.
5. Implement maker-checker approval.
6. Track and audit operations.
7. Handle integration failures safely.
8. Provide configurable user access.
9. Expose a foundation for future modules.
10. Operate without owning the financial ledger.

---

# MVP Scope

## MVP-01 — Identity & Access Management

Required capabilities:

- User authentication
- User management
- Role management
- Permission enforcement
- Session management
- Machine identity support
- Audit of privilege changes

### Why MVP

Every other module depends on trusted identity and authorization.

---

## MVP-02 — Staff Operations Portal

Required capabilities:

- Navigation shell
- Dashboard
- Work queue
- Search
- Notifications
- User profile
- Operational request views
- Error handling

### Why MVP

The portal provides the staff-facing system of engagement.

---

## MVP-03 — Customer 360

Required capabilities:

- Customer search
- Customer profile
- Account overview
- Product overview
- Customer identifiers
- Basic document references
- Operational request history
- Source attribution

### Why MVP

Customer 360 provides immediate operational value while proving TOVARYN can aggregate CBA and TOVARYN data safely.

---

## MVP-04 — Core Banking Adapter Framework

Required capabilities:

- Canonical customer contract
- Canonical account contract
- Account enquiry
- Customer enquiry
- One institution-approved servicing or write operation for the pilot
- Adapter health
- Correlation
- Error normalization

Initial implementation may support one selected CBA.

The framework itself must not be architecturally limited to that CBA.

The selected operation must have a documented authoritative system, approval
rule, idempotency scope, timeout and unknown-outcome behavior, status enquiry,
and reconciliation procedure. A financial posting operation requires additional
financial-control evidence before it can be included in the pilot.

---

## MVP-05 — Workflow & Approvals

Required capabilities:

- Workflow definitions
- Sequential approval
- Maker-checker
- Task assignment
- Approval history
- Rejection
- SLA tracking
- Basic escalation

---

## MVP-06 — Operational Request Management

Required capabilities:

- Request creation
- Request status
- Workflow linkage
- Execution tracking
- Comments
- Evidence attachment
- Failure handling
- Unknown outcome state

---

## MVP-07 — Enterprise Integration Foundation

Required capabilities:

- API gateway integration
- Service-to-service communication standards
- External connector configuration
- Retry handling
- Dead-letter handling where asynchronous messaging is used
- Correlation IDs
- Integration logs
- Dependency health

Advanced visual integration tooling is not required for MVP.

---

## MVP-08 — Audit

Required capabilities:

- Authentication activity
- Authorization-sensitive activity
- Workflow actions
- Administrative changes
- Request execution
- Configuration changes
- Searchable audit interface

---

## MVP-09 — Configuration Management

Required capabilities:

- Environment configuration
- Module configuration
- Basic institution configuration
- Configuration validation
- Change audit
- Controlled activation for sensitive settings

---

## MVP-10 — Notification Foundation

Required capabilities:

- Central notification service
- Template management
- At least email or SMS provider integration
- Delivery status
- Notification history

---

## MVP-11 — Basic Reporting

Required capabilities:

- Operations dashboard
- Work queue metrics
- Request status metrics
- SLA metrics
- Basic audit reporting

---

# MVP Pilot Boundary

The [reference pilot](07-Reference_Pilot.md) uses a configurable bank profile,
a Fineract test instance with synthetic customers, a controlled staff group,
and a staff operating-day journey spanning customer/account discovery, controlled
client onboarding, a savings account application, maker-checker phone change,
case and exception handling, and daily oversight. The phone change is the first
thin control test, not the entire reference release. See the
[Expanded Reference MVP](08-Expanded_Reference_MVP.md) and
[Practical Engineering Backlog](../09-Implementation/15-Practical_Engineering_Backlog.md).
No real production institution has been selected. A real bank pilot must still
approve its own policies and deployment boundaries.

The MVP needs targeted reconciliation or status enquiry for its selected
operation. The full reconciliation platform remains outside MVP scope.

MVP delivery spans Roadmap Phases 1 and 2. The minimum adapter and safety
controls are required in Phase 1 before Phase 2 Customer 360 and servicing
flows depend on them. Phase 3 expands integration breadth and tooling.

The [Scope Traceability](06-Scope_Traceability.md) document maps each MVP
capability to the Master PRD, module ownership, roadmap phase, and evidence.

---

# MVP Exclusions

The following are intentionally excluded from the first MVP unless required by the pilot institution:

- Full Treasury Platform
- Full CRM sales pipeline
- Advanced BaaS partner portal
- Card lifecycle management
- Fraud engine
- Full reconciliation suite
- Enterprise AI Banking Platform
- Advanced Document AI
- Campaign management
- Agency banking
- ATM management
- POS management
- Full developer portal
- Integration marketplace
- Product Factory
- Enterprise scheduler
- White-label platform
- Advanced executive analytics

Their architectural boundaries may still be considered during MVP design.

---

# MVP Reference Journey

A representative MVP flow should be demonstrable end-to-end:

```text
User Authenticates
      ↓
Search Customer
      ↓
Open Customer 360
      ↓
Initiate Service Request
      ↓
Workflow Created
      ↓
Maker Submits
      ↓
Checker Approves
      ↓
TOVARYN Calls CBA Adapter
      ↓
CBA Processes Request
      ↓
TOVARYN Records Outcome
      ↓
Audit Trail Created
      ↓
Customer Notification
```

---

# MVP Success Criteria

The MVP is successful when:

- A real CBA can be integrated without direct CBA coupling in the staff portal.
- Authorized staff can search and service customers.
- A controlled request can move through maker-checker.
- A downstream operation can be executed and traced.
- Failed and ambiguous operations are safely distinguishable.
- An ambiguous CBA write is resolved through enquiry or reconciliation without
  blind replay or an unsupported claim of failure.
- Audit evidence can reconstruct the workflow.
- Role restrictions are enforced server-side.
- Operational health can be monitored.
- The architecture can support a second CBA adapter without redesigning the entire platform.
- The selected pilot operation, its CBA contract, responsible owners, and
  financial-control classification have been approved before production use.

---

# MVP Non-Functional Minimums

Before production pilot:

- Authentication and authorization must be production-ready.
- Critical activity must be auditable.
- Sensitive traffic must be encrypted.
- Secrets must be externally managed.
- Backup must exist for TOVARYN-owned persistent data.
- Critical services must expose health metrics.
- Failure handling must be tested.
- Operational runbooks must exist.
- Critical workflows must have automated tests.
- Known security-critical defects must be resolved.

---

# Pilot Definition

A pilot institution should begin with:

- Limited staff group
- Defined operational use cases
- One CBA adapter
- Controlled customer population where practical
- Clearly defined support team
- Measurable baseline metrics

Pilot success shall be evaluated before broader rollout.

For the reference pilot, the institution above is simulated. Commercial banks
and microfinance banks are the first target segments, and the Fineract adapter
is one implementation of TOVARYN's vendor-neutral integration boundary.

---

# MVP Acceptance Criteria

The MVP definition is complete when:

- Every MVP capability has a corresponding Module PRD.
- Dependencies are identified.
- Pilot use cases are traceable to requirements.
- Out-of-scope capabilities remain explicitly deferred.
- Production readiness criteria are agreed before launch.
