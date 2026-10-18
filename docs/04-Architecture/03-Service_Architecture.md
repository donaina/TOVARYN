---
id: BOS-ARCH-SVC-001
title: Service Architecture
version: 1.0.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-09-21
---

# TOVARYN Service Architecture

## 1. Purpose

This document defines the service-oriented architecture principles used to implement TOVARYN logical domains.

It does not require every logical component to become an independent microservice.

The goal is to define:

- Service boundaries
- Service ownership
- Communication rules
- Data ownership
- API responsibilities
- Failure isolation
- Deployment evolution
- Cross-cutting service standards

---

# 2. Service Architecture Philosophy

TOVARYN shall use service boundaries to improve:

- Domain ownership
- Independent change
- Fault isolation
- Scalability
- Security
- Operational clarity

TOVARYN shall not create microservices merely to maximize service count.

A service boundary is justified when it improves one or more meaningful architectural qualities.

---

# 3. Service Types

TOVARYN may contain several service categories.

## Domain Services

Own business capabilities.

Examples:

- Customer Service
- Operations Service
- Workflow Service
- Case Service
- Partner Service
- Reconciliation Service

---

## Platform Services

Provide shared capabilities.

Examples:

- IAM
- Notification
- Audit
- Configuration
- Search
- Scheduler

---

## Integration Services

Isolate external systems.

Examples:

- CBA Adapter
- Payment Connector
- KYC Connector
- Card Processor Connector

---

## Edge Services

Handle external interface concerns.

Examples:

- API Gateway
- Partner API Edge
- Customer Channel Gateway

---

## Analytical Services

Provide non-transactional analytical capability.

Examples:

- Reporting API
- Search
- AI retrieval
- Data ingestion

---

# 4. Service Ownership

Every production service shall have:

- Engineering owner
- Business/domain owner
- Runbook
- Repository or component identifier
- On-call/support ownership where applicable
- Defined APIs/events
- Data ownership

---

# 5. Service Boundary Criteria

A capability may justify a separate service when it has materially distinct:

- Domain responsibility
- Scaling needs
- Security boundary
- Availability requirements
- Deployment cadence
- Data ownership
- External integration responsibilities

---

# 6. Avoiding Premature Decomposition

Initial TOVARYN releases may use a modular monolith or grouped services for selected domains.

That approach is acceptable when:

- Module boundaries are explicit.
- Data ownership is preserved.
- Internal interfaces are controlled.
- Cyclic dependencies are avoided.
- Extraction remains feasible.

---

# 7. Candidate Service Landscape

A mature TOVARYN deployment may contain logical services such as:

```text
Identity Service
Customer Service
Operations Service
Workflow Service
Case Service
Document Service
Partner Service
Pricing Service
Product Service
Notification Service
Audit Service
Configuration Service
Search Service
Scheduler Service
Reconciliation Service
Treasury Service
Risk Service
Card Service
Digital Channel Service
Reporting Service
AI Gateway
Integration Runtime
CBA Adapter Services
```

This list is conceptual, not a mandatory one-service-per-line deployment model.

---

# 8. API Ownership

A service owns the API for its domain.

Examples:

```text
Customer Service → customer operational APIs
Workflow Service → workflow APIs
Partner Service → partner APIs
Document Service → document APIs
```

Another service shall not directly expose or mutate that domain's persistence.

---

# 9. Database Ownership

## SVC-DATA-001

Each service/domain shall have explicit ownership of its persisted state.

---

## SVC-DATA-002

Other services shall access that state through:

- API
- Event
- Approved analytical pipeline

rather than direct table mutation.

---

# 10. Shared Database Deployment

A physically shared database may temporarily host multiple logical schemas.

If so:

- Schema ownership shall be explicit.
- Cross-schema writes shall be prohibited unless documented.
- Migration ownership shall remain domain-specific.
- Future extraction shall remain possible.

---

# 11. Synchronous Communication

Synchronous service calls are appropriate when the caller requires an immediate result.

Requirements:

- Explicit timeout
- Authentication
- Authorization
- Correlation
- Bounded retries
- Error normalization

---

# 12. Synchronous Dependency Rule

A service shall not create unnecessarily deep synchronous chains.

Example to avoid:

```text
A → B → C → D → E → CBA
```

because latency and failure probability compound.

Where appropriate, redesign using:

- Aggregation
- Async processing
- Local state
- Orchestration
- Events

---

# 13. Asynchronous Communication

Use asynchronous messaging when:

- Work can complete later.
- Durability is important.
- Processing is long-running.
- Consumers are independent.
- Temporary downstream outage should be absorbed.

---

# 14. Queue Ownership

Each queue or topic shall have:

- Producer ownership
- Consumer ownership
- Message schema
- Retry policy
- DLQ behavior
- Retention
- Observability

---

# 15. Idempotency

## SVC-RES-001

Consumers of potentially duplicated messages shall be idempotent where side effects require it.

---

## SVC-RES-002

Financially significant operations shall use operation-specific idempotency or outcome reconciliation.

---

# 16. Service Authentication

Service-to-service communication shall use managed machine identity.

Shared static human credentials shall not be used.

---

# 17. Authorization

A service shall validate authorization for protected operations even when the upstream UI already performed visibility checks.

Trust shall not be based solely on caller-provided role names.

---

# 18. Propagated Identity

Where a service acts on behalf of a user, the request context should preserve:

- End-user identity
- Calling service
- Correlation ID
- Tenant/institution

where appropriate.

---

# 19. Error Contract

Services shall use standardized error categories.

Example conceptual model:

```yaml
code: BANKOS_VALIDATION_ERROR
category: validation
message: Human-readable safe message
correlation_id: abc123
details: []
```

Internal stack traces shall not be returned to unauthorized clients.

---

# 20. Timeout Policy

Every external and internal synchronous dependency shall define a timeout.

Infinite waits are prohibited.

Timeout values shall reflect:

- Expected operation
- User experience
- Downstream behavior
- Retry safety

---

# 21. Retry Policy

Retries shall be:

- Bounded
- Classified
- Observable
- Safe

Do not retry:

- Validation errors
- Authorization failures
- Permanent business rejection

without a material change in request or state.

---

# 22. Circuit Breaking

Services may use circuit breakers for unstable downstream dependencies.

A circuit breaker shall:

- Reduce repeated failing calls.
- Expose state through telemetry.
- Recover through controlled probing.

---

# 23. Bulkheads

Critical high-volume dependencies should be isolated so one workload cannot exhaust resources required by unrelated workloads.

Examples:

- Partner API traffic
- Webhook workers
- Reports
- Notifications

---

# 24. Backpressure

Services processing asynchronous workloads shall define behavior when inbound work exceeds processing capacity.

Potential strategies:

- Queue
- Rate limit
- Reject
- Shed non-critical work

Unbounded in-memory buffering shall be avoided.

---

# 25. Transaction Boundaries

A local domain transaction may use database transactions.

Cross-service business transactions shall not assume one distributed ACID transaction.

---

# 26. Saga / Process Orchestration

Complex cross-service operations may use a saga or process manager.

Example:

```text
Partner Activation
  ↓
Create Partner Configuration
  ↓
Provision Credentials
  ↓
Register Entitlements
  ↓
Publish Activation Event
```

Compensation shall be explicit where required.

---

# 27. Service Versioning

Services shall use compatibility policies for:

- Public APIs
- Internal APIs
- Events

Breaking changes shall not be introduced silently.

---

# 28. Health Endpoints

Production services should expose:

- Liveness
- Readiness

and, where useful, dependency health separately.

A service should not claim Ready when critical startup dependencies prevent safe operation.

---

# 29. Observability

Every production service shall expose appropriate:

- Logs
- Metrics
- Traces
- Health

Minimum service metadata should include:

- Service name
- Version
- Environment
- Instance identity

---

# 30. Configuration

Service configuration shall be externalized.

Examples:

- Endpoint references
- Timeouts
- Feature configuration
- Queue names
- Environment-specific values

Secrets shall use approved secret stores.

---

# 31. Caching

Caching may be used for:

- Reference data
- Read-heavy data
- Performance-sensitive queries

A cache shall not silently become authoritative.

Cache design shall define:

- TTL
- Invalidation
- Failure behavior
- Source ownership

---

# 32. Service Data Replication

Services may maintain local read models or replicated data for valid reasons.

Replicated state shall identify:

- Source
- Freshness
- Synchronization model
- Conflict behavior

---

# 33. Long-Running Operations

Long-running work shall use asynchronous job or workflow patterns rather than holding synchronous connections indefinitely.

---

# 34. API Gateway Boundary

External API traffic should enter TOVARYN through an approved edge/API gateway.

Gateway responsibilities may include:

- TLS termination
- Authentication integration
- Rate limiting
- Routing
- Request constraints
- Observability

Business authorization remains the responsibility of the relevant TOVARYN service.

---

# 35. Internal Gateway

An internal gateway or service mesh may be used where justified.

It shall not obscure ownership or become a substitute for service contracts.

---

# 36. Service Discovery

Services shall use environment-appropriate discovery mechanisms.

Hardcoded production IP addresses shall not be normal application configuration.

---

# 37. Deployment Independence

A mature service boundary should allow independent deployment where operationally useful.

However, independent deployability is not mandatory for every logical module in early releases.

---

# 38. Service Scaling

Services may scale based on:

- Request rate
- Queue depth
- CPU/memory
- Latency
- Business workload

Stateful assumptions that prevent scaling shall be explicit.

---

# 39. Background Workers

Background processing should be separated logically from synchronous request handling when workloads differ materially.

Examples:

- Notifications
- Webhooks
- Reconciliation
- Document processing
- Reports

---

# 40. Administrative Endpoints

Administrative endpoints shall:

- Be authenticated.
- Be authorized.
- Be isolated where appropriate.
- Avoid public exposure unless explicitly required.

---

# 41. Service Security Requirements

Every service shall define:

- Authentication model
- Authorization model
- Data classification
- Secrets
- Audit events
- Threat considerations

---

# 42. Service Readiness Checklist

Before production, a service shall have:

- Defined owner
- API/event contract
- Persistence ownership
- Authentication
- Authorization
- Audit requirements
- Logs
- Metrics
- Traces where applicable
- Health checks
- Timeouts
- Retry policy
- Runbook
- Backup/recovery where stateful
- Automated tests

---

# 43. Service Architecture Acceptance Criteria

This architecture is acceptable when:

1. Service boundaries map to logical responsibilities.
2. Data ownership is explicit.
3. Cross-domain direct database writes are avoided.
4. Synchronous dependencies have timeouts.
5. Retry policies are bounded.
6. Long-running operations use appropriate asynchronous patterns.
7. Financial ambiguity is preserved safely.
8. Every service has operational ownership.
9. Shared infrastructure does not remove business-domain boundaries.
10. Initial deployment can remain pragmatic without blocking future decomposition.
