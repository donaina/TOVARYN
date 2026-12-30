---
id: BOS-ADR-FRAMEWORK-001
title: Architecture Decision Record Framework
version: 1.1.0
status: Draft
owner: Architecture
category: Architecture Governance
parent: TOVARYN Architecture
last_updated: 2026-10-23
---

# TOVARYN Architecture Decision Record Framework

## 1. Purpose

Architecture Decision Records provide a permanent, lightweight record of significant TOVARYN technical decisions.

An ADR captures:

- What was decided
- Why it was decided
- Which alternatives were considered
- What consequences follow
- Which requirements are affected

ADRs shall complement architecture documentation rather than replace it.

---

# 2. ADR Location

Architecture decisions shall be stored under:

```text id="adr1"
adr/
```

Nine records are **Accepted for the reference MVP only** (ADR-0001 through ADR-0008 and ADR-0011). ADR-0009, document storage, is Accepted for the reference build with synthetic data only. Search platform, AI gateway and the audit retention deletion boundary remain Proposed. A real bank deployment requires its own review. Filenames identify topics, not universal platform choices.

| ADR | Decision area |
|---|---|
| [ADR-0001](ADR-0001-default-multi-tenancy-model.md) | Default multi-tenancy model |
| [ADR-0002](ADR-0002-initial-deployment-model.md) | Initial deployment model |
| [ADR-0003](ADR-0003-cba-adapter-boundary.md) | CBA adapter boundary |
| [ADR-0004](ADR-0004-primary-transactional-database.md) | Primary transactional database |
| [ADR-0005](ADR-0005-event-broker.md) | Event broker |
| [ADR-0006](ADR-0006-redis-cache-responsibility.md) | Redis and cache responsibility |
| [ADR-0007](ADR-0007-api-gateway.md) | API gateway |
| [ADR-0008](ADR-0008-identity-provider-strategy.md) | Identity provider strategy |
| [ADR-0009](ADR-0009-document-storage.md) | Document storage |
| [ADR-0010](ADR-0010-search-platform.md) | Search platform |
| [ADR-0011](ADR-0011-observability-stack.md) | Observability stack |
| [ADR-0012](ADR-0012-ai-gateway-strategy.md) | AI gateway strategy |
| [ADR-0013](ADR-0013-audit-retention-deletion-boundary.md) | Audit retention deletion boundary |

---

# 3. ADR Naming

Recommended filename:

```text id="adr3"
ADR-XXXX-short-decision-name.md
```

Example:

```text id="adr4"
ADR-0001-default-multi-tenancy-model.md
ADR-0002-initial-deployment-model.md
ADR-0003-cba-adapter-boundary.md
```

ADR numbers shall not be reused.

---

# 4. ADR Status

Supported status values:

- Proposed
- Accepted
- Rejected
- Superseded
- Deprecated

---

# 5. ADR Lifecycle

```text id="adr5"
Proposed
   ↓
Review
   ├──→ Rejected
   ↓
Accepted
   ↓
Implemented
   ↓
Superseded / Deprecated
```

`Implemented` may be tracked separately from ADR status where desired.

---

# 6. When an ADR Is Required

An ADR should be created for decisions such as:

- Primary database technology
- Default tenancy model
- Messaging technology
- API gateway
- Service boundary changes
- CBA adapter architecture
- Cache strategy
- Search technology
- authentication architecture
- event delivery strategy
- major deployment topology
- AI model gateway design
- document storage model
- critical dependency selection

---

# 7. When an ADR Is Not Required

An ADR is normally unnecessary for:

- Minor refactoring
- Naming changes
- routine bug fixes
- purely cosmetic UI decisions
- implementation details already governed by an existing accepted standard

unless the change has significant long-term architectural impact.

---

# 8. ADR Template

```markdown id="adrtemplate1"
---
id: ADR-XXXX
title: <Decision Title>
status: Proposed
date: YYYY-MM-DD
owners:
  - Architecture
related_requirements:
  - BANKOS-...
supersedes:
superseded_by:
---

# ADR-XXXX: <Decision Title>

## Context

Describe the problem, constraints, and forces driving the decision.

## Decision

State the selected architecture decision clearly.

## Decision Drivers

- Driver 1
- Driver 2
- Driver 3

## Options Considered

### Option A

Description.

Advantages:
- ...

Disadvantages:
- ...

### Option B

Description.

Advantages:
- ...

Disadvantages:
- ...

## Consequences

### Positive

- ...

### Negative

- ...

### Risks

- ...

## Security Impact

Describe relevant security implications.

## Data Impact

Describe relevant data ownership, storage, or migration impact.

## Operational Impact

Describe deployment, monitoring, support, and recovery impact.

## Migration / Implementation Notes

Describe high-level implementation implications.

## Validation

Describe how the decision will be validated.

## References

- Related architecture documents
- Relevant standards
```

---

# 9. Context Section

Context shall explain the problem, not merely restate the decision.

Good context identifies:

- Current state
- Constraint
- Problem
- Scale
- security needs
- operational needs
- future requirements

---

# 10. Decision Section

The decision shall be explicit.

Weak:

> We should probably consider Kafka.

Strong:

> TOVARYN will use X as the default event broker for production deployments meeting Y profile, subject to the deployment exceptions described below.

---

# 11. Alternatives

Reasonable alternatives shall be documented.

An ADR shall not manufacture weak alternatives solely to justify a preferred option.

---

# 12. Decision Drivers

Decision drivers may include:

- Reliability
- Cost
- Scale
- Team expertise
- Vendor neutrality
- Security
- operational complexity
- deployment environment
- interoperability
- migration complexity

---

# 13. Consequences

Every meaningful architecture choice has tradeoffs.

ADRs shall document both positive and negative consequences.

---

# 14. Security Review

Security-sensitive decisions shall explicitly discuss:

- Authentication
- Authorization
- Secrets
- network exposure
- data protection
- attack surface
- monitoring

---

# 15. Data Review

Data-related ADRs shall identify:

- Authoritative owner
- Persistence
- replication
- retention
- migration
- backup/recovery

---

# 16. Operational Review

Operational consequences should include:

- Deployment
- monitoring
- alerting
- scaling
- failure modes
- backup
- recovery
- team ownership

---

# 17. Requirement Traceability

An ADR shall reference affected requirements where appropriate.

Example:

```text id="adrtrace1"
ADR-0012
├── BANKOS-NFR-TEN-001
├── BANKOS-BAAS-200
└── BANKOS-TEN-101
```

---

# 18. Superseding Decisions

Accepted ADRs shall not be silently edited to represent a materially different future decision.

Instead:

1. Create a new ADR.
2. Mark the previous ADR as Superseded.
3. Reference the superseding ADR.

Minor clarification may be made without superseding where it does not change the decision.

---

# 19. Rejected ADRs

Rejected proposals shall normally remain in the repository.

They preserve historical reasoning and prevent repeatedly reconsidering the same rejected option without new information.

---

# 20. ADR Reviewers

Reviewers depend on scope.

Potential reviewers include:

- Principal/Lead Architect
- Engineering Lead
- Security
- Data
- DevOps
- Product
- Operations

---

# 21. ADR Approval

Approval rules may vary by architectural impact.

Recommended model:

## Local Technical Decision

Engineering owner + relevant architect.

## Cross-Domain Decision

Architecture + affected engineering owners.

## Security-Critical Decision

Architecture + Security.

## Platform-Level Decision

Architecture leadership + Engineering leadership + affected platform stakeholders.

---

# 22. Initial TOVARYN ADR Backlog

The following decisions should be among the first formal ADRs:

### ADR-0001 — Default Multi-Tenancy Model

Decide:

- Shared DB vs separate DB vs hybrid
- Tenant propagation
- tenant recovery approach

### ADR-0002 — Initial Deployment Model

Decide:

- VM/container strategy
- orchestrator expectations
- reference production topology

### ADR-0003 — Core Banking Adapter Boundary

Decide:

- canonical interface
- adapter packaging
- capability discovery

### ADR-0004 — Primary Transactional Database

Decide:

- default relational datastore
- HA model
- migration standards

### ADR-0005 — Event Broker

Decide:

- broker technology
- delivery assumptions
- topic strategy

### ADR-0006 — Redis / Cache Responsibility

Decide:

- cache use
- queue use
- durability
- persistence expectations

### ADR-0007 — API Gateway

Decide:

- external API gateway
- rate limiting
- authentication integration

### ADR-0008 — Identity Provider Strategy

Decide:

- staff identity
- partner identity
- customer identity boundaries

### ADR-0009 — Document Storage

Decide:

- object storage
- metadata persistence
- encryption
- scanning

### ADR-0010 — Search Platform

Decide:

- search backend
- indexing strategy
- tenant isolation

### ADR-0011 — Observability Stack

Decide:

- logs
- metrics
- tracing
- OpenTelemetry collection

### ADR-0012 — AI Gateway Strategy

Decide:

- model provider abstraction
- RAG
- tool boundary
- sensitive-data routing

### ADR-0013 — Audit Retention Deletion Boundary

Decide:

- row-level controlled deletion versus partition drop
- retention clock (`recorded_at`) and legal-hold time basis
- database roles and function ownership
- deletion evidence and restore reconciliation

---

# 23. ADR Quality Rules

An ADR shall not:

- Hide uncertainty.
- Present vendor preference as architecture necessity without evidence.
- Ignore operational cost.
- Ignore security consequences.
- Ignore migration.
- Claim performance characteristics without measurement or evidence.
- Invent regulatory requirements.

---

# 24. ADR Repository README

The `/adr/README.md` file should maintain:

- ADR purpose
- lifecycle
- template link
- decision index
- status index

Example:

| ADR | Decision | Status |
|---|---|---|
| ADR-0001 | Default Multi-Tenancy Model | Accepted for reference MVP |
| ADR-0002 | Initial Deployment Model | Accepted for reference MVP |
| ADR-0003 | CBA Adapter Boundary | Accepted for reference MVP |

---

# 25. Architecture Decision Acceptance Criteria

The ADR framework is successfully adopted when:

1. Major decisions receive ADRs before becoming undocumented defaults.
2. Alternatives are genuinely evaluated.
3. Tradeoffs are explicit.
4. Security and operational consequences are considered.
5. Requirements can reference decisions.
6. Superseded decisions remain historically available.
7. ADR numbering remains stable.
8. Architectural disagreements can be resolved through documented decisions rather than hidden implementation choices.
