---
id: BOS-ARCH-INT-001
title: Integration Architecture
version: 1.1.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-10-22
---

# TOVARYN Integration Architecture

## 1. Purpose

This document defines how TOVARYN integrates with:

- Core Banking Applications
- Payment networks
- Identity providers
- Card processors
- Notification providers
- Enterprise systems
- BaaS partners
- Third-party platforms

The objective is to isolate external-system specifics, standardize contracts, improve resilience, and preserve traceability.

---

# 2. Integration Principles

## INT-PRN-001 — Isolation

Business modules shall not embed vendor-specific integration logic where the Enterprise Integration Hub can provide a controlled boundary.

## INT-PRN-002 — Canonical Contracts

TOVARYN shall prefer stable internal contracts over propagation of external-provider schemas throughout the platform.

## INT-PRN-003 — Explicit State

Integration state and outcome shall be explicit.

## INT-PRN-004 — Idempotency

Operations capable of duplicate side effects shall define idempotency behavior.

## INT-PRN-005 — Observability

Every material integration request shall be traceable.

## INT-PRN-006 — Failure Awareness

Timeout, provider failure, business rejection, and ambiguous outcome shall remain distinct.

---

# 3. High-Level Architecture

```text id="q1fi0e"
TOVARYN Domain Services
        │
        ▼
Enterprise Integration Hub
├── API Integration
├── Connector Runtime
├── Transformation
├── Orchestration
├── Event Integration
├── Retry / DLQ
├── Webhooks
└── Integration Observability
        │
        ▼
Adapters / Connectors
├── CBA Adapter
├── Payment Connector
├── KYC Connector
├── Card Connector
├── ERP Connector
└── Other Enterprise Connectors
        │
        ▼
External Systems
```

---

# 4. Core Banking Adapter Boundary

## 4.1 Objective

The CBA adapter shall translate between TOVARYN internal contracts and a specific core banking platform.

---

## 4.2 Adapter Responsibilities

A CBA adapter may be responsible for:

- Authentication to CBA
- Protocol translation
- Request mapping
- Response mapping
- Error normalization
- Capability discovery
- Timeout handling
- Correlation
- CBA-specific quirks

---

## 4.3 Adapter Non-Responsibilities

The adapter shall not own:

- CRM business logic
- Workflow rules
- Approval policy
- Partner entitlement
- General UI logic
- TOVARYN audit policy
- TOVARYN notification behavior

## 4.4 Shared Adapter Seam (issue #6)

`@tovaryn/contracts` defines the vendor-neutral `CbaAdapter` seam:

- a stable `adapterId` and `displayName`;
- a capability manifest drawn from a closed, neutral capability catalog;
- a `health()` observation that returns dependency status.

The seam deliberately does **not** define customer, account or write method
shapes yet. Those belong to the governed capability contracts after B03
establishes the deployed CBA's version, status finality, idempotency and
maker-checker behaviour. Inventing them in the shared package would bake one
vendor's assumptions into every adapter.

Business apps depend on `@tovaryn/contracts`, not on a concrete
`@tovaryn/adapter-*` package. The concrete adapter is injected at composition
time. A repository guard fails if a CBA vendor name appears in `apps/**/src`,
`packages/contracts/**` or `schemas/**`, or if a business app declares a direct
adapter dependency. Vendor names remain inside the adapter package.

The read-only probe follows the same seam. `npm run probe:cba -- --adapter=<id>`
loads `@tovaryn/adapter-<id>/probe`, asks it for an `adapterId` and a `run()`
function, and prints metadata-only results. Endpoint paths, headers, environment
names and response handling stay in the adapter package. The neutral runner
rejects unknown result fields, so an adapter cannot add a response body or a
credential to the output. `npm run probe:fineract` is a deprecated compatibility
alias for the same path.

---

# 5. Canonical Banking Model

## 5.1 Purpose

TOVARYN shall define internal canonical models for stable concepts.

Potential canonical concepts:

- Customer
- Account
- Transaction
- Loan
- Deposit
- Balance
- Product reference
- Posting result

---

## 5.2 Canonical Model Restraint

Canonical models shall not attempt to reproduce every vendor-specific CBA field.

Extensions may preserve provider-specific data where genuinely needed.

---

# 6. Capability Mapping

Different CBAs may support different capabilities.

A CBA adapter shall declare supported capabilities.

Example:

```yaml id="uk1p4w"
capabilities:
  customer_create: true
  account_create: true
  account_freeze: false
  fixed_deposit_create: true
  transaction_status_enquiry: true
```

Business modules shall not assume capability availability without validation.

---

# 7. Request Mapping

Each external operation shall define:

- Internal request contract
- External mapping
- Validation
- Authentication
- Timeout
- Idempotency
- Response mapping
- Error mapping

---

# 8. Error Normalization

External errors shall be mapped into stable TOVARYN categories.

Example categories:

- Validation
- Authentication
- Authorization
- Business Rejection
- Rate Limited
- Provider Unavailable
- Timeout
- Unknown Outcome
- Internal Integration Failure

Raw provider errors may be retained for diagnostics but should not leak indiscriminately to clients.

---

# 9. Unknown Outcome

## INT-UNK-001

A timeout after submission to an external financial system shall not automatically be interpreted as transaction failure.

---

## INT-UNK-002

When outcome is ambiguous, TOVARYN shall prefer:

1. Status enquiry
2. Correlation/reference search
3. Reconciliation
4. Manual investigation

before resubmitting a financially material operation.

---

# 10. Idempotency

## INT-IDEM-001

TOVARYN shall support idempotency for eligible integration operations.

Potential implementation elements:

- Idempotency key
- Operation fingerprint
- Stored result
- Duplicate detection
- Provider reference

---

# 11. Correlation

Every material integration operation should preserve:

- TOVARYN correlation ID
- Request ID
- External/provider reference
- User or machine context
- Partner context where applicable

---

# 12. Integration Flight Recorder

A flight recorder shall provide an operational timeline of a request.

Potential information:

```text id="y2qdvr"
Request Received
→ Validation
→ Mapping
→ External Request Sent
→ External Response
→ Response Normalized
→ Result Returned
```

Sensitive payload fields shall be redacted or omitted.

---

# 13. Synchronous Integrations

Synchronous integration is appropriate where:

- Caller requires immediate outcome
- External system supports reliable low-latency response
- Business process cannot reasonably continue asynchronously

Every synchronous call shall define:

- Timeout
- Retry policy
- Circuit-breaker behavior
- Error mapping

---

# 14. Asynchronous Integrations

Asynchronous processing is preferred when:

- Operation is long-running
- Provider callback is expected
- Temporary outages should be absorbed
- High throughput is required
- Downstream consumers are independent

---

# 15. Message Queues

Queue-based integration shall define:

- Producer
- Consumer
- Message schema
- Delivery expectations
- Retry
- Dead-letter handling
- Retention
- Ordering assumptions

---

# 16. Dead-Letter Queue

## INT-DLQ-001

Messages that exceed retry policy may enter a DLQ.

---

## INT-DLQ-002

DLQ processing shall support:

- Investigation
- Classification
- Safe replay
- Discard where authorized
- Audit

---

# 17. Replay

Replay shall not blindly duplicate external side effects.

Replay eligibility shall depend on:

- Operation type
- Idempotency
- Known external outcome
- Original reference
- Business rules

---

# 18. Transformation Engine

TOVARYN may support reusable transformations for:

- Field mapping
- Data type conversion
- Code mapping
- Date normalization
- Currency representation
- Structural transformation

Complex domain rules should remain in domain services rather than generic transformation scripts.

---

# 19. Orchestration

The EIH may coordinate technical integration sequences.

Business workflow remains the responsibility of Workflow/domain services.

Example:

```text id="l7m33v"
Technical Integration Orchestration
1. Authenticate provider
2. Submit request
3. Poll status
4. Normalize response
```

versus:

```text id="o84xdq"
Business Workflow
1. Maker submits request
2. Manager approves
3. Execute transaction
4. Notify requester
```

---

# 20. External Webhooks

TOVARYN may consume external callbacks.

Webhook ingress shall support:

- Authentication/signature validation
- Replay protection
- Schema validation
- Rate limiting
- Idempotency
- Correlation

---

# 21. Outbound Webhooks

Outbound partner webhooks shall support:

- Event subscription
- Payload versioning
- Signing
- Retry
- Delivery history
- Replay
- Endpoint disablement

---

# 22. API Gateway

External APIs should pass through an approved API gateway.

Gateway responsibilities may include:

- TLS
- Routing
- Authentication integration
- Rate limiting
- Request-size limits
- IP controls
- Observability

Domain authorization remains downstream.

---

# 23. Partner Integration

BaaS partner requests shall include partner context throughout downstream processing.

At minimum:

- Partner ID
- Application ID
- Environment
- Entitlement context
- Correlation ID

---

# 24. File Integration

Where counterparties require file exchange, TOVARYN shall support controlled file processing.

Requirements include:

- File identity
- Transfer source
- Integrity validation
- Schema validation
- Processing status
- Duplicate detection
- Archive
- Audit

---

# 25. Batch Integration

Scheduled integration workloads shall use the Enterprise Scheduler where appropriate.

Examples:

- Settlement files
- Daily account synchronization
- Reporting extracts
- Reference-data refresh

---

# 26. Integration Security

Integration credentials shall use approved secret-management mechanisms.

TOVARYN shall not store plaintext provider credentials in ordinary configuration.

---

# 27. Certificate Management

mTLS and client certificates may be used where required.

Certificate expiry shall be monitored.

---

# 28. Network Restrictions

Connectors may require:

- Private network
- VPN
- IP allowlist
- Private link
- mTLS

Exact topology belongs to Deployment Architecture.

---

# 29. Rate Limiting

TOVARYN shall account for:

- Provider limits
- Partner limits
- Internal protection limits

Rate-limit responses shall be observable.

---

# 30. Provider Backpressure

When an external provider cannot accept normal traffic, TOVARYN may:

- Queue safe work
- Throttle
- Reject non-critical operations
- Enter degraded mode

The correct behavior is operation-specific.

---

# 31. Connector Versioning

Connectors shall be versioned independently where useful.

External API upgrades should not force immediate breaking changes to every TOVARYN consumer.

---

# 32. Contract Testing

Connector contracts shall be tested against:

- Sandbox/provider environment
- Mock services
- Recorded representative fixtures where allowed

---

# 33. Integration Configuration

Configuration may include:

- Base endpoint
- Timeout
- Retry
- Credentials reference
- Capability flags
- Rate limits
- Certificate reference

---

# 34. Integration Audit

Material actions to audit include:

- Connector configuration changes
- Credential rotation
- Manual replay
- DLQ disposition
- Endpoint change
- Mapping publication
- Manual override

---

# 35. Observability

Metrics should include:

- Request rate
- Success rate
- Business rejection rate
- Technical failure rate
- Timeout rate
- Unknown-outcome rate
- Latency
- Retry volume
- DLQ volume
- Provider health

---

# 36. Integration Acceptance Criteria

Integration Architecture is acceptable when:

1. CBA-specific details are isolated.
2. Internal contracts remain stable across provider changes where practical.
3. Financial ambiguity is explicitly handled.
4. Retry and replay are safe.
5. Connector credentials are protected.
6. External failures are normalized.
7. Integration requests are traceable.
8. Provider capability differences are explicit.
9. Contract testing is supported.
10. Integration operations are observable.
