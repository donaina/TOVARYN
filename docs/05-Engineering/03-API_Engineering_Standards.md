---
id: BOS-ENG-API-001
title: API Engineering Standards
version: 1.0.0
status: Draft
owner: Engineering & Architecture
category: Engineering
parent: TOVARYN Service Architecture
last_updated: 2026-09-21
---

# TOVARYN API Engineering Standards

## 1. Purpose

This document defines implementation standards for TOVARYN APIs.

It applies to:

- Internal service APIs
- Staff-facing APIs
- Customer-channel APIs
- Partner APIs
- Administrative APIs

unless a more specific contract explicitly overrides a rule.

---

# 2. API Principles

TOVARYN APIs shall be:

- Consistent
- Versioned
- Secure
- Explicit
- Idempotent where required
- Observable
- Documented
- Backward-compatible where practical

---

# 3. API Style

REST/HTTP may be used as the default synchronous service interface where appropriate.

Other styles may be used where justified, including:

- gRPC
- GraphQL
- Messaging

The architecture shall not force REST where another pattern clearly fits better.

---

# 4. OpenAPI

HTTP APIs intended for reuse shall maintain an OpenAPI specification.

The API specification should be treated as a governed contract.

---

# 5. Base Paths

Recommended conceptual format:

```text id="api1"
/api/v1/customers
/api/v1/cases
/api/v1/workflows
```

Exact gateway routing may vary.

---

# 6. Versioning

Breaking API changes shall require versioning or coordinated migration.

Preferred versioning:

- Major version in API contract/path
- Non-breaking changes within the version

Example:

```text id="api2"
/api/v1/partners
/api/v2/partners
```

---

# 7. Resource Naming

Resource paths should use nouns.

Prefer:

```text id="api3"
/customers
/customers/{customerId}/documents
```

Avoid RPC-like naming when normal resource semantics suffice:

```text id="api4"
/getCustomer
/createDocument
```

Action endpoints may be used when an operation does not map cleanly to CRUD.

---

# 8. HTTP Methods

Typical semantics:

- GET — Retrieve
- POST — Create or invoke action
- PUT — Full replacement where appropriate
- PATCH — Partial update
- DELETE — Delete/deactivate where semantics genuinely apply

---

# 9. Destructive DELETE

Do not use HTTP DELETE merely because a UI button says "remove."

Financial or regulated entities may require:

- Closure
- Deactivation
- Archival

rather than physical deletion.

---

# 10. HTTP Status Codes

APIs shall use meaningful HTTP status codes.

Typical examples:

- `200` — Successful retrieval/update
- `201` — Created
- `202` — Accepted for async processing
- `204` — Successful with no response body
- `400` — Invalid request
- `401` — Authentication required/invalid
- `403` — Authenticated but forbidden
- `404` — Resource not found or intentionally hidden
- `409` — State conflict
- `422` — Semantically invalid request where adopted
- `429` — Rate limited
- `500` — Unexpected internal error
- `502/503/504` — Relevant dependency/gateway failures where appropriate

Consistency shall be documented.

---

# 11. Error Envelope

TOVARYN APIs should use a standardized safe error structure.

Example:

```json id="api5"
{
  "error": {
    "code": "BANKOS_CASE_INVALID_STATE",
    "category": "business_rejection",
    "message": "The case cannot be closed in its current state.",
    "correlation_id": "2d95...",
    "details": []
  }
}
```

---

# 12. Error Code Stability

Machine-readable error codes shall be stable.

Clients shall not be forced to parse human-readable text to determine error type.

---

# 13. Internal Error Detail

Do not expose:

- Stack traces
- SQL
- Internal hostnames
- Secrets
- Provider credentials

through external API errors.

---

# 14. Validation Errors

Validation responses should identify eligible invalid fields.

Example:

```json id="api6"
{
  "error": {
    "code": "BANKOS_VALIDATION_ERROR",
    "category": "validation",
    "message": "The request contains invalid fields.",
    "correlation_id": "...",
    "details": [
      {
        "field": "amount",
        "code": "must_be_positive"
      }
    ]
  }
}
```

---

# 15. Identifiers

API resource identifiers shall use immutable technical IDs.

Display names shall not be treated as stable identifiers.

---

# 16. Dates and Times

API timestamps shall use an unambiguous ISO 8601 representation including timezone/UTC context.

Example:

```text id="api7"
2026-09-21T19:45:10Z
```

Date-only business values shall use date format:

```text id="api8"
2026-09-21
```

---

# 17. Money

Monetary fields shall contain explicit currency.

Example conceptual representation:

```json id="api9"
{
  "amount": "1250.50",
  "currency": "NGN"
}
```

String decimal or exact numeric representation shall be chosen consistently.

---

# 18. Pagination

Collection APIs expected to return large datasets shall use pagination.

Possible styles:

- Cursor
- Keyset
- Offset

Cursor/keyset pagination is generally preferred for large changing datasets.

---

# 19. Pagination Response

Conceptual response:

```json id="api10"
{
  "data": [],
  "page": {
    "next_cursor": "..."
  }
}
```

---

# 20. Filtering

Filtering parameters shall be:

- Documented
- Validated
- Bounded

Unrestricted arbitrary query languages shall not be exposed unintentionally.

---

# 21. Sorting

Allowed sort fields shall be explicitly supported.

Clients shall not be allowed to sort arbitrarily by internal database columns.

---

# 22. Search

Search endpoints shall distinguish between:

- Exact identifier lookup
- Filtered listing
- Full-text search

where semantics differ.

---

# 23. Request Size

Endpoints shall define sensible request-size limits.

Upload endpoints shall have explicit file limits.

---

# 24. Response Size

Large datasets shall use pagination, streaming, async exports, or file generation rather than giant synchronous responses.

---

# 25. Idempotency

## BANKOS-API-101 — Idempotency Key

POST operations that may produce duplicate financial or external side effects should support an idempotency mechanism.

Conceptual header:

```text id="api11"
Idempotency-Key: <client-generated-key>
```

---

## BANKOS-API-102 — Same Key / Same Request

Repeating the same eligible request with the same idempotency key should return the original effective outcome.

---

## BANKOS-API-103 — Same Key / Different Request

Reusing an existing key with materially different request data shall return a conflict/error.

---

# 26. Correlation

Clients may provide or TOVARYN may generate a correlation identifier.

Conceptual header:

```text id="api12"
X-Correlation-ID
```

The exact standard shall be consistent across APIs.

---

# 27. Authentication

Every protected API shall define authentication requirements.

Potential methods include:

- OAuth access token
- service token
- mTLS
- authenticated session

---

# 28. Authorization

Authentication does not imply authorization.

Domain services shall verify:

- Permission
- Scope
- Tenant
- Partner
- Resource context

---

# 29. Partner APIs

Partner APIs shall additionally enforce:

- Partner entitlement
- Application identity
- environment
- rate limit
- product entitlement

---

# 30. Administrative APIs

Administrative APIs shall require stricter permissions and should not be publicly exposed unnecessarily.

---

# 31. Rate Limits

Public and partner APIs shall support rate controls appropriate to risk and capacity.

Rate-limit behavior shall be documented.

---

# 32. API Timeouts

Clients and gateways shall use finite timeouts.

Long-running operations should return `202 Accepted` or equivalent async patterns.

---

# 33. Async Operations

For long-running work:

```text id="api13"
POST /reports
       ↓
202 Accepted
       ↓
job_id
       ↓
GET /reports/{job_id}
```

or equivalent event/callback patterns.

---

# 34. Async Status

Status models should distinguish:

- Pending
- Running
- Successful
- Failed
- Cancelled
- Unknown where relevant

---

# 35. Optimistic Concurrency

APIs updating concurrently editable resources may use:

- Version fields
- ETags
- If-Match

to prevent lost updates.

---

# 36. Partial Updates

PATCH behavior shall clearly define whether omitted fields mean:

- Unchanged
- Null
- Removed

Ambiguity is prohibited.

---

# 37. Null Handling

API schemas shall clearly distinguish:

- Required
- Optional
- Nullable

---

# 38. Enum Evolution

Clients should be resilient to future enum values where contracts permit extension.

Breaking enum changes shall follow versioning policy.

---

# 39. Bulk Operations

Bulk APIs shall define:

- Maximum batch size
- Partial failure behavior
- idempotency
- result per item

---

# 40. Partial Failure

A bulk request shall not hide which individual records succeeded or failed.

---

# 41. Sensitive Responses

Response payloads shall minimize sensitive information.

Use masked values where full data is unnecessary.

---

# 42. File APIs

File download APIs shall enforce authorization on every request.

Do not rely solely on obscurity of object URLs.

---

# 43. Signed URLs

Temporary signed URLs may be used for object access.

They shall have:

- Limited expiry
- limited scope
- authorization before issuance

---

# 44. Caching Headers

Sensitive authenticated responses should not accidentally be cached by public intermediaries.

Caching behavior shall be explicit.

---

# 45. API Documentation

Every production API should document:

- Purpose
- authentication
- authorization
- request
- response
- errors
- pagination
- idempotency
- examples

---

# 46. Examples

Documentation examples shall not contain:

- Real customer data
- Production credentials
- live secrets

---

# 47. Deprecation

Deprecated APIs shall communicate:

- Replacement
- deprecation date
- expected removal date where known
- migration guidance

---

# 48. Breaking Changes

Breaking changes include:

- Removing required behavior
- Renaming fields
- Changing field type
- changing semantics
- tightening validation incompatibly
- removing enum values

---

# 49. Non-Breaking Changes

Usually non-breaking:

- Adding optional response fields
- adding optional request fields
- adding new endpoints

provided consumers are expected to ignore unknown fields.

---

# 50. API Contract Testing

Provider and consumer contract tests should verify critical interfaces.

---

# 51. API Security Testing

Critical APIs shall test:

- Missing authentication
- Invalid token
- wrong tenant
- wrong partner
- insufficient role
- object-level authorization
- invalid input
- rate limiting

---

# 52. API Observability

Metrics should include:

- Request rate
- status-code rate
- latency
- authentication failures
- authorization failures
- rate limiting
- dependency errors

---

# 53. Audit

Sensitive API actions shall produce appropriate business/security audit events separate from ordinary access logs.

---

# 54. Public API Compatibility

BaaS and externally published APIs require stronger backward-compatibility discipline than private internal APIs.

---

# 55. Internal API Evolution

Internal APIs may evolve more rapidly but shall still avoid hidden breaking changes across independently deployed services.

---

# 56. API Ownership

Every API shall have:

- Domain owner
- engineering owner
- documentation
- lifecycle status

---

# 57. API Acceptance Criteria

API Engineering Standards are adopted when:

1. Reusable APIs have explicit contracts.
2. Breaking changes are versioned.
3. Errors use stable machine-readable codes.
4. Money and time are represented safely.
5. Large collections are paginated.
6. High-risk POST operations consider idempotency.
7. Authorization is enforced server-side.
8. Long-running work uses async patterns.
9. API behavior is observable.
10. Critical APIs have contract and authorization tests.
