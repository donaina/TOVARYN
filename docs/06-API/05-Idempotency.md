---
id: BOS-API-IDEM-001
title: API Idempotency
version: 1.0.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Idempotency

## 1. Purpose

This document defines how TOVARYN APIs prevent unsafe duplicate effects when the same operation is submitted more than once.

Idempotency is especially important for:

- Transfers
- Payment initiation
- Account creation
- Card issuance
- Partner operations
- Webhook-triggered commands
- Any command that may be retried by clients, gateways, workers, or infrastructure

The objective is to ensure that duplicate delivery does not create duplicate business effects.

---

# 2. Core Principle

> The same logical command, submitted repeatedly with the same valid idempotency key, shall not create repeated business side effects.

---

# 3. Idempotency vs Retry

Idempotency enables safer retries.

It does not mean every failed or timed-out request should be retried automatically.

Particularly:

```text id="idem1"
Timeout
≠
Confirmed Failure
```

---

# 4. Eligible Endpoints

Idempotency should be considered for state-changing endpoints where duplicates are unsafe.

Examples:

```text id="idem2"
POST /transfers
POST /accounts
POST /cards
POST /partners
POST /payouts
```

---

# 5. Idempotency Header

Recommended header:

```text id="idem3"
Idempotency-Key: <client-generated-key>
```

---

# 6. Key Requirements

An idempotency key shall be:

- Unique within its defined scope
- Stable for retries of the same logical request
- Generated before the request is sent

---

# 7. Key Scope

The effective key scope shall include enough context to avoid collisions.

Conceptually:

```text id="idem4"
tenant
+
client/application
+
operation
+
idempotency_key
```

---

# 8. Same Key, Same Request

When a client repeats the same eligible operation using:

- Same idempotency key
- Semantically same request

TOVARYN should return the same effective operation result or current operation reference.

---

# 9. Same Key, Different Request

Reusing an existing key with materially different request data shall fail.

Recommended error:

```text id="idem5"
409 Conflict
BANKOS_IDEMPOTENCY_KEY_REUSED
```

---

# 10. Request Fingerprint

TOVARYN may calculate a request fingerprint from canonicalized relevant request fields.

Conceptual record:

```text id="idem6"
key
operation
scope
request_hash
status
response_reference
created_at
expires_at
```

---

# 11. Canonicalization

Request fingerprinting shall avoid accidental mismatch caused only by irrelevant serialization differences.

For example:

```text id="idem7"
{
  "amount": "100.00",
  "currency": "NGN"
}
```

and an equivalent representation may require canonical normalization before hashing if the contract permits both.

---

# 12. In-Progress Request

When the same key is received while the original request is still processing, TOVARYN shall not start another independent execution.

Possible response:

```text id="idem8"
202 Accepted
```

with the original operation reference.

---

# 13. Successful Original Request

A repeated request after successful completion should return:

- Original result
- original resource
- or stable operation reference

according to endpoint contract.

---

# 14. Failed Original Request

Idempotency behavior after failure depends on failure finality.

TOVARYN shall distinguish:

- Definitive failure
- retryable technical failure
- unknown outcome

---

# 15. Definitive Failure

Where an operation definitely did not execute, the API may permit controlled retry according to contract.

---

# 16. Unknown Outcome

If the original operation outcome is unknown, the idempotency record shall preserve that ambiguity.

The same key shall not start a fresh financial operation.

Instead:

```text id="idem9"
Original Operation
→ UNKNOWN
→ Status Enquiry
→ Reconciliation
→ Final Resolution
```

---

# 17. External Provider Idempotency

If an external provider supports its own idempotency/reference mechanism, TOVARYN should propagate a stable external operation reference where appropriate.

Internal and provider idempotency shall not be assumed identical.

---

# 18. Provider Without Idempotency

Where a provider lacks idempotency support, TOVARYN shall use additional controls such as:

- Stable transaction reference
- status enquiry
- deduplication
- reconciliation

---

# 19. Idempotency Persistence

Idempotency state shall use durable persistence where losing it could permit duplicate material effects.

A volatile cache alone is insufficient for high-risk financial idempotency.

---

# 20. Retention

Idempotency records shall have a retention window appropriate to:

- Client retry behavior
- financial settlement period
- provider behavior
- dispute/investigation needs

No universal duration is imposed.

---

# 21. Expired Key

Once a key has expired, reuse behavior shall be documented.

For high-risk operations, clients should generate a new key for a genuinely new request.

---

# 22. Key Format

TOVARYN should treat idempotency keys as opaque strings.

Recommended characteristics:

- High uniqueness
- bounded length
- safe character set

UUID-style keys are suitable but not mandatory.

---

# 23. Key Length

The API shall enforce maximum length.

Unbounded arbitrary key values are prohibited.

---

# 24. Key Logging

Idempotency keys may be logged if they are not treated as secrets.

They should still be handled as operational identifiers and not used to expose sensitive context.

---

# 25. Idempotency Response Metadata

The API may return a header or field indicating a replayed request.

Conceptual:

```text id="idem10"
Idempotency-Replayed: true
```

if the convention is adopted.

---

# 26. Resource Creation

For resource creation:

```text id="idem11"
POST /customers
```

repeated execution with the same key shall not create multiple customers.

---

# 27. Transfer Example

First request:

```http id="idem12"
POST /api/v1/transfers
Idempotency-Key: 36f4...

{
  "source_account_id": "acc_1",
  "destination_account": "0123456789",
  "amount": "10000.00",
  "currency": "NGN"
}
```

Possible first response:

```json id="idem13"
{
  "id": "trf_123",
  "status": "PENDING"
}
```

A repeat with the same key and request shall refer to `trf_123`, not create `trf_124`.

---

# 28. Client Responsibility

Clients shall reuse the same key when retrying the same logical operation.

Clients shall use a new key for a genuinely new operation.

---

# 29. Gateway Responsibility

API gateways shall not generate new idempotency keys during transparent retries of client requests if doing so would defeat deduplication.

---

# 30. Service Responsibility

The domain service responsible for the business effect should own or reliably participate in the final idempotency decision.

Gateway-only deduplication is insufficient for critical business operations.

---

# 31. Concurrent Duplicate Requests

TOVARYN shall safely handle two requests with the same key arriving simultaneously.

This normally requires:

- Unique constraint
- atomic claim
- lock
- transactional state

---

# 32. Idempotency and Database Transactions

Creation of the idempotency record and local business state should be coordinated atomically where necessary.

---

# 33. Idempotency and Async Operations

An idempotent async request should map duplicate submissions to the same operation resource.

---

# 34. Idempotency and Webhooks

Inbound webhook consumers should deduplicate based on:

- Delivery ID
- event ID
- provider reference

depending on provider contract.

---

# 35. Bulk Operations

Bulk idempotency shall define whether the key applies to:

- Entire batch
- individual items
- both

---

# 36. Partial Bulk Retry

If a batch partially succeeds, retry behavior shall avoid repeating already successful items.

---

# 37. Security

Idempotency keys do not authenticate requests.

Possession of a key shall not grant access to the underlying operation.

---

# 38. Tenant Isolation

A key used by Tenant A shall not collide with or expose the operation of Tenant B.

---

# 39. Partner Isolation

The same principle applies between BaaS partner applications.

---

# 40. Observability

Metrics should include:

- Idempotent requests
- replay hits
- key conflicts
- in-progress duplicates
- unknown-outcome records

---

# 41. Audit

Material idempotent operations should preserve:

- Key/reference
- original request time
- original result
- replay attempt

where useful for investigation.

---

# 42. Error Codes

Recommended codes may include:

```text id="idem14"
BANKOS_IDEMPOTENCY_KEY_REQUIRED
BANKOS_IDEMPOTENCY_KEY_INVALID
BANKOS_IDEMPOTENCY_KEY_REUSED
BANKOS_IDEMPOTENCY_OPERATION_IN_PROGRESS
BANKOS_IDEMPOTENCY_RECORD_EXPIRED
```

---

# 43. OpenAPI

Endpoints requiring idempotency shall document the header explicitly in OpenAPI.

---

# 44. Testing

Tests shall cover:

1. Original request
2. exact retry
3. same key/different payload
4. concurrent duplicates
5. unknown outcome
6. expired key
7. tenant isolation

---

# 45. Acceptance Criteria

API idempotency is acceptable when:

1. Duplicate-sensitive endpoints identify idempotency requirements.
2. Key scope prevents tenant/client collisions.
3. Same key/same request does not duplicate effects.
4. Same key/different request fails.
5. Concurrent duplicates are safe.
6. Unknown outcomes are preserved.
7. High-risk idempotency state is durable.
8. External provider behavior is accounted for.
9. APIs document idempotency semantics.
10. Automated tests cover duplicate and ambiguous scenarios.
