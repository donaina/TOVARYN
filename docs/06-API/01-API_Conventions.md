---
id: BOS-API-CONV-001
title: TOVARYN API Conventions
version: 1.0.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-27
---

# TOVARYN API Conventions

This document carries sections 4 onward from the original combined API documentation draft.

---

# 4. Base API Principles

TOVARYN APIs shall be:

- Versioned
- Authenticated where protected
- authorized
- documented
- observable
- tenant-aware where applicable
- consistent in error behavior
- explicit about idempotency
- explicit about async processing

---

# 5. API Base Path

Recommended HTTP contract pattern:

```text id="apiindex3"
/api/v1/<resource>
```

Examples:

```text id="apiindex4"
/api/v1/customers
/api/v1/cases
/api/v1/workflows
/api/v1/partners
```

Gateway routing may add public prefixes without changing the logical resource model.

---

# 6. Resource Naming

Resources shall use plural nouns where applicable.

Preferred:

```text id="apiindex5"
/customers
/cases
/documents
/partners
```

---

# 7. Resource Hierarchy

Use nested resources only when ownership/context is meaningful.

Example:

```text id="apiindex6"
/customers/{customer_id}/documents
```

Avoid excessive nesting such as:

```text id="apiindex7"
/tenants/{tenant}/branches/{branch}/customers/{customer}/cases/{case}/documents
```

when IDs already establish required context.

---

# 8. Actions

When a business operation does not map naturally to CRUD, explicit actions are allowed.

Examples:

```text id="apiindex8"
POST /workflows/{id}/approve
POST /cases/{id}/close
POST /partners/{id}/suspend
```

Action semantics shall remain domain-oriented.

---

# 9. HTTP Methods

Standard meaning:

```text id="apiindex9"
GET
→ Retrieve without intended state mutation.

POST
→ Create a resource or perform an explicit command.

PUT
→ Replace an addressable resource where supported.

PATCH
→ Apply a partial update.

DELETE
→ Remove only where true deletion semantics exist.
```

---

# 10. Resource Creation

Successful synchronous creation should normally return:

```text id="apiindex10"
201 Created
```

with the created resource or a useful representation/reference.

---

# 11. Long-Running Creation

Long-running processing may return:

```text id="apiindex11"
202 Accepted
```

with an operation resource.

---

# 12. Representation Envelope

TOVARYN may return a direct resource representation:

```json id="apiindex12"
{
  "id": "case_123",
  "status": "OPEN"
}
```

Collection and metadata envelopes shall follow common documented patterns.

---

# 13. Collection Envelope

Recommended conceptual representation:

```json id="apiindex13"
{
  "data": [
    {
      "id": "case_123"
    }
  ],
  "page": {
    "next_cursor": "..."
  }
}
```

---

# 14. Field Naming

JSON field names should use:

```text id="apiindex14"
snake_case
```

unless an ADR selects another platform-wide standard.

Example:

```json id="apiindex15"
{
  "customer_id": "...",
  "created_at": "...",
  "business_date": "..."
}
```

Consistency across TOVARYN is more important than the specific convention.

---

# 15. Identifiers

Resource identifiers shall be:

- Stable
- opaque where appropriate
- immutable

Clients should not derive business meaning from the format of IDs unless contractually documented.

---

# 16. Identifier Examples

Conceptual prefixed IDs may improve operations:

```text id="apiindex16"
cus_...
case_...
wf_...
ptr_...
```

Use of prefixed identifiers remains an implementation decision and should be standardized if adopted.

---

# 17. Timestamps

Timestamps shall use ISO 8601 with explicit offset or `Z`.

Example:

```text id="apiindex17"
2026-09-24T14:52:30Z
```

---

# 18. Dates

Date-only fields shall use:

```text id="apiindex18"
YYYY-MM-DD
```

---

# 19. Time Zones

APIs shall not return ambiguous local timestamps.

---

# 20. Business Date

Business date shall be represented separately from timestamp.

Example:

```json id="apiindex19"
{
  "created_at": "2026-09-24T21:35:10Z",
  "business_date": "2026-09-25"
}
```

where the banking system has advanced business date.

---

# 21. Monetary Representation

A monetary value shall include:

- Amount
- Currency

Recommended conceptual representation:

```json id="apiindex20"
{
  "amount": "175000.50",
  "currency": "NGN"
}
```

Amount shall use exact decimal semantics.

---

# 22. Percentage / Rate Representation

Rates shall explicitly define whether they are represented as:

- Percentage
- Decimal ratio
- Basis points

Do not expose an undocumented value such as:

```text id="apiindex21"
0.16
```

where consumers cannot know whether it means:

- `0.16%`
- `16%`

---

# 23. Boolean Fields

Use actual boolean values:

```json id="apiindex22"
{
  "requires_approval": true
}
```

not:

```json id="apiindex23"
{
  "requires_approval": "yes"
}
```

---

# 24. Enum Values

Enum values should use stable machine-readable names.

Example:

```text id="apiindex24"
PENDING
APPROVED
REJECTED
```

The display label may be localized separately.

---

# 25. Null

`null` shall represent an intentionally absent value.

It shall not be used interchangeably with:

- Empty string
- Zero
- Unknown
- Not applicable

without documented semantics.

---

# 26. Optional Fields

OpenAPI schemas shall distinguish:

- Required
- Optional
- Nullable

---

# 27. Request Validation

Invalid request data shall return a standardized validation error.

---

# 28. Unknown Fields

Default behavior for unknown request fields shall be documented.

For sensitive command APIs, strict schema validation may reject unknown fields.

---

# 29. Read-Only Fields

Fields such as:

- `created_at`
- `created_by`
- server-generated IDs

shall be documented as read-only.

---

# 30. Immutable Fields

APIs shall not allow modification of immutable business identifiers.

---

# 31. Correlation Header

Recommended header:

```text id="apiindex25"
X-Correlation-ID
```

TOVARYN shall generate one when absent.

Exact header naming may be finalized in API conventions.

---

# 32. Request ID

A gateway or service may also generate a request-specific ID distinct from the journey-level correlation ID.

---

# 33. Tenant Context

Tenant context shall normally derive from authenticated identity or trusted routing configuration rather than arbitrary caller input.

---

# 34. Tenant Headers

If explicit tenant headers are supported for privileged multi-tenant users, they shall be validated against the authenticated identity's tenant grants.

---

# 35. Partner Context

Partner API context shall derive from the authenticated application and entitlement configuration.

---

# 36. Authentication

Protected APIs shall declare their required security scheme in OpenAPI.

---

# 37. Authorization

API documentation shall identify required logical permission/scope where practical.

Example:

```text id="apiindex26"
Required Permission:
case.close
```

---

# 38. Sensitive Fields

API responses shall minimize sensitive fields.

Consumers shall not receive fields merely because they exist in the database model.

---

# 39. Masked Fields

Example:

```json id="apiindex27"
{
  "card_number_masked": "**** **** **** 1234"
}
```

Full values shall only be exposed where explicitly permitted.

---

# 40. HTTP Status Semantics

Standard contract:

| Status | Meaning |
|---|---|
| 200 | Successful operation |
| 201 | Resource created |
| 202 | Async operation accepted |
| 204 | Successful operation with no body |
| 400 | Invalid request |
| 401 | Authentication failure |
| 403 | Authorization failure |
| 404 | Not found / protected non-disclosure |
| 409 | State/conflict error |
| 422 | Semantic validation where adopted |
| 429 | Rate limited |
| 500 | Unexpected internal failure |
| 503 | Temporarily unavailable where appropriate |

---

# 41. Business Error vs HTTP Status

HTTP status alone shall not be the machine contract for detailed business errors.

The response shall include a stable error code.

---

# 42. Error Contract

Conceptual:

```json id="apiindex28"
{
  "error": {
    "code": "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN",
    "category": "authorization",
    "message": "You cannot approve this request.",
    "correlation_id": "...",
    "details": []
  }
}
```

---

# 43. Idempotency

Endpoints requiring duplicate protection shall explicitly declare support for an idempotency key.

Recommended conceptual header:

```text id="apiindex29"
Idempotency-Key
```

---

# 44. Pagination

Large collections shall use pagination.

Cursor-based pagination is preferred for high-volume, changing datasets unless another model better fits the use case.

---

# 45. Filtering

Documented filters may use query parameters:

```text id="apiindex30"
GET /cases?status=OPEN&priority=HIGH
```

---

# 46. Sorting

Sorting shall only permit documented fields.

Example:

```text id="apiindex31"
?sort=-created_at
```

if this syntax is formally adopted.

---

# 47. Field Expansion

TOVARYN should avoid giant resource responses.

Where useful, optional expansion may be offered:

```text id="apiindex32"
?expand=customer
```

Expansion shall remain authorization-aware.

---

# 48. Partial Responses

Field selection may be supported for selected high-volume APIs.

If supported, it shall not permit bypassing field-level authorization.

---

# 49. Async Operation Pattern

Recommended pattern:

```text id="apiindex33"
POST /reports
→ 202

{
  "operation_id": "op_123",
  "status": "PENDING"
}
```

Then:

```text id="apiindex34"
GET /operations/op_123
```

---

# 50. Operation Status

Recommended generic statuses:

```text id="apiindex35"
PENDING
RUNNING
SUCCEEDED
FAILED
CANCELLED
UNKNOWN
```

Domain APIs may use more specific states where required.

---

# 51. Bulk API Pattern

Bulk APIs shall define per-item result.

Example:

```json id="apiindex36"
{
  "results": [
    {
      "reference": "1",
      "status": "SUCCEEDED"
    },
    {
      "reference": "2",
      "status": "FAILED",
      "error": {
        "code": "BANKOS_INVALID_STATE"
      }
    }
  ]
}
```

---

# 52. Bulk Atomicity

Bulk operations shall explicitly state whether they are:

- All-or-nothing
- independently processed
- partially successful

---

# 53. API Limits

Each API may define:

- Maximum page size
- maximum bulk size
- maximum payload size
- maximum file size

Limits shall be documented.

---

# 54. File Uploads

File endpoints should use controlled multipart or pre-signed upload patterns.

Authorization shall happen before access is granted.

---

# 55. File Downloads

Temporary signed URLs may be used after authorization.

Signed URLs shall be:

- Short-lived
- resource-specific
- permission-derived

---

# 56. Rate Limiting

Rate-limit responses shall use:

```text id="apiindex37"
429 Too Many Requests
```

and may expose safe retry metadata.

---

# 57. Retry-After

Where meaningful:

```text id="apiindex38"
Retry-After
```

may indicate when the client should retry.

This does not mean retry is automatically safe for financially material operations.

---

# 58. API Security

Public and partner APIs shall use:

- TLS
- authentication
- authorization
- validation
- rate controls
- observability

---

# 59. OpenAPI Governance

Each reusable API shall maintain an OpenAPI contract defining:

- Endpoints
- schemas
- security
- errors
- examples

---

# 60. API Lifecycle

APIs shall have lifecycle status:

```text id="apiindex39"
Experimental
Active
Deprecated
Retired
```

---

# 61. Deprecation

Deprecated APIs shall identify:

- Replacement
- deprecation date
- migration guidance
- retirement date where approved

---

# 62. Internal vs Partner Stability

Internal APIs may evolve faster.

Partner APIs require stronger compatibility guarantees.

---

# 63. API Ownership

Every API shall identify:

- Domain
- technical owner
- lifecycle
- version

---

# 64. Contract Testing

Critical APIs shall have automated contract validation.

---

# 65. API Observability

Operational metrics shall include:

- Request volume
- latency
- status
- error category
- auth failure
- rate limit

---

# 66. API Acceptance Criteria

The TOVARYN API foundation is acceptable when:

1. API categories are clear.
2. Resources use consistent naming.
3. Money, dates, and timestamps have stable representations.
4. Errors use stable codes.
5. Authentication and authorization are explicit.
6. Pagination is used for large collections.
7. Duplicate-sensitive APIs support idempotency.
8. Async operations expose queryable state.
9. Contracts are represented through OpenAPI.
10. Public/partner APIs have explicit lifecycle and compatibility rules.
