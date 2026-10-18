---
id: BOS-API-ERR-001
title: API Standard Error Model
version: 1.0.0
status: Draft
owner: API Platform
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Standard Error Model

## 1. Purpose

This document defines the common API error contract across TOVARYN.

Its goals are to provide:

- Consistent machine handling
- Safe human-readable messages
- Stable error codes
- Correlation
- Detailed validation information
- Correct distinction between business and technical failure

---

# 2. Core Error Envelope

The standard error response shall conceptually use:

```json id="apierr1"
{
  "error": {
    "code": "BANKOS_CASE_INVALID_STATE",
    "category": "business_rejection",
    "message": "The case cannot be closed in its current state.",
    "correlation_id": "corr_123",
    "details": []
  }
}
```

---

# 3. Required Fields

Standard error object:

| Field | Required | Purpose |
|---|---:|---|
| `code` | Yes | Stable machine-readable TOVARYN error |
| `category` | Yes | Broad normalized failure class |
| `message` | Yes | Safe human-readable explanation |
| `correlation_id` | Yes where available | Support/investigation correlation |
| `details` | Optional | Structured contextual details |

---

# 4. Error Categories

Standard categories include:

```text id="apierr2"
validation
authentication
authorization
not_found
conflict
business_rejection
rate_limited
dependency_failure
timeout
unknown_outcome
internal_error
```

Domain-specific extensions require API governance approval.

---

# 5. Error Code Naming

Recommended code format:

```text id="apierr3"
BANKOS_<DOMAIN>_<CONDITION>
```

Examples:

```text id="apierr4"
BANKOS_AUTH_INVALID_TOKEN
BANKOS_CASE_INVALID_STATE
BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN
BANKOS_PARTNER_SUSPENDED
BANKOS_TRANSFER_OUTCOME_UNKNOWN
```

---

# 6. Code Stability

Once exposed to external consumers, error codes shall be treated as contract elements.

Changing human-readable text does not necessarily constitute a breaking change.

Changing machine meaning does.

---

# 7. Error Messages

Messages shall be:

- Concise
- Safe
- Understandable
- Consistent with actual certainty

---

# 8. Do Not Overstate Certainty

Bad:

```text id="apierr5"
"Transfer failed."
```

when TOVARYN only knows the provider timed out.

Better:

```text id="apierr6"
"The transfer outcome could not be confirmed."
```

---

# 9. Validation Errors

Validation errors shall identify invalid fields through structured details.

Example:

```json id="apierr7"
{
  "error": {
    "code": "BANKOS_VALIDATION_ERROR",
    "category": "validation",
    "message": "The request contains invalid fields.",
    "correlation_id": "corr_123",
    "details": [
      {
        "field": "amount",
        "code": "must_be_positive",
        "message": "Amount must be greater than zero."
      }
    ]
  }
}
```

---

# 10. Field Paths

Nested validation errors should use a consistent field-path convention.

Example:

```text id="apierr8"
beneficiary.bank_code
items[2].amount
```

---

# 11. Authentication Error

Example:

```json id="apierr9"
{
  "error": {
    "code": "BANKOS_AUTH_INVALID_TOKEN",
    "category": "authentication",
    "message": "Authentication is required.",
    "correlation_id": "..."
  }
}
```

---

# 12. Authorization Error

Example:

```json id="apierr10"
{
  "error": {
    "code": "BANKOS_AUTH_PERMISSION_DENIED",
    "category": "authorization",
    "message": "You are not authorized to perform this action.",
    "correlation_id": "..."
  }
}
```

---

# 13. Not Found Error

Example:

```json id="apierr11"
{
  "error": {
    "code": "BANKOS_CASE_NOT_FOUND",
    "category": "not_found",
    "message": "The requested case was not found.",
    "correlation_id": "..."
  }
}
```

---

# 14. Conflict Error

Used for current-state conflicts.

Example:

```json id="apierr12"
{
  "error": {
    "code": "BANKOS_RESOURCE_VERSION_CONFLICT",
    "category": "conflict",
    "message": "The resource has changed since it was last retrieved.",
    "correlation_id": "..."
  }
}
```

---

# 15. Business Rejection

Used when the system is functioning normally but business rules prevent the operation.

Example:

```json id="apierr13"
{
  "error": {
    "code": "BANKOS_ACCOUNT_NOT_ELIGIBLE",
    "category": "business_rejection",
    "message": "The account is not eligible for this operation.",
    "correlation_id": "..."
  }
}
```

---

# 16. Rate Limit Error

Example:

```json id="apierr14"
{
  "error": {
    "code": "BANKOS_RATE_LIMIT_EXCEEDED",
    "category": "rate_limited",
    "message": "The request rate limit has been exceeded.",
    "correlation_id": "..."
  }
}
```

---

# 17. Dependency Failure

Used when a required dependency failed in a way that produces a known technical failure state.

Example:

```json id="apierr15"
{
  "error": {
    "code": "BANKOS_PROVIDER_UNAVAILABLE",
    "category": "dependency_failure",
    "message": "A required service is temporarily unavailable.",
    "correlation_id": "..."
  }
}
```

---

# 18. Timeout Error

A timeout means a required response did not arrive in time.

It shall not imply final business failure unless the domain can prove that outcome.

---

# 19. Unknown Outcome Error

For financially significant ambiguous outcomes:

```json id="apierr16"
{
  "error": {
    "code": "BANKOS_TRANSFER_OUTCOME_UNKNOWN",
    "category": "unknown_outcome",
    "message": "The final outcome of the transfer could not be confirmed.",
    "correlation_id": "...",
    "details": [
      {
        "operation_reference": "trf_123"
      }
    ]
  }
}
```

---

# 20. Unknown Outcome Client Behavior

Clients receiving `unknown_outcome` shall not blindly resubmit the original financial instruction.

They should use:

- Operation status API
- Transaction enquiry
- reconciliation/support workflow

as defined by the specific API.

---

# 21. Internal Error

Unexpected errors shall use a safe generic message.

Example:

```json id="apierr17"
{
  "error": {
    "code": "BANKOS_INTERNAL_ERROR",
    "category": "internal_error",
    "message": "The request could not be completed.",
    "correlation_id": "..."
  }
}
```

---

# 22. Internal Details

Internal errors may have:

- Stack trace
- database error
- provider response
- internal host details

in controlled internal telemetry.

Those details shall not be returned in the public API payload.

---

# 23. HTTP Mapping

Recommended baseline:

| Category | Typical HTTP Status |
|---|---:|
| validation | 400 / 422 |
| authentication | 401 |
| authorization | 403 |
| not_found | 404 |
| conflict | 409 |
| business_rejection | 409 / 422 depending contract |
| rate_limited | 429 |
| dependency_failure | 502 / 503 |
| timeout | 504 / domain-specific response |
| unknown_outcome | operation-specific, commonly 409/202/5xx depending contract |
| internal_error | 500 |

The API specification shall define the exact status for each endpoint.

---

# 24. Status Code vs Business Meaning

HTTP status shall not be used as the only machine-readable indication of detailed business failure.

Clients shall use `error.code` and `error.category`.

---

# 25. 400 vs 422

A TOVARYN API family shall apply a consistent policy.

Recommended conceptual distinction:

```text id="apierr18"
400
→ malformed or structurally invalid request

422
→ structurally valid but semantically invalid request
```

If a specific API family chooses to use only `400`, it shall do so consistently.

---

# 26. Retry Metadata

Where safe, response metadata may indicate when a technical request can be retried.

Example:

```json id="apierr19"
{
  "error": {
    "code": "BANKOS_PROVIDER_RATE_LIMITED",
    "category": "rate_limited",
    "message": "The downstream provider is temporarily rate limited.",
    "correlation_id": "...",
    "details": [
      {
        "retry_after_seconds": 30
      }
    ]
  }
}
```

This shall not override operation-specific idempotency requirements.

---

# 27. Provider Error Codes

Provider-specific codes may be preserved internally or exposed in explicitly documented fields where partners genuinely require them.

TOVARYN clients should primarily depend on TOVARYN-normalized codes.

---

# 28. Bulk Operation Errors

Bulk operations shall return per-item outcome.

Conceptual:

```json id="apierr20"
{
  "results": [
    {
      "reference": "row_1",
      "status": "SUCCEEDED"
    },
    {
      "reference": "row_2",
      "status": "FAILED",
      "error": {
        "code": "BANKOS_CUSTOMER_NOT_FOUND",
        "category": "not_found",
        "message": "The customer was not found."
      }
    }
  ]
}
```

---

# 29. Partial Success

Bulk APIs shall not represent partial success as a single generic success without item outcomes.

---

# 30. Async Operation Errors

For accepted asynchronous work:

```text id="apierr21"
POST
→ 202 Accepted
```

A later operation resource may transition to:

```text id="apierr22"
FAILED
```

with a structured error object.

---

# 31. Error Object Reuse

The same standard error schema should be reused across:

- HTTP responses
- async operation failures
- webhook delivery records
- internal API contracts

where appropriate.

---

# 32. Error Localization

Machine-readable `code` shall remain stable regardless of UI language.

Localized presentation can be performed by clients or TOVARYN UI layers.

---

# 33. Sensitive Field Errors

Validation messages shall not echo secret or sensitive values.

Bad:

```text id="apierr23"
"Invalid PIN 9382."
```

Better:

```text id="apierr24"
"The supplied PIN is invalid."
```

---

# 34. Resource Concealment

Security policy may intentionally map some authorization failures to not-found errors.

The API shall not expose enough detail to defeat that policy.

---

# 35. Correlation

Every server-generated error should be correlated to logs/traces.

---

# 36. Error Documentation

OpenAPI shall document expected:

- Status codes
- error codes
- categories
- remediation where relevant

for high-value external APIs.

---

# 37. Error Registry

TOVARYN should maintain a central error-code registry.

Suggested fields:

```text id="apierr25"
code
domain
category
description
http_status
retry_semantics
owner
lifecycle
```

---

# 38. Duplicate Error Codes

Two domains shall not use the same error code for materially different conditions.

---

# 39. Deprecated Error Codes

Externally published error codes should follow deprecation policy before removal where clients may depend on them.

---

# 40. Error Contract Testing

Tests shall validate:

- Correct category
- correct code
- safe message
- correlation ID
- absence of stack traces

---

# 41. Acceptance Criteria

The API Error Model is acceptable when:

1. APIs use a consistent error envelope.
2. Machine-readable codes are stable.
3. Categories distinguish business, security, and technical failure.
4. Validation details are structured.
5. Stack traces and infrastructure details remain internal.
6. Unknown outcomes are represented explicitly.
7. Bulk APIs expose per-item failure.
8. Async failures reuse the standard error object.
9. Correlation is present.
10. Error codes can be centrally governed.
