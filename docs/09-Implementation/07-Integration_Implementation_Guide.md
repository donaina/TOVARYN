---
id: BOS-IMPL-INT-001
title: Integration Implementation Guide
version: 1.0.0
status: Draft
owner: Integration Engineering & Platform Architecture
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Integration Implementation Guide

## 1. Purpose

This document defines implementation standards for TOVARYN integrations with:

- Core Banking Applications
- payment infrastructure
- card processors
- identity/KYC providers
- notification providers
- partner systems
- document services
- regulatory/reporting interfaces
- other external enterprise systems

It translates the Enterprise Integration Hub architecture into executable implementation practices.

---

# 2. Core Principle

> External-system complexity shall be isolated behind governed integration boundaries rather than spread throughout TOVARYN business modules.

---

# 3. Integration Architecture

Conceptually:

```text id="intimpl1"
TOVARYN Domain Service
        ↓
Integration Contract
        ↓
Enterprise Integration Hub
        ↓
Provider / CBA Adapter
        ↓
External System
```

---

# 4. No Direct Channel Integration

Staff, partner, and customer channels shall not directly call the CBA or payment provider.

---

# 5. No Uncontrolled Service Integration

Individual domain services shall not independently create duplicate provider integrations when an approved shared integration capability exists.

---

# 6. Integration Registry

Every external integration should be registered with:

```text id="intimpl2"
Integration ID
Provider/System
Business Purpose
Owner
Environments
Protocol
Authentication
Criticality
Data Classification
Timeout Policy
Retry Classification
Status-Enquiry Capability
Runbook
```

---

# 7. Adapter Pattern

Provider-specific logic belongs in an adapter.

---

# 8. Adapter Responsibilities

Adapters may handle:

- Authentication
- endpoint construction
- request transformation
- response transformation
- provider error mapping
- protocol details
- provider-specific status semantics

---

# 9. Domain Independence

Domain code should depend on stable TOVARYN integration contracts rather than provider SDK objects.

---

# 10. Provider SDK

Where a provider SDK is used, wrap it behind the adapter boundary rather than allowing SDK types to spread throughout the domain.

---

# 11. Canonical Models

TOVARYN may define canonical models for genuinely shared concepts.

Example:

```text id="intimpl3"
AccountReference
Money
CustomerReference
TransferRequest
TransferStatus
```

---

# 12. Canonical Model Limitation

Do not erase meaningful provider differences merely to achieve one universal model.

---

# 13. Capability Discovery

Adapters should expose supported capabilities where providers differ materially.

Conceptually:

```text id="intimpl4"
supportsStatusEnquiry = true
supportsNameEnquiry = true
supportsReversal = false
```

Exact implementation may differ.

---

# 14. CBA Adapter

Each CBA adapter should implement the approved TOVARYN CBA contract.

---

# 15. Vendor Neutrality

A feature that works with one CBA shall not automatically be described as universally supported by TOVARYN.

Capability depends on the adapter and underlying CBA.

---

# 16. CBA Operations

Potential integration capabilities include:

- Customer lookup
- account lookup
- balance
- transaction history
- product lookup
- financial posting/command
- command status

depending on the CBA.

---

# 17. Financial Authority

The CBA remains authoritative for financial domains assigned to it.

---

# 18. Financial Command Record

Before or during external execution, TOVARYN should persist sufficient command state to support:

- Idempotency
- investigation
- status enquiry
- reconciliation
- audit

---

# 19. External Reference

Store provider/CBA references separately from TOVARYN operation IDs.

---

# 20. Correlation

Every integration request should carry/associate:

```text id="intimpl5"
TOVARYN Operation ID
Correlation ID
Provider Reference
```

where supported.

---

# 21. Timeout Configuration

Every external network call shall have explicit timeout configuration.

---

# 22. Timeout Types

Where supported, distinguish:

- Connection timeout
- request/read timeout
- overall operation timeout

---

# 23. Timeout Semantics

Timeout does not necessarily equal business failure.

---

# 24. Financial Timeout

For financially material operations:

```text id="intimpl6"
Request sent
↓
Provider may execute
↓
Response unavailable
↓
UNKNOWN_OUTCOME
```

shall be treated as a legitimate state.

---

# 25. Status Enquiry

Where the external system supports status enquiry, use it to resolve ambiguous outcomes.

---

# 26. Status Correlation

Status enquiry should use the strongest available stable identifier, such as:

- TOVARYN idempotency reference
- provider reference
- transaction reference

according to provider contract.

---

# 27. No Blind Financial Retry

A financially material command shall not be automatically replayed solely because the original request timed out.

---

# 28. Retry Classification

Every integration operation shall be classified:

```text id="intimpl7"
SAFE_RETRY
CONDITIONAL_RETRY
NO_BLIND_RETRY
```

or equivalent.

---

# 29. Safe Retry

Examples may include:

- Idempotent GET
- metadata lookup

subject to provider behavior.

---

# 30. Conditional Retry

A command may be retryable when the provider offers a reliable idempotency mechanism.

---

# 31. Backoff

Retryable operations should use bounded exponential backoff and jitter where appropriate.

---

# 32. Retry Budget

Retry count and duration shall be bounded.

---

# 33. Provider Overload

Retries shall not amplify provider outages into retry storms.

---

# 34. Circuit Breaker

Circuit breakers may temporarily stop calls to persistently failing providers.

---

# 35. Bulkhead

Critical provider integrations may use separate:

- Worker pools
- connection pools
- concurrency limits

to isolate failure.

---

# 36. Rate Limits

Adapters shall respect provider rate limits.

---

# 37. Rate Limit Response

Rate-limit responses should be mapped into structured TOVARYN errors/operational signals.

---

# 38. Authentication

Provider credentials shall use approved secret management.

---

# 39. Credential Scope

Use separate credentials for:

- Environment
- partner/institution
- integration purpose

where the provider model supports it.

---

# 40. Credential Rotation

Adapters shall support controlled credential rotation.

---

# 41. Certificates

Certificate-based integrations shall monitor:

- Expiry
- replacement
- trust chain

---

# 42. Request Signing

Where providers require cryptographic request signing, keys shall be managed through approved security infrastructure.

---

# 43. Protocols

TOVARYN integrations may use:

- REST/HTTP
- SOAP
- ISO 20022 messages
- message queues
- file exchange
- other documented protocols

depending on external requirements.

---

# 44. Protocol Isolation

Protocol-specific parsing belongs in the adapter/integration layer.

---

# 45. ISO 20022

Where ISO 20022 is used, message mapping shall preserve the meaning of the applicable message definition rather than merely converting field names.

---

# 46. SOAP

Legacy SOAP integration should be wrapped behind modern internal TOVARYN contracts rather than exposed throughout the platform.

---

# 47. File Integration

Batch/file interfaces shall define:

- Format
- encoding
- naming
- encryption
- delivery mechanism
- acknowledgement
- duplicate handling
- reconciliation

---

# 48. File Idempotency

A file shall have a stable processing identity to prevent accidental duplicate ingestion.

---

# 49. Partial File Failure

Batch ingestion shall define whether records are:

- Atomic as a batch
- independently accepted/rejected

---

# 50. Input Validation

All external responses/messages shall be treated as untrusted input.

---

# 51. Schema Validation

Validate provider payloads before domain processing where practical.

---

# 52. Malformed Response

Malformed provider responses shall generate:

- Structured failure
- operational telemetry
- safe error mapping

rather than uncontrolled parsing exceptions.

---

# 53. Unexpected Fields

Adapters should tolerate additive provider fields where contract semantics permit.

---

# 54. Missing Required Fields

Missing required provider fields shall fail explicitly.

---

# 55. Error Mapping

Provider-specific errors shall map into stable TOVARYN error categories.

---

# 56. Preserve Provider Evidence

The integration layer may retain approved provider error/reference information for investigation.

---

# 57. Do Not Leak Provider Internals

Raw provider exceptions shall not be returned directly to end users or partners.

---

# 58. Sensitive Payloads

Integration logs shall not record full sensitive request/response payloads by default.

---

# 59. Payload Capture

Diagnostic payload capture, if required, shall be:

- Explicitly enabled
- access-controlled
- redacted
- time-limited
- classified

---

# 60. Webhooks from Providers

Inbound provider webhooks shall:

1. authenticate/verify sender.
2. validate payload.
3. deduplicate.
4. acknowledge appropriately.
5. process asynchronously where suitable.

---

# 61. Webhook Signature

Cryptographic webhook verification shall occur before trusting event contents.

---

# 62. Webhook Replay

Inbound webhook consumers shall account for duplicate/replayed delivery.

---

# 63. Event Timestamp

Provider timestamps shall not automatically replace TOVARYN received/processed timestamps.

Store both where material.

---

# 64. Outbound Webhooks

Partner-facing outbound webhooks shall follow `BOS-API-WEBHOOK-001`.

---

# 65. Asynchronous Integration

Long-running provider operations should use persistent operation state.

---

# 66. Queueing

Queues may decouple:

```text id="intimpl8"
TOVARYN Request
→ Durable Work Item
→ Integration Worker
→ External Provider
```

when the business workflow supports asynchronous execution.

---

# 67. Durable Financial Queues

A queue carrying financial commands shall have explicit:

- Persistence
- acknowledgement
- retry
- backup/recovery
- monitoring

requirements.

---

# 68. Cache Is Not Automatically a Queue

A cache technology used for durable financial work must be configured and operated according to queue durability requirements.

---

# 69. Queue Acknowledgement

A worker shall acknowledge a message only after reaching the appropriate durable processing point.

---

# 70. Worker Crash

Consumer design shall handle:

```text id="intimpl9"
Receive
→ External Call
→ Process Crashes
```

without uncontrolled duplicate financial execution.

---

# 71. Dead Letters

Failed integration messages should move to governed exception handling after retry exhaustion.

---

# 72. Dead-Letter Replay

Replay shall:

- preserve original message identity.
- create audit evidence.
- verify retry safety.

---

# 73. Integration State

Integration operations should expose states appropriate to the business.

Example:

```text id="intimpl10"
QUEUED
PROCESSING
COMPLETED
FAILED
UNKNOWN_OUTCOME
REQUIRES_REVIEW
```

---

# 74. Reconciliation

Integration architecture shall provide sufficient identifiers/evidence for reconciliation.

---

# 75. Reconciliation Input

Potential evidence:

- TOVARYN operation
- provider reference
- amount/currency
- account references
- timestamps
- final provider status

---

# 76. Integration Simulator

Critical adapters should support simulation or controlled test doubles.

---

# 77. Simulator Scenarios

At minimum, critical financial simulators should be able to represent:

```text id="intimpl11"
Success
Business Rejection
Authentication Failure
Timeout Before Processing
Timeout After Processing
Duplicate Request
Slow Response
Malformed Response
Status Enquiry
Reversal where applicable
```

---

# 78. Contract Tests

Adapters should use contract tests against:

- Provider sandbox
- simulator
- recorded approved schemas

as appropriate.

---

# 79. Certification

Where an external network/provider requires certification, certification evidence shall be retained.

---

# 80. Environment Isolation

Integration credentials and endpoints shall be environment-specific.

---

# 81. Production Guard

Non-production services should be technically prevented from calling production financial endpoints where feasible.

---

# 82. Configuration

Integration configuration shall be externalized.

Examples:

- Endpoint
- timeout
- credential reference
- retry policy
- feature/capability flags

---

# 83. Dynamic Configuration

Changes to high-risk integration settings may require maker-checker approval.

---

# 84. Integration Health

Integration health should expose:

- Availability
- latency
- error rate
- timeout rate
- circuit state
- queue depth

where applicable.

---

# 85. Business Health

Technical HTTP success alone does not prove business success.

Monitor business outcomes where appropriate.

---

# 86. Provider Dashboard

Operational dashboards may show:

```text id="intimpl12"
Request Volume
Success
Business Rejection
Technical Failure
Timeout
Unknown Outcome
Latency
```

---

# 87. Alerts

Alert on actionable integration failures, not every isolated provider error.

---

# 88. Unknown Outcome Queue

Unresolved financial outcomes should be visible to authorized operations/reconciliation users.

---

# 89. Runbook

Every critical integration shall have a runbook covering:

- Authentication failure
- provider outage
- timeout increase
- credential rotation
- certificate expiry
- unknown outcomes
- reconciliation
- recovery

---

# 90. Versioning

Provider API versions shall be explicitly tracked.

---

# 91. Provider Deprecation

When a provider deprecates an API:

1. assess impact.
2. implement replacement adapter behavior.
3. test.
4. migrate.
5. retire old version.

---

# 92. Integration Change

Provider changes shall not silently alter TOVARYN domain semantics.

---

# 93. Audit

Material integration actions shall preserve appropriate audit evidence.

---

# 94. Acceptance Criteria

Integration implementation is acceptable when:

1. provider-specific behavior is isolated behind governed adapters.
2. channels do not directly access the CBA/providers.
3. all external calls define timeouts.
4. retry safety is classified per operation.
5. ambiguous financial outcomes are explicitly modeled.
6. provider references and TOVARYN operation IDs support reconciliation.
7. credentials and production endpoints are environment-isolated.
8. queues carrying financial work have explicit durability guarantees.
9. integration health and business outcomes are observable.
10. critical adapters have simulator/contract testing and operational runbooks.
