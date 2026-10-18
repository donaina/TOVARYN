---
id: BOS-ENG-SVC-001
title: Service Development Standards
version: 1.0.0
status: Draft
owner: Engineering
category: Engineering
parent: TOVARYN Service Architecture
last_updated: 2026-09-24
---

# TOVARYN Service Development Standards

## 1. Purpose

This document defines implementation standards for TOVARYN backend services.

It translates the Service Architecture into practical engineering rules covering:

- Service boundaries
- Project structure
- API layers
- Domain logic
- Persistence
- External dependencies
- Background workers
- Configuration
- Security
- Observability
- Testing
- Operational readiness

---

# 2. Service Responsibility

Each service shall have one clear primary responsibility.

A service shall not become a general-purpose container for unrelated business logic.

Examples of appropriate responsibility boundaries:

```text
Workflow Service
→ workflow definitions, instances, tasks, approvals

Case Service
→ cases, complaints, evidence, assignment

Notification Service
→ message rendering, routing, delivery tracking
```

---

# 3. Layering

A typical TOVARYN service should separate responsibilities into logical layers.

Recommended conceptual structure:

```text
Transport Layer
    ↓
Application Layer
    ↓
Domain Layer
    ↓
Infrastructure Layer
```

---

# 4. Transport Layer

The transport layer may handle:

- HTTP
- gRPC
- Queue consumers
- Event consumers

Responsibilities include:

- Request parsing
- Authentication context extraction
- Input validation
- Response formatting
- Transport-specific error mapping

Business logic shall not primarily live in controllers or handlers.

---

# 5. Application Layer

The application layer coordinates use cases.

Responsibilities may include:

- Load domain state
- Check application-level preconditions
- Invoke domain logic
- Invoke repositories
- Invoke external ports
- Commit state
- Publish events

---

# 6. Domain Layer

The domain layer owns:

- Business rules
- State transitions
- Invariants
- Domain entities
- Value objects
- Domain events

It should remain independent from transport frameworks where practical.

---

# 7. Infrastructure Layer

The infrastructure layer implements technical concerns such as:

- Database repositories
- External HTTP clients
- Message publishing
- Cache clients
- Object storage
- Secrets integration

---

# 8. Dependency Direction

Dependencies should point inward toward stable domain abstractions.

Conceptual model:

```text
Controller
   ↓
Use Case
   ↓
Domain
   ↑
Repository Interface
   ↑
Database Adapter
```

---

# 9. External Dependency Abstraction

Third-party systems shall be wrapped behind TOVARYN-owned interfaces.

Example:

```text
interface CoreBankingPort
    createAccount()
    getBalance()
    getTransactionStatus()
```

The domain should not depend directly on a vendor SDK unless explicitly justified.

---

# 10. Service Startup

Startup shall validate critical configuration.

A service should fail fast when mandatory configuration is invalid.

Examples:

- Missing database reference
- Invalid signing key configuration
- Invalid queue name
- Missing required provider endpoint

---

# 11. Startup Dependency Policy

Services shall not unnecessarily block startup on optional dependencies.

Example:

```text
AI provider unavailable
≠
Operations Service unable to start
```

unless the AI provider is mandatory for that service's defined function.

---

# 12. Graceful Shutdown

Services shall support graceful shutdown.

Shutdown should:

- Stop accepting new work
- Complete or safely abandon in-flight work
- Stop consuming new messages
- Close connections
- Flush telemetry where practical

---

# 13. Health Endpoints

Every production service should expose:

```text
/health/live
/health/ready
```

or equivalent standardized endpoints.

---

# 14. Liveness

Liveness shall answer:

> Is the process running correctly enough that restarting may help if false?

It should not fail merely because a remote dependency is temporarily unavailable unless that condition makes the process itself unhealthy.

---

# 15. Readiness

Readiness shall answer:

> Can this instance safely receive the work normally routed to it?

---

# 16. API Controllers

Controllers shall remain thin.

Avoid:

```text
Controller
→ validate
→ query database
→ calculate business rule
→ call provider
→ mutate data
→ publish event
```

inside one transport handler.

---

# 17. Use Case Commands

Mutating operations should map to explicit use cases.

Examples:

- `ApproveWorkflow`
- `CloseCase`
- `ActivatePartner`
- `CreateServiceRequest`

---

# 18. Queries

Read operations should use clearly separated query logic where beneficial.

Complex read models may be optimized independently from transactional command models.

---

# 19. Transactions

Local database transactions shall contain only the work that must be atomic locally.

Avoid holding a database transaction while waiting on a remote provider.

---

# 20. Remote Calls

Every remote call shall define:

- Timeout
- Error mapping
- Retry policy
- Correlation
- Authentication
- Observability

---

# 21. Retry Ownership

Retry logic should live in one clear layer.

Do not accidentally retry the same call at:

```text
API Gateway
+
Service HTTP Client
+
Integration Hub
+
Worker
```

without understanding the total attempt count.

---

# 22. Idempotency

Services receiving retriable commands shall support idempotency where duplicate side effects are unsafe.

---

# 23. Idempotency State

Recommended conceptual record:

```text
idempotency_key
request_hash
operation
status
result_reference
created_at
expires_at
```

---

# 24. Concurrency

Services shall assume multiple instances may process requests concurrently.

Business correctness shall not depend on a single application instance.

---

# 25. Optimistic Concurrency

Use version checking for entities where concurrent updates may create lost changes.

Example:

```text
version = 12

UPDATE case
SET ...
WHERE id = ?
AND version = 12
```

---

# 26. Distributed Locks

Distributed locks may be used sparingly.

They shall have:

- Expiry
- Ownership token
- Failure handling
- Observability

A distributed lock shall not replace proper idempotency where idempotency is required.

---

# 27. Background Workers

Long-running or async work should execute through worker processes or job handlers.

Workers shall support:

- Retry
- Idempotency
- Correlation
- Graceful shutdown
- DLQ/failure state

---

# 28. Queue Consumer Acknowledgement

Consumers shall acknowledge messages only after the required processing durability point has been reached.

---

# 29. Poison Messages

Repeatedly failing messages shall move to a controlled failure state rather than block the queue indefinitely.

---

# 30. Events

Domain events should be emitted after valid state transitions.

Where event/state consistency matters, use a reliable publication pattern such as transactional outbox.

---

# 31. Caching

Cache usage shall define:

- Source of truth
- Key structure
- TTL
- invalidation
- fallback behavior
- tenant context

---

# 32. Cache Key Standards

Tenant-aware data should include appropriate isolation in cache keys.

Conceptual:

```text
tenant:{tenantId}:customer:{customerId}
```

Exact formatting may be standardized later.

---

# 33. Configuration

Services shall load configuration through a typed configuration layer.

Avoid scattered environment reads throughout business code.

---

# 34. Configuration Validation

Validate configuration at startup.

Examples:

- URL format
- timeout ranges
- enum values
- mandatory references

---

# 35. Secrets

Secret values shall be retrieved through approved secret mechanisms.

Plaintext secret values shall not appear in normal configuration dumps.

---

# 36. Feature Flags

Feature flags shall be read through approved configuration capability.

Flags shall not directly encode permanent authorization decisions.

---

# 37. Authentication Context

Services shall derive trusted identity context from validated authentication mechanisms.

Do not trust arbitrary caller-supplied headers such as:

```text
X-User-Role: admin
```

unless they originate from a trusted authenticated infrastructure contract and are independently validated.

---

# 38. Authorization

Protected operations shall verify authorization at the service boundary.

---

# 39. Audit

Material domain actions shall emit audit events including appropriate:

- Actor
- Action
- Resource
- Tenant
- Timestamp
- Outcome
- Correlation

---

# 40. Logging

Services shall use structured logging.

Every error log should include enough context to investigate without logging sensitive data.

---

# 41. Metrics

Each service should expose baseline metrics:

- Request volume
- Latency
- Error rate
- Dependency latency
- Worker throughput where applicable

---

# 42. Tracing

Trace context should propagate across:

- HTTP calls
- Queue messages
- Events
- Integration calls

where supported.

---

# 43. Repository Pattern

Repositories should provide domain-meaningful persistence operations.

Avoid leaking raw database implementation details throughout the domain.

---

# 44. Pagination

Repository queries expected to return large collections shall be paginated.

---

# 45. Query Limits

Operational APIs shall not provide unlimited database listing endpoints.

---

# 46. Database Migrations

Each service owning persistent schema shall own its migrations.

---

# 47. Migration Startup

Critical production migrations should not always be executed implicitly on every application startup unless explicitly designed.

Controlled migration jobs are preferred for material changes.

---

# 48. Service Version

Every deployed service shall expose or otherwise publish its version.

---

# 49. Compatibility

Services deployed independently shall preserve contract compatibility during rolling deployment.

---

# 50. API Clients

Generated or reusable API clients should be preferred where they improve consistency.

Clients shall not hide important failure semantics.

---

# 51. Error Translation

Infrastructure-specific errors shall be translated before reaching domain consumers.

Example:

```text
ECONNRESET
→ ProviderUnavailable

SQL unique constraint
→ DomainConflict
```

where the semantic mapping is correct.

---

# 52. File Handling

Services accepting files shall:

- Validate size
- Validate type
- scan where required
- store via approved object storage
- avoid executing uploaded content

---

# 53. Temporary Files

Temporary files shall have:

- Controlled storage
- cleanup
- size limits
- restricted permissions

---

# 54. Service Tests

A production service should include:

- Unit tests
- Repository tests
- API tests
- Integration tests
- Authorization tests

as applicable.

---

# 55. External Client Tests

Provider adapters shall test:

- Success
- timeout
- malformed response
- provider error
- authentication failure
- duplicate request

---

# 56. Service Readiness Checklist

Before production, verify:

```text
[ ] Owner defined
[ ] API/event contracts documented
[ ] Authentication implemented
[ ] Authorization tested
[ ] Database migrations tested
[ ] Timeouts configured
[ ] Retry policy documented
[ ] Idempotency considered
[ ] Logs implemented
[ ] Metrics implemented
[ ] Health checks implemented
[ ] Runbook written
[ ] Backup/recovery defined if stateful
[ ] Critical tests passing
```

---

# 57. Acceptance Criteria

Service Development Standards are adopted when:

1. Business logic is separated from transport concerns.
2. Dependencies are abstracted behind owned interfaces.
3. Health endpoints exist.
4. Services support graceful shutdown.
5. Remote calls use timeouts.
6. Retry ownership is explicit.
7. Async workers handle duplicate and failed messages safely.
8. Configuration is typed and validated.
9. Authorization is enforced server-side.
10. Production services meet a standard readiness checklist.
