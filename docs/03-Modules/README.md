---
id: BOS-MODULES-README-001
title: TOVARYN Module Documentation
version: 1.0.0
status: Draft
owner: Product Management
category: Module Index
parent: TOVARYN Master PRD
last_updated: 2026-09-21
---

# TOVARYN Module Documentation

## Purpose

This directory contains detailed Product Requirements Documents for the major TOVARYN business and platform modules.

The Master PRD defines the platform-level product contract.

Module PRDs define how individual capability areas satisfy that contract.

A module specification shall not silently contradict:

- The TOVARYN product vision
- System-of-record boundaries
- Security principles
- Authorization rules
- Audit requirements
- Integration principles
- Data-governance rules
- Shared platform responsibilities

---

# Module Catalog

## Core Operational Modules

### Operations Portal

**ID:** `BOS-MOD-OPS-001`

Primary responsibilities:

- Work queues
- Operational requests
- Tasks
- Exceptions
- SLA
- Investigation
- Operational dashboards

---

### Workflow & Approvals

**ID:** `BOS-MOD-WF-001`

Primary responsibilities:

- Workflow definitions
- Human tasks
- Maker-checker
- Multi-stage approvals
- SLA
- Escalation
- Delegation

---

### Case & Complaint Management

**ID:** `BOS-MOD-CASE-001`

Primary responsibilities:

- Cases
- Complaints
- Investigations
- Assignment
- Evidence
- Resolution
- SLA

---

# Customer & Relationship Modules

### CRM & Customer 360

**ID:** `BOS-MOD-CRM-001`

Primary responsibilities:

- Customer 360
- Relationship management
- Customer timeline
- Leads
- Opportunities
- Customer service
- Segmentation
- Retention

---

### Digital Identity

**ID:** `BOS-MOD-DID-001`

Primary responsibilities:

- Customer identity verification
- Provider orchestration
- Identity assurance
- Digital onboarding
- Recovery
- Re-verification

---

# Integration & Ecosystem Modules

### Enterprise Integration Hub

**ID:** `BOS-MOD-EIH-001`

Primary responsibilities:

- CBA adapters
- Connectors
- Canonical models
- Transformation
- Event integration
- Retry
- DLQ
- Integration monitoring

---

### Banking-as-a-Service

**ID:** `BOS-MOD-BAAS-001`

Primary responsibilities:

- Partner lifecycle
- API applications
- Credentials
- Entitlements
- Webhooks
- Usage controls
- Partner portal

---

### Marketplace & Internal App Store

**ID:** `BOS-MOD-MKT-001`

Primary responsibilities:

- Extension catalog
- Extension approval
- Installation
- Permission declaration
- Versioning
- Extension lifecycle

---

### White-Label Platform

**ID:** `BOS-MOD-WL-001`

Primary responsibilities:

- Branding
- Tenant themes
- Custom domains
- Brand assets
- Branded communications
- Localization

---

# Document & Knowledge Modules

### Enterprise Document & Content Management

**ID:** `BOS-MOD-ECM-001`

Primary responsibilities:

- Documents
- Metadata
- Versioning
- Classification
- Retention
- Search
- Verification
- Document intelligence foundation

---

### Enterprise Search

**ID:** `BOS-MOD-SRCH-001`

Primary responsibilities:

- Global search
- Entity search
- Permission-aware indexing
- Exact identifier lookup
- Full-text search
- Semantic search foundation

---

# Financial Operations Modules

### Reconciliation Platform

**ID:** `BOS-MOD-REC-001`

Primary responsibilities:

- Reconciliation
- Matching
- Exceptions
- Manual resolution
- Settlement views
- Financial break investigation

---

### Treasury Operations

**ID:** `BOS-MOD-TRY-001`

Primary responsibilities:

- Liquidity
- Treasury positions
- Settlement obligations
- Treasury workflows
- Limits
- Treasury alerts

---

### Pricing & Billing Engine

**ID:** `BOS-MOD-PBE-001`

Primary responsibilities:

- TOVARYN-owned pricing
- Partner billing
- Usage metering
- Pricing versions
- Billing statements
- Billing reconciliation

---

### Product Factory

**ID:** `BOS-MOD-PROD-001`

Primary responsibilities:

- Product catalog
- Product versions
- Eligibility
- Product workflow
- Channel availability
- Partner availability
- CBA product mappings

---

# Digital Experience Modules

### Digital Channels Platform

**ID:** `BOS-MOD-DCH-001`

Primary responsibilities:

- Channel backend services
- Authentication orchestration
- Sessions
- Devices
- Limits
- Channel transaction orchestration
- Channel operations

---

### Card Services

**ID:** `BOS-MOD-CARD-001`

Primary responsibilities:

- Card enquiry
- Card servicing
- Activation
- Freeze/unfreeze
- Replacement
- Limits
- Card controls

---

# Intelligence, Risk & Control Modules

### Enterprise AI Banking Platform

**ID:** `BOS-MOD-AI-001`

Primary responsibilities:

- AI assistants
- RAG
- Knowledge
- Document intelligence
- AI governance
- Model registry
- Prompt management
- AI audit

---

### Risk & Financial Crime Foundation

**ID:** `BOS-MOD-RISK-001`

Primary responsibilities:

- Risk alerts
- Fraud signals
- Investigation
- External risk-provider integration
- Risk indicators
- Risk cases

---

### Audit & Compliance

**ID:** `BOS-MOD-AUD-001`

Primary responsibilities:

- Central audit
- Historical reconstruction
- Compliance evidence
- Control monitoring
- Policy exceptions
- Audit reporting

---

### Enterprise Security Platform

**ID:** `BOS-MOD-SEC-001`

Primary responsibilities:

- Security posture
- Vulnerability visibility
- Secrets governance
- Certificate governance
- Security exceptions
- Security event integration

---

# Shared Platform Modules

### Identity & Access Management

**ID:** `BOS-MOD-IAM-001`

Primary responsibilities:

- Authentication
- Authorization
- Users
- Roles
- Permissions
- Machine identities
- Sessions

---

### Platform Administration & Configuration

**ID:** `BOS-MOD-ADMIN-001`

Primary responsibilities:

- Platform configuration
- Tenant configuration
- Feature flags
- Reference data
- Business calendars
- Configuration versions

---

### Enterprise Notification Platform

**ID:** `BOS-MOD-NOT-001`

Primary responsibilities:

- Email
- SMS
- In-app notifications
- Templates
- Provider abstraction
- Delivery tracking
- Preferences

---

### Reporting & Analytics

**ID:** `BOS-MOD-RPT-001`

Primary responsibilities:

- Dashboards
- Operational reports
- KPIs
- Executive reporting
- Report scheduling
- Metric governance

---

### Enterprise Data Platform

**ID:** `BOS-MOD-DATA-001`

Primary responsibilities:

- Analytical data
- Ingestion
- Lineage
- Quality
- Curated data models
- Historical analytics

---

### Observability & Monitoring

**ID:** `BOS-MOD-OBS-001`

Primary responsibilities:

- Logs
- Metrics
- Traces
- Health
- Alerting
- SLOs
- Dependency monitoring

---

### Enterprise Scheduler

**ID:** `BOS-MOD-SCH-001`

Primary responsibilities:

- Scheduled jobs
- Recurring work
- Business calendars
- Retry
- Execution history
- Job monitoring

---

# Engineering & Delivery Modules

### Developer Platform

**ID:** `BOS-MOD-DEV-001`

Primary responsibilities:

- API catalog
- Event catalog
- Service catalog
- SDKs
- Local development
- Mocks
- Developer documentation

---

### Testing Platform

**ID:** `BOS-MOD-TEST-001`

Primary responsibilities:

- Test environments
- CBA simulator
- Contract tests
- Integration tests
- E2E tests
- Performance tests
- Resilience tests

---

### DevOps Platform

**ID:** `BOS-MOD-DEVOPS-001`

Primary responsibilities:

- CI/CD
- Artifact management
- Deployment
- Environment promotion
- Database migrations
- Release management

---

### Business Continuity Platform

**ID:** `BOS-MOD-BCP-001`

Primary responsibilities:

- Business continuity
- RTO/RPO
- Dependency mapping
- DR planning
- Recovery exercises
- Degraded-operation planning

---

### Bank Command Center

**ID:** `BOS-MOD-CMD-001`

Primary responsibilities:

- Bank-wide operational visibility
- Platform health
- Integration health
- Channel health
- Operational backlog
- Incident overview

---

# Architectural Classification

TOVARYN modules are classified into four broad architectural categories.

```text id="d4em6t"
Business Experience Modules
├── CRM
├── Operations
├── Treasury
├── Reconciliation
├── BaaS
└── Digital Channels

Shared Business Services
├── Workflow
├── Case Management
├── Documents
├── Notifications
├── Search
└── Scheduler

Platform Services
├── IAM
├── Configuration
├── Integration Hub
├── Observability
├── Security
├── Data Platform
└── Audit

Engineering Platform
├── Developer Platform
├── Testing Platform
├── DevOps Platform
└── Business Continuity
```

This classification is conceptual.

Final service boundaries are defined by Architecture documentation.

---

# Module Ownership Principle

Each production module shall have identifiable:

- Product owner
- Engineering owner
- Architecture owner
- Operational owner
- Security contact

Ownership shall be maintained in an appropriate service catalog rather than hardcoded into this document.

---

# Shared-Service Principle

A module shall not independently recreate a shared capability without documented justification.

Examples:

```text id="8cze5k"
CRM needs approval
→ use Workflow

CRM needs files
→ use ECM

BaaS needs webhook delivery
→ use EIH/shared webhook capability

Operations needs notifications
→ use Notification Platform

Treasury needs investigation
→ use Case Management

Modules need authentication
→ use IAM
```

---

# Direct CBA Access Rule

Business modules should not directly embed vendor-specific CBA integration.

Preferred path:

```text id="tx3da7"
Business Module
      ↓
TOVARYN Domain Service
      ↓
Enterprise Integration Hub
      ↓
CBA Adapter
      ↓
Core Banking Application
```

Exceptions require an Architecture Decision Record.

---

# Module Status

Current module documents are **Draft**.

Draft status means:

- Core scope is established.
- Requirements may still evolve.
- Architecture has not yet fully bound implementation.
- Requirement traceability shall continue to mature.
- Production commitments require formal review.

---

# Next Documentation Layer

The next major documentation section is:

```text id="ls11ez"
docs/
└── 04-Architecture/
    ├── README.md
    ├── 01-System_Context.md
    ├── 02-Logical_Architecture.md
    ├── 03-Service_Architecture.md
    ├── 04-Integration_Architecture.md
    ├── 05-Data_Architecture.md
    ├── 06-Security_Architecture.md
    ├── 07-Event_Architecture.md
    ├── 08-Deployment_Architecture.md
    ├── 09-Multi_Tenancy_Architecture.md
    ├── 10-Resilience_Architecture.md
    ├── 11-Observability_Architecture.md
    ├── 12-AI_Architecture.md
    └── CHANGELOG.md
```

## Build coverage

The [Module Engineering Catalog](../09-Implementation/18-Module_Engineering_Catalog.md) maps all 33 module PRDs to ownership, interface targets and release controls. The [Full Platform Build Program](../09-Implementation/17-Full_Platform_Build_Program.md) orders their implementation.
