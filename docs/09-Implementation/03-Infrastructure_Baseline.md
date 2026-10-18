---
id: BOS-IMPL-INFRA-001
title: Infrastructure Baseline
version: 1.0.0
status: Draft
owner: Platform Engineering, SRE & Security
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Infrastructure Baseline

## 1. Purpose

This document defines the minimum infrastructure capabilities required to operate TOVARYN safely and consistently.

It establishes implementation expectations for:

- Compute
- networking
- traffic management
- storage
- databases
- messaging
- caching
- secrets
- certificates
- container/runtime security
- infrastructure automation
- availability
- capacity
- backup
- disaster recovery
- infrastructure observability

This document intentionally avoids selecting a cloud provider, container orchestrator, database product, or infrastructure vendor before the relevant ADR is approved.

---

# 2. Core Principle

> TOVARYN infrastructure shall be reproducible, isolated, observable, secure by default, and recoverable.

---

# 3. Infrastructure Architecture

Conceptually:

```text id="infra1"
Internet / Private Networks
          ↓
Edge / Traffic Protection
          ↓
Load Balancing / API Gateway
          ↓
Application Runtime
          ↓
Domain Services / Workers
          ↓
Data + Messaging + Integration Infrastructure
          ↓
External Systems / CBA
```

---

# 4. Infrastructure as Code

Production infrastructure should be defined using version-controlled Infrastructure-as-Code where technically practical.

Infrastructure definitions should cover applicable:

- Networks
- compute
- storage
- databases
- service identities
- access policies
- load balancers
- security rules
- observability configuration

---

# 5. Manual Infrastructure

Manual production provisioning shall be minimized.

Emergency manual changes must be:

- Recorded
- reviewed
- reflected back into managed infrastructure definitions

---

# 6. Environment Isolation

Infrastructure shall preserve the environment boundaries defined in `BOS-IMPL-ENV-001`.

Production shall not share ordinary mutable runtime infrastructure with development environments.

---

# 7. Network Zones

A deployment may define logical zones such as:

```text id="infra2"
Public Edge
Application
Data
Management
Integration
```

Exact network topology depends on deployment architecture.

---

# 8. Public Exposure

Only services requiring external access shall be publicly reachable.

Databases, caches, message brokers, and internal management interfaces should not be exposed directly to the public internet.

---

# 9. Database Exposure

Transactional databases should accept connections only from approved application/administrative paths.

---

# 10. Cache Exposure

Caches such as Redis-compatible infrastructure shall remain private to authorized application networks.

A cache shall not be internet-accessible merely because authentication is configured.

---

# 11. Broker Exposure

Message brokers shall be private unless a documented architecture explicitly requires otherwise.

---

# 12. Management Interfaces

Administrative interfaces for:

- Database
- orchestrator
- cache
- broker
- monitoring
- infrastructure

shall use restricted management paths.

---

# 13. East-West Traffic

Service-to-service traffic should be restricted according to service dependencies rather than allowing unrestricted network communication.

---

# 14. Network Policy

Where the infrastructure supports it, network policy should enforce:

```text id="infra3"
Service A
→ Allowed Dependency B

Service A
✕ Unrelated Service C
```

---

# 15. Egress

Outbound network access should be controlled for sensitive services.

Services should not automatically receive unrestricted internet access when only specific external endpoints are required.

---

# 16. DNS

Service discovery should use governed DNS/service-discovery mechanisms.

Hardcoded IP addresses should be avoided for ordinary service dependencies.

---

# 17. TLS

Network traffic crossing trust boundaries shall use approved encrypted transport.

---

# 18. External TLS

Public-facing TOVARYN endpoints shall use valid trusted certificates.

---

# 19. Internal TLS

Internal TLS/mTLS may be required depending on:

- Trust model
- infrastructure
- threat model
- regulatory requirements

The exact service-to-service authentication model requires architecture approval.

---

# 20. Certificate Lifecycle

Certificates shall support:

- Controlled issuance
- renewal
- expiry monitoring
- revocation/replacement

---

# 21. Compute Runtime

TOVARYN services may run on:

- Containers
- virtual machines
- managed application platforms
- orchestrated container environments

according to the deployment ADR.

---

# 22. Runtime Standardization

Prefer standardized runtime patterns across TOVARYN services.

Avoid creating a unique hosting model for every module without justification.

---

# 23. Container Images

Where containers are used, images shall be:

- Versioned
- immutable
- minimally privileged
- scanned
- traceable to source

---

# 24. Base Images

Approved base images should be:

- Minimal
- maintained
- patched
- pinned/versioned appropriately

---

# 25. Root Containers

Services should not run as root unless technically required and explicitly reviewed.

---

# 26. Writable Filesystem

Application containers should minimize writable filesystem requirements.

Persistent business data shall not rely on an ephemeral container filesystem.

---

# 27. Resource Requests and Limits

Production workloads should define appropriate:

- CPU
- memory
- concurrency

resource expectations.

Values shall be established through testing and observation.

---

# 28. OOM Behavior

Memory exhaustion shall be observable.

Repeated OOM termination should trigger investigation rather than endless silent restart.

---

# 29. Health Checks

Deployable services should expose applicable:

```text id="infra4"
Liveness
Readiness
Startup
```

health semantics.

---

# 30. Liveness

Liveness answers:

> Is the application process fundamentally alive?

It should not fail merely because an optional external dependency is temporarily unavailable.

---

# 31. Readiness

Readiness answers:

> Can this instance safely receive its intended traffic?

---

# 32. Startup

Long-initializing services may use a separate startup check where supported.

---

# 33. Dependency Health

Dependency health should be represented separately from basic process health.

Example:

```text id="infra5"
Service: Running
CBA Connector: Degraded
Notification Provider: Available
```

---

# 34. Load Balancing

Stateless service instances should support load balancing where horizontal scaling is required.

---

# 35. Session State

Avoid storing critical user session state only in one application instance's local memory if requests may reach multiple instances.

---

# 36. Sticky Sessions

Sticky sessions should not be used as a substitute for proper distributed session/state architecture unless explicitly justified.

---

# 37. Autoscaling

Autoscaling may be used based on:

- CPU
- memory
- queue depth
- request rate
- custom business-safe metrics

where supported.

---

# 38. Autoscaling Safety

Scaling a consumer fleet shall account for:

- downstream capacity
- database connections
- provider rate limits
- ordering requirements

---

# 39. Relational Database

The primary transactional database technology requires an ADR.

The selected platform shall support applicable:

- ACID transactions
- backup
- replication
- encryption
- monitoring
- controlled migrations
- connection management

---

# 40. Database High Availability

Production database topology shall reflect required availability and recovery objectives.

Exact replica/failover architecture shall be deployment-specific.

---

# 41. Database Connections

Applications should use bounded connection pools.

Total connections across horizontally scaled instances shall remain within database capacity.

---

# 42. Connection Timeouts

Database connections and queries shall use appropriate timeouts.

---

# 43. Read Replicas

Read replicas may support:

- Reporting
- read-heavy workloads

but consumers shall account for replication lag.

---

# 44. Cache

Cache infrastructure shall be treated according to the business importance of the data it contains.

---

# 45. Cache Principle

> Cache loss should not destroy authoritative business truth.

If infrastructure is used for durable queues or other critical state, it shall no longer be treated as disposable cache.

---

# 46. Redis Responsibility

If a Redis-compatible platform is used for multiple purposes such as:

```text id="infra6"
Cache
Session
Rate Limiting
Queue
Distributed Coordination
```

each responsibility shall have explicit durability and recovery requirements.

---

# 47. Queue Durability

A queue containing financially material commands requires stronger durability/recovery controls than an ordinary cache.

---

# 48. Message Broker

If an event broker is used, production configuration shall define:

- Durability
- replication
- retention
- authentication
- authorization
- monitoring

according to the event architecture.

---

# 49. Dead-Letter Infrastructure

Dead-letter handling shall be:

- observable
- access-controlled
- operationally owned

It shall not become an ignored message graveyard.

---

# 50. Object Storage

Documents and large binary content should use approved object storage where appropriate.

---

# 51. Object Storage Controls

Object storage shall support:

- Private access
- encryption
- version/lifecycle controls where required
- tenant-safe namespace strategy
- backup/replication according to business need

---

# 52. Public Objects

Customer documents shall not become public objects merely through possession of a predictable URL.

---

# 53. Signed URLs

Time-limited signed access may be used where supported.

Authorization shall be evaluated before issuing access.

---

# 54. Search Infrastructure

Search indexes are derived stores.

Search failure should not corrupt authoritative transactional data.

---

# 55. Search Rebuild

Search infrastructure should support rebuilding from authoritative sources where feasible.

---

# 56. Secret Management

Production secrets shall use an approved secret-management system.

---

# 57. Secret Access

Services should receive only the secrets required for their responsibilities.

---

# 58. Secret Rotation

Infrastructure shall support secret rotation without requiring uncontrolled manual server modification.

---

# 59. Key Management

Encryption/signing keys should use approved key-management capabilities.

---

# 60. HSM

Hardware-backed key protection may be required for selected cryptographic/payment use cases.

Whether an HSM is mandatory depends on the use case and applicable security/compliance requirements.

---

# 61. API Gateway

The approved API gateway should provide applicable:

- Routing
- authentication integration
- throttling
- request limits
- telemetry
- partner policy

without becoming the sole authorization layer.

---

# 62. Edge Protection

Public endpoints should receive appropriate protection against:

- abusive traffic
- malformed requests
- denial-of-service patterns

through infrastructure controls.

---

# 63. Rate Limiting

Rate limits should distinguish where necessary between:

- Public/customer
- partner
- internal service

traffic.

---

# 64. Static Assets

Frontend static assets may use controlled CDN/object delivery where approved.

Sensitive personalized responses shall not be cached publicly.

---

# 65. Infrastructure Identity

Workloads should use machine identities rather than shared administrator credentials.

---

# 66. Cloud/Platform Permissions

Infrastructure permissions shall follow least privilege.

---

# 67. Human Administrative Access

Infrastructure administration should use individual attributable identities.

Shared root/admin accounts shall be minimized.

---

# 68. Bastion / Secure Access

Where direct administrative network access is necessary, use an approved secure access mechanism rather than exposing management ports publicly.

---

# 69. SSH

If SSH is used:

- key-based authentication should be preferred.
- access shall be restricted.
- keys shall be rotated/revoked appropriately.
- direct root login should be disabled where practical.

---

# 70. Production Console Access

Console/shell access shall not be the normal mechanism for changing application configuration.

---

# 71. Infrastructure Logging

Infrastructure should log applicable:

- Access
- administrative actions
- deployment events
- security events

---

# 72. Metrics

Infrastructure telemetry should include applicable:

- CPU
- memory
- disk
- network
- database health
- connection usage
- queue depth
- broker lag
- cache health

---

# 73. Capacity Monitoring

Capacity alerts should occur before exhaustion where feasible.

---

# 74. Disk Capacity

Critical persistent systems shall monitor disk consumption.

A database or broker should not discover storage exhaustion only when writes fail.

---

# 75. Backup

Infrastructure shall support the backup requirements defined in `BOS-DB-BACKUP-001`.

---

# 76. Backup Isolation

Backup copies should not depend exclusively on the same failure domain as the primary system.

---

# 77. Restore Testing

Infrastructure teams shall periodically demonstrate that backups can be restored.

---

# 78. Disaster Recovery

Critical production services shall have a documented disaster-recovery strategy.

---

# 79. Failure Domains

Infrastructure architecture should consider:

- Host failure
- zone/datacenter failure
- storage failure
- network failure
- credential compromise
- operator error

---

# 80. Multi-Zone Deployment

Multi-zone or equivalent redundancy may be required for critical services depending on availability objectives.

It is not assumed universally for every component.

---

# 81. Single Points of Failure

Known single points of failure shall be:

- Removed
- accepted explicitly
- or covered by a documented recovery strategy

---

# 82. Infrastructure Upgrades

Platform upgrades should be:

- Tested
- version-controlled where possible
- staged
- observable

---

# 83. Patch Management

Operating systems, runtimes, databases, and infrastructure components shall have a patch-management process.

---

# 84. Vulnerability Management

Infrastructure images/packages shall be scanned and remediated according to risk.

---

# 85. Time Synchronization

Infrastructure shall maintain reliable time synchronization.

Accurate time is required for:

- Audit
- authentication
- distributed tracing
- financial investigation
- event ordering

---

# 86. Time Zone

Infrastructure should operate internally using a consistent timestamp standard, normally UTC for system timestamps, while business dates/time zones remain explicit domain concepts.

---

# 87. Infrastructure Naming

Resources should follow consistent naming that identifies applicable:

```text id="infra7"
System
Environment
Service
Region / Location
Purpose
```

without embedding secrets.

---

# 88. Tags / Metadata

Infrastructure resources should carry metadata such as:

- Owner
- environment
- service
- cost center where relevant
- data classification where supported

---

# 89. Cost Visibility

Infrastructure cost should be attributable by major environment/service where practical.

---

# 90. Non-Production Cost Controls

Ephemeral and development infrastructure should support automatic shutdown/expiry where appropriate.

---

# 91. Infrastructure Testing

Infrastructure changes should support:

- Syntax validation
- plan/diff
- security checks
- policy checks
- deployment testing

before production application.

---

# 92. Drift Detection

Managed infrastructure should be monitored for drift from declared configuration.

---

# 93. Production Change Control

Material infrastructure changes shall follow controlled review and deployment.

---

# 94. Acceptance Criteria

Infrastructure Baseline is acceptable when:

1. Production infrastructure is reproducible and environment-isolated.
2. databases, caches, brokers, and management interfaces are not unnecessarily internet-exposed.
3. workloads use controlled identities and least privilege.
4. persistent business state does not depend on ephemeral container filesystems.
5. cache and durable queue responsibilities are explicitly separated.
6. health, telemetry, capacity, and failure conditions are observable.
7. secrets and certificates have controlled lifecycle management.
8. backup and restore capabilities are demonstrated.
9. infrastructure changes are version-controlled and reviewable where practical.
10. known single points of failure have an explicit mitigation or accepted recovery strategy.
