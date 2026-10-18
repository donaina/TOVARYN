---
id: BOS-ARCH-CTX-001
title: System Context Architecture
version: 1.0.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Architecture
last_updated: 2026-09-21
---

# TOVARYN System Context Architecture

## 1. Purpose

This document defines TOVARYN at the highest system boundary.

It identifies:

- What TOVARYN is
- What TOVARYN is not
- Who interacts with TOVARYN
- Which external systems TOVARYN depends on
- Where authoritative ownership resides
- Which trust boundaries exist
- How TOVARYN fits within a financial institution's wider technology estate

This document intentionally avoids low-level implementation detail.

---

# 2. Architectural Position

TOVARYN is an enterprise banking operating platform positioned between users, customer channels, partners, enterprise systems, and one or more authoritative financial systems.

The primary architectural principle is:

> The Core Banking Application remains the System of Record for the financial domains it owns. TOVARYN acts as the System of Engagement, Orchestration, Integration, and Intelligence around that core.

---

# 3. High-Level Context

```text
                           ┌──────────────────────┐
                           │   Bank Staff Users   │
                           │ Ops / CRM / Risk /   │
                           │ Treasury / Admin     │
                           └──────────┬───────────┘
                                      │
                                      ▼
┌──────────────┐            ┌──────────────────────┐            ┌──────────────┐
│  Customers   │───────────▶│                      │◀───────────│   Partners   │
│ Mobile/Web   │            │       TOVARYN         │            │ BaaS / APIs  │
└──────────────┘            │                      │            └──────────────┘
                            │ Operating Platform   │
┌──────────────┐            │                      │            ┌──────────────┐
│ Auditors /   │───────────▶│                      │◀───────────│ Administrators│
│ Compliance   │            └──────────┬───────────┘            └──────────────┘
                                      │
                     ┌────────────────┼────────────────┐
                     │                │                │
                     ▼                ▼                ▼
             ┌────────────┐   ┌──────────────┐  ┌──────────────┐
             │ Core       │   │ External     │  │ Enterprise   │
             │ Banking    │   │ Providers    │  │ Systems      │
             │ Application│   │ Payments/KYC │  │ ERP/SIEM/etc │
             └────────────┘   └──────────────┘  └──────────────┘
```

---

# 4. System Boundary

TOVARYN includes the operational and platform capabilities defined in TOVARYN module specifications.

Examples include:

- Operations Portal
- CRM & Customer 360
- Workflow & Approvals
- Case Management
- BaaS
- Enterprise Integration Hub
- Document Management
- Reporting & Analytics
- IAM
- Notifications
- Platform Administration
- Reconciliation
- Treasury
- Digital Channels
- Card Services
- Risk
- Audit
- Search
- AI Platform
- Product Factory
- Pricing & Billing
- Developer Platform
- Observability
- Security
- Scheduler

The existence of a capability in the TOVARYN conceptual model does not imply that every deployment enables every module.

---

# 5. External Actors

## ACTOR-001 — Bank Staff

Examples:

- Customer service
- Operations
- Relationship managers
- Finance
- Treasury
- Risk
- Compliance
- Auditors
- Administrators

Bank staff interact primarily through TOVARYN staff-facing applications.

---

## ACTOR-002 — Customers

Customers may access TOVARYN-backed capabilities through:

- Mobile banking
- Internet banking
- USSD
- Agency banking
- Other approved channels

Customers do not generally interact directly with internal TOVARYN service APIs.

---

## ACTOR-003 — BaaS Partners

Partners may consume approved APIs and events.

They operate within:

- Assigned products
- Assigned environments
- Defined scopes
- Rate limits
- Tenant/partner isolation

---

## ACTOR-004 — Bank Administrators

Administrators manage:

- Users
- Roles
- Configuration
- Integrations
- Product settings
- Security settings
- Partner configuration

Administrative authority shall remain distinct from unrestricted banking-business authority.

---

## ACTOR-005 — Auditors

Auditors consume:

- Audit evidence
- Historical records
- Reports
- Approval history

Auditors should normally operate through restricted read-only interfaces.

---

# 6. External Systems

## EXT-001 — Core Banking Application

Examples may include:

- Apache Fineract / Mifos
- Temenos
- Oracle FLEXCUBE
- Finacle
- Finastra

This list is illustrative.

TOVARYN architecture shall not assume one CBA vendor.

---

## EXT-002 — Payment Networks

Potential examples:

- Domestic payment switches
- Card networks
- Bank transfer networks
- Settlement networks

The exact provider set depends on deployment.

---

## EXT-003 — Identity / KYC Providers

Potential capabilities:

- Identity verification
- Document verification
- Customer screening
- Business verification

Jurisdiction-specific identity services shall remain explicit rather than treated as universal.

---

## EXT-004 — Card Processor

The card processor may remain authoritative for:

- Card state
- Card controls
- PAN/token references
- Card transaction processing

---

## EXT-005 — Notification Providers

Examples:

- Email delivery
- SMS
- Push notifications
- Approved messaging providers

---

## EXT-006 — Enterprise Identity Provider

May provide:

- Staff authentication
- SSO
- MFA
- Federation

---

## EXT-007 — ERP / Accounting Platform

May own:

- Invoicing
- Accounts receivable
- Accounting outside the CBA
- Procurement
- Enterprise finance

---

## EXT-008 — SIEM / Security Tooling

May consume:

- Security logs
- Alerts
- Authentication events
- Privileged activity

---

## EXT-009 — Data / BI Platforms

TOVARYN may integrate with institution-wide analytical infrastructure.

---

## EXT-010 — ITSM / Incident Management

Operational alerts and incidents may integrate with an existing enterprise incident platform.

---

# 7. System-of-Record Boundaries

## 7.1 Core Banking Application

The CBA remains authoritative for the financial domains it owns.

Typical examples:

- Ledger balances
- Core account state
- Loans
- Deposits
- Interest
- Posted financial transactions
- General ledger

---

## 7.2 TOVARYN

TOVARYN may be authoritative for:

- Workflow instances
- Cases
- CRM notes
- Partner configuration
- TOVARYN audit
- Notification jobs
- Webhook delivery
- Operational requests
- TOVARYN configuration
- TOVARYN-owned pricing
- Integration metadata

---

## 7.3 External Authoritative Systems

Other systems may remain authoritative for:

- Card processor data
- ERP invoices
- External identity verification
- Payment-network settlement
- Security incidents
- Market data

Architecture documentation shall explicitly identify ownership for each material data domain.

---

# 8. Trust Boundaries

TOVARYN architecture shall recognize at minimum the following trust boundaries.

```text
Internet / External Users
        ↓
Edge Security Boundary
        ↓
Public / Partner APIs
        ↓
TOVARYN Application Boundary
        ↓
Internal Services
        ↓
Integration Boundary
        ↓
External / Core Systems
```

Additional boundaries may exist for:

- Production vs non-production
- Tenant isolation
- Administrative access
- Cardholder-data environments
- Highly sensitive data stores
- AI/model providers

---

# 9. Interaction Patterns

TOVARYN shall support multiple communication styles.

## Synchronous

Used where an immediate response is appropriate.

Examples:

- Customer enquiry
- Account lookup
- Configuration retrieval
- Lightweight service request

---

## Asynchronous

Used where decoupling, durability, or long-running processing is required.

Examples:

- Notifications
- Event distribution
- Reconciliation jobs
- Webhooks
- Long-running processing

---

## Event-Driven

Used for business state changes that multiple consumers may need.

Examples:

- Workflow completed
- Partner activated
- Document verified
- Case closed

---

## Scheduled

Used for time-based workloads.

Examples:

- Reconciliation
- Reporting
- Expiry checks
- Data synchronization

---

# 10. Security Boundary

All external access shall pass through approved security controls appropriate to the interface.

Potential controls include:

- TLS
- API gateway
- Authentication
- Authorization
- Rate limiting
- Web application firewall
- Network segmentation

Exact controls belong to Security Architecture.

---

# 11. Data Boundary

TOVARYN shall not replicate external data without an identified purpose.

Reasons may include:

- Operational performance
- Workflow
- Analytics
- Resilience
- Historical evidence

Replicated data shall preserve source ownership.

---

# 12. Failure Boundary

TOVARYN shall assume external systems can fail independently.

Examples:

- CBA unavailable
- Identity provider unavailable
- Payment network unavailable
- Notification provider unavailable
- Card processor unavailable

A dependency failure shall not automatically propagate into unrelated TOVARYN modules where isolation is possible.

---

# 13. CBA Replacement Principle

TOVARYN architecture shall make it possible to replace or add a Core Banking Application primarily through changes to:

- Adapter
- Mapping
- Integration configuration
- Capability mapping

rather than rewriting unrelated TOVARYN modules.

---

# 14. Context-Level Constraints

TOVARYN shall not:

- Treat every external system as reliable.
- Assume every external API is synchronous.
- Assume every CBA supports the same capabilities.
- Assume all deployments use the public cloud.
- Assume one jurisdiction.
- Assume one identity provider.
- Assume one tenant model.
- Assume one messaging platform.

---

# 15. System Context Acceptance Criteria

This architecture is acceptable when:

1. TOVARYN boundaries are explicit.
2. The CBA system-of-record relationship is clear.
3. Major external actors are identified.
4. Major external systems are identified.
5. Trust boundaries are visible.
6. Integration is vendor-neutral at the TOVARYN boundary.
7. Data ownership can be defined without ambiguity.
8. External dependency failure is expected rather than treated as exceptional architecture.
9. Partner and customer access remain distinct from internal staff access.
10. Lower-level architecture can be derived from this context.
