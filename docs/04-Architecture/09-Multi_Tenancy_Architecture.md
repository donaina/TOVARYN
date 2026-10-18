---
id: BOS-ARCH-TEN-001
title: Multi-Tenancy Architecture
version: 1.0.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-09-21
---

# TOVARYN Multi-Tenancy Architecture

## 1. Purpose

This document defines the architectural model for supporting multiple institutions, business entities, brands, or partners on TOVARYN while preserving secure isolation.

Multi-tenancy is a proposed core architectural capability for TOVARYN, but the exact deployment and isolation model may vary by institution.

The architecture shall support both:

- Shared-platform deployments
- Dedicated deployments

without forcing unrelated domain logic to change.

---

# 2. Tenant Definition

A **tenant** is an organizational isolation boundary recognized by TOVARYN.

Depending on deployment, a tenant may represent:

- Bank
- Microfinance bank
- Fintech
- Subsidiary
- Business unit
- White-label institution

A BaaS partner is not automatically equivalent to a tenant.

Partner isolation may exist within a tenant.

---

# 3. Hierarchy

A conceptual hierarchy may be:

```text id="tenhier1"
Platform
  ↓
Institution / Tenant
  ├── Business Units
  ├── Branches
  ├── Partners
  ├── Products
  └── Users
```

Exact hierarchy shall remain configurable and domain-specific.

---

# 4. Core Principle

> Every tenant-aware operation shall carry an unambiguous tenant context.

Tenant context shall not be inferred solely from client-provided arbitrary data.

---

# 5. Tenancy Models

TOVARYN may support three primary isolation approaches.

## Model A — Shared Application, Shared Database

Tenants share infrastructure and database while records contain tenant identifiers.

Advantages:

- Lower infrastructure cost
- Easier platform operations
- Efficient small-tenant support

Risks:

- Strong application-level isolation required
- Data-access mistakes may have cross-tenant impact

---

## Model B — Shared Application, Separate Database

Application layer is shared while each tenant has separate persistent databases or schemas.

Advantages:

- Stronger data isolation
- Easier tenant-specific backup/restore

Tradeoffs:

- Higher operational complexity
- More migrations to coordinate

---

## Model C — Dedicated Deployment

Tenant receives dedicated application and data infrastructure.

Advantages:

- Strong isolation
- Independent scaling
- Easier custom infrastructure policies

Tradeoffs:

- Highest infrastructure and operational cost
- More deployment estate to manage

---

# 6. Hybrid Strategy

TOVARYN architecture should allow an institution to assign tenants to different isolation tiers.

Example:

```text id="tenhyb1"
Small Tenants
→ Shared Platform

High-Sensitivity Tenant
→ Dedicated Database

Large Institution
→ Dedicated Deployment
```

---

# 7. Binding Decision Status

The final default tenancy model should be formalized through an Architecture Decision Record.

Until then, TOVARYN logical design shall remain tenant-aware.

---

# 8. Tenant Context

## BANKOS-TEN-101 — Context

Tenant-aware requests shall carry verified tenant context.

Possible sources:

- Authenticated identity claim
- API client association
- Domain mapping
- Internal service context

---

## BANKOS-TEN-102 — Validation

The backend shall validate that the acting identity is entitled to the requested tenant.

---

# 9. Tenant Context Propagation

Tenant context shall propagate through:

- APIs
- Events
- Queue messages
- Audit
- Logs
- Search
- Data pipelines

where relevant.

---

# 10. Database Isolation

For shared storage models, every tenant-owned record shall contain or otherwise resolve to a tenant boundary.

Database access patterns should minimize risk of unscoped queries.

---

# 11. Repository Enforcement

Tenant filtering should be enforced in shared data-access layers where practical rather than relying on every developer to remember tenant conditions manually.

---

# 12. Cross-Tenant Access

Cross-tenant access shall be prohibited by default.

Any platform-level cross-tenant administrative function shall require explicit privilege and audit.

---

# 13. Platform Administrator

Platform administrators may need visibility across tenants.

This authority shall:

- Be explicitly granted
- Be narrowly scoped
- Be auditable
- Not automatically include unrestricted access to all tenant customer data

---

# 14. Tenant Users

A user may belong to:

- One tenant
- Multiple tenants

if business requirements allow.

Current active tenant context shall remain explicit.

---

# 15. Tenant IAM

Roles and permissions may vary by tenant.

Example:

```text id="teniam1"
User A

Tenant 1
→ Operations Manager

Tenant 2
→ Read-Only Auditor
```

---

# 16. Partner Boundary

Within one tenant, multiple BaaS partners may exist.

Partner context adds another isolation dimension:

```text id="tenpartner1"
Tenant
  ↓
Partner
  ↓
Partner Application
```

A partner application shall not access another partner's protected resources.

---

# 17. Configuration

Configuration may exist at:

- Platform
- Tenant
- Module
- Partner

Effective configuration shall follow documented precedence.

---

# 18. Product Configuration

Different tenants may enable different:

- Products
- Workflows
- Channels
- Integrations
- Brands
- Limits

without maintaining separate application forks.

---

# 19. Integration Configuration

Each tenant may have independent:

- CBA
- Connector endpoints
- Credentials
- Payment providers
- Identity providers

Integration Hub context shall preserve tenant ownership.

---

# 20. CBA Mapping

Multi-tenant TOVARYN deployments may integrate with:

- One shared CBA instance
- Separate CBA instances
- Different CBA vendors per tenant

The adapter architecture shall support tenant-aware routing.

---

# 21. Tenant Routing

Conceptual flow:

```text id="tenroute1"
Request
 ↓
Authenticated Tenant Context
 ↓
TOVARYN Domain Service
 ↓
Integration Hub
 ↓
Tenant Connector Configuration
 ↓
Tenant CBA / Provider
```

---

# 22. Data Encryption

High-sensitivity deployments may use tenant-specific encryption keys where justified.

Key isolation level shall depend on deployment risk and platform capability.

---

# 23. Object Storage

Tenant document paths or metadata shall enforce tenant boundaries.

Object storage location alone shall not be the only authorization control.

---

# 24. Search

Search indexes shall preserve tenant isolation.

Options may include:

- Shared index with tenant enforcement
- Per-tenant indexes

The selected model depends on scale and risk.

---

# 25. Cache

Tenant-sensitive cache keys shall include tenant context where required.

A shared cache shall not allow key collisions to expose cross-tenant information.

---

# 26. Messaging

Tenant context shall be included in relevant asynchronous messages.

Consumers shall validate tenant context before performing side effects.

---

# 27. Analytics

Analytical pipelines shall preserve tenant ownership.

Cross-tenant aggregate reporting shall only be available to explicitly authorized platform-level users.

---

# 28. AI

AI retrieval shall never use tenant-agnostic search over tenant-protected information without authorization filtering.

Tenant context shall propagate to:

- Retrieval
- Tool calls
- Data access
- Audit

---

# 29. Audit

Audit events shall identify tenant context where applicable.

Platform-level audit searches shall respect authorization.

---

# 30. White Label

White-label configuration typically maps to a tenant or approved sub-brand.

Branding shall not weaken tenant isolation.

---

# 31. Domain Mapping

Custom domains may resolve tenant context at the edge.

Domain-derived tenant context shall still be validated against authentication and routing rules.

---

# 32. Tenant Provisioning

## BANKOS-TEN-110 — Provisioning

Tenant provisioning may include:

- Tenant record
- Configuration namespace
- Identity configuration
- Database/schema setup
- Integration setup
- Branding
- Default roles
- Audit initialization

---

# 33. Provisioning Automation

Tenant setup should become automated and repeatable as the platform matures.

---

# 34. Tenant Suspension

Authorized platform operators may suspend an eligible tenant.

Suspension behavior shall define:

- Staff access
- Customer access
- Partner APIs
- Background jobs
- Data retention

---

# 35. Tenant Termination

Tenant offboarding shall include controlled:

- Access revocation
- Data export where applicable
- Retention
- Archival
- Credential revocation
- Integration shutdown

---

# 36. Tenant Migration

Architecture should support moving a tenant between isolation tiers where technically feasible.

Example:

```text id="tenmig1"
Shared DB
   ↓
Dedicated DB
   ↓
Dedicated Deployment
```

Tenant migration shall preserve identity and audit history.

---

# 37. Noisy Neighbor Protection

Shared infrastructure shall protect tenants from resource exhaustion caused by another tenant.

Potential controls:

- Rate limits
- Worker quotas
- Resource limits
- Queue isolation
- Database controls

---

# 38. Tenant Rate Limiting

Rate limits may be applied by:

- Tenant
- Partner
- Application
- Endpoint

---

# 39. Tenant Observability

Operational telemetry shall support tenant context where useful without exposing sensitive information unnecessarily.

---

# 40. Tenant Backup

For shared-database models, architecture shall define how tenant-specific recovery requests are handled.

Per-tenant restore may be significantly more complex than full database restore and must not be assumed trivial.

---

# 41. Tenant Data Residency

If a deployment has jurisdictional or contractual residency requirements, tenant placement may influence:

- Region
- Database
- Object storage
- Backup location
- AI provider routing

Residency shall be treated as explicit policy, not inferred.

---

# 42. Tenant Customization

TOVARYN shall favor:

```text id="tencust1"
Configuration
+ Extension
+ Workflow
+ Branding
```

over:

```text id="tencust2"
Separate Code Fork Per Tenant
```

---

# 43. Custom Extension Security

Tenant-specific extensions shall remain subject to:

- Marketplace governance
- Permission declaration
- Security review
- Compatibility rules

---

# 44. Tenant Identifiers

Tenant IDs shall be immutable technical identifiers.

Tenant display names may change independently.

---

# 45. Tenant Deletion

Tenant deletion is a high-impact lifecycle operation.

Deletion behavior shall account for:

- Legal retention
- Audit
- Backups
- Documents
- Analytical copies
- Partner data

Hard deletion shall not be assumed by default.

---

# 46. Multi-Tenant Testing

Testing shall include:

- Cross-tenant access attempts
- Tenant-context tampering
- Shared-cache collisions
- Search isolation
- Event isolation
- Analytics isolation
- Partner boundary isolation

---

# 47. Multi-Tenant Security Tests

Critical tenant-boundary controls shall have automated negative tests.

Example:

```text id="tentest1"
User from Tenant A
requests Customer from Tenant B
→ 403 / equivalent denial
→ no sensitive existence leakage
```

---

# 48. Observability

Metrics may include:

- Requests per tenant
- Resource utilization
- Error rate
- Queue usage
- Storage consumption
- Rate-limit activity

---

# 49. Architecture Decision Required

Before production multi-tenant implementation, an ADR shall explicitly define:

- Default tenancy model
- Database isolation approach
- Tenant-routing mechanism
- Tenant-key propagation
- Cross-tenant administrator policy
- Backup/restore implications
- Encryption isolation level

---

# 50. Multi-Tenancy Acceptance Criteria

Multi-Tenancy Architecture is acceptable when:

1. Tenant context is explicit.
2. Tenant context is validated server-side.
3. Cross-tenant access is denied by default.
4. Partner isolation exists within tenant context.
5. Search, cache, events, analytics, and AI preserve tenant boundaries.
6. Tenant configuration and credentials remain isolated.
7. Noisy-neighbor controls can be implemented.
8. Tenant lifecycle is defined.
9. Automated isolation tests are required.
10. The final default isolation model is captured in an ADR before production.
