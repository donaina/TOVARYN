---
id: BOS-ENG-ERR-001
title: Error Handling Standards
version: 1.0.0
status: Draft
owner: Engineering
category: Engineering
parent: TOVARYN Engineering Principles
last_updated: 2026-09-24
---

# TOVARYN Error Handling Standards

## 1. Purpose

This document defines how TOVARYN detects, classifies, propagates, exposes, logs, retries, and recovers from errors.

The goal is to ensure that an error communicates the actual system state rather than reducing every failure to:

```text id="err1"
Something went wrong.
```

---

# 2. Error Principles

## ERR-PRN-001 — Errors Are Part of the Contract

Failure behavior shall be designed, not improvised.

## ERR-PRN-002 — Preserve Meaning

Do not collapse different failure types into a generic error when callers need to respond differently.

## ERR-PRN-003 — Safe External Detail

Clients receive enough information to act, but not internal secrets or infrastructure details.

## ERR-PRN-004 — Preserve Root Cause

Internal diagnostics shall retain the underlying cause.

## ERR-PRN-005 — Unknown Is a Valid State

A financially ambiguous outcome shall remain explicit.

---

# 3. Standard Error Categories

TOVARYN shall support normalized categories such as:

```text id="err2"
VALIDATION
AUTHENTICATION
AUTHORIZATION
NOT_FOUND
CONFLICT
BUSINESS_REJECTION
RATE_LIMITED
DEPENDENCY_FAILURE
TIMEOUT
UNKNOWN_OUTCOME
INTERNAL_ERROR
```

Additional domain-specific categories may exist.

---

# 4. Validation Error

Used when request input is structurally or semantically invalid.

Examples:

- Missing required field
- invalid date
- unsupported currency
- invalid status transition request

---

# 5. Authentication Error

Used when the caller's identity cannot be established.

Examples:

- Missing token
- invalid signature
- expired session

---

# 6. Authorization Error

Used when the caller is authenticated but lacks required authority.

Examples:

- Missing permission
- wrong tenant
- wrong partner
- inaccessible resource

---

# 7. Not Found

Used when the requested resource cannot be located or when intentionally hiding resource existence is part of security behavior.

---

# 8. Conflict

Used when the request conflicts with current state.

Examples:

- Duplicate unique value
- optimistic concurrency failure
- idempotency key reused with different request
- resource already closed

---

# 9. Business Rejection

Used when:

- Request is technically valid
- system is functioning
- business policy rejects the action

Examples:

- Product not eligible
- approval threshold not met
- account state does not allow requested operation

---

# 10. Rate Limit

Used when a caller exceeds configured capacity or abuse limits.

---

# 11. Dependency Failure

Used when a required downstream dependency fails before a reliable business outcome is reached.

---

# 12. Timeout

A timeout means:

> TOVARYN did not receive the required response within the configured time.

It does not automatically mean:

> The external operation did not happen.

---

# 13. Unknown Outcome

## BANKOS-ERR-101 — Unknown Outcome

Use `UNKNOWN_OUTCOME` when TOVARYN cannot reliably determine whether an external side effect completed.

This is particularly important for:

- Transfers
- account operations
- card operations
- external financial instructions

---

# 14. Internal Error

Used for unexpected application failures that are not safely classifiable into another category.

---

# 15. Error Code

Every stable externally consumable error should have a machine-readable code.

Example:

```text id="err3"
BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN
```

---

# 16. Error Code Naming

Recommended format:

```text id="err4"
BANKOS_<DOMAIN>_<SPECIFIC_CONDITION>
```

---

# 17. Error Envelope

Standard conceptual HTTP response:

```json id="err5"
{
  "error": {
    "code": "BANKOS_PARTNER_NOT_ACTIVE",
    "category": "business_rejection",
    "message": "The partner is not active.",
    "correlation_id": "abc123",
    "details": []
  }
}
```

---

# 18. Human Message

Human-facing error messages shall:

- Be understandable
- Avoid exposing implementation details
- avoid claiming facts not known

---

# 19. Error Details

Structured details may identify:

- Invalid field
- validation rule
- conflicting version
- safe remediation information

---

# 20. Correlation ID

Externally visible errors shall include a correlation identifier where supported.

---

# 21. Stack Traces

Stack traces are internal diagnostic information.

They shall not be returned to ordinary API consumers.

---

# 22. Internal Exception Chaining

When translating an error, preserve the original cause where the language/runtime supports it.

---

# 23. Infrastructure Translation

Low-level errors shall be translated into domain or platform meaning.

Example:

```text id="err6"
ECONNREFUSED
→ DependencyUnavailable

SQL unique violation
→ Conflict
```

when semantically correct.

---

# 24. Do Not Over-Translate

Do not incorrectly translate every database error into `NOT_FOUND`, or every HTTP 500 from a provider into `BUSINESS_REJECTION`.

---

# 25. Provider Errors

Integration adapters shall normalize provider errors.

The normalized result should preserve:

- Provider reference
- provider code where useful internally
- TOVARYN category
- retryability
- finality

---

# 26. Retryable Metadata

Internal errors may expose metadata such as:

```text id="err7"
retryable: true
```

for internal orchestration.

External APIs shall not blindly instruct clients to retry dangerous operations without idempotency.

---

# 27. Retry Decision

Retry policy shall depend on error category.

Conceptual:

| Error | Automatic Retry |
|---|---|
| Validation | No |
| Authentication | No |
| Authorization | No |
| Business rejection | No |
| Transient dependency | Maybe |
| Timeout | Depends |
| Unknown outcome | No blind retry |

---

# 28. Unknown Outcome Recovery

For unknown financial outcomes, preferred handling:

```text id="err8"
Unknown Outcome
     ↓
Status Enquiry
     ↓
Reconciliation
     ↓
Manual Investigation
```

---

# 29. Error Persistence

Long-running workflows or async jobs shall persist significant failure state rather than only logging it.

---

# 30. Queue Failure

Queue consumers shall distinguish:

- Retryable processing error
- permanent invalid message
- poison message

---

# 31. DLQ

Permanent or exhausted failures shall move into an operationally visible failure path.

---

# 32. Partial Failure

Bulk operations shall report per-item outcomes.

Example:

```json id="err9"
{
  "results": [
    {
      "id": "1",
      "status": "success"
    },
    {
      "id": "2",
      "status": "failed",
      "error_code": "BANKOS_INVALID_STATE"
    }
  ]
}
```

---

# 33. Async API Failure

A `202 Accepted` response only means work was accepted.

Final job state shall later expose success or failure independently.

---

# 34. Workflow Failure

Workflow automated actions shall record:

- Failing step
- error category
- retry state
- escalation state

---

# 35. User-Facing Error Design

UI should map technical errors to appropriate UX.

Example:

```text id="err10"
Dependency timeout
→ "This service is temporarily unavailable. Your request has not been confirmed."
```

rather than:

```text id="err11"
"Transfer failed"
```

when the outcome is unknown.

---

# 36. Sensitive Errors

Authentication flows should avoid unnecessarily revealing whether:

- User exists
- account is valid
- a particular customer record exists

where such disclosure creates security risk.

---

# 37. Error Logging

Error logs should include:

- Service
- operation
- category
- code
- correlation ID
- safe context
- stack/cause where appropriate

---

# 38. Expected Business Errors

Expected business rejection does not necessarily require `ERROR` log severity.

It may be an `INFO` or `WARN` depending on operational significance.

---

# 39. Alerting

Not every exception should generate an alert.

Alert when an error indicates:

- Service degradation
- sustained elevated failure
- critical business risk
- unknown financial outcomes
- unrecoverable backlog

---

# 40. Error Metrics

Metrics should aggregate errors by bounded categories and codes.

Avoid high-cardinality exception messages as metric labels.

---

# 41. Database Errors

Database errors shall distinguish where possible:

- Conflict
- timeout
- unavailable
- deadlock
- constraint violation

---

# 42. Deadlocks

Deadlocks may be retried when:

- Operation is safe
- attempt count is bounded

---

# 43. Concurrency Errors

Optimistic concurrency conflict should normally return a conflict requiring the caller to re-read/retry intentionally.

---

# 44. Timeouts

Timeout errors shall identify internally:

- Dependency
- operation
- configured timeout
- elapsed duration

without exposing unnecessary infrastructure detail externally.

---

# 45. Cancellation

Cancellation requested by a user/system shall not be misclassified as unexpected failure.

---

# 46. Validation Detail

Validation errors should identify fields without echoing sensitive request values unnecessarily.

---

# 47. Third-Party Error Text

Raw third-party error messages shall not automatically be returned to clients.

They may contain:

- Internal infrastructure
- credentials
- implementation details
- confusing provider terminology

---

# 48. Error Documentation

Public APIs shall document:

- Possible categories
- stable error codes where relevant
- client remediation
- retry semantics

---

# 49. Error Tests

Critical APIs shall test:

- Validation
- authentication
- authorization
- business rejection
- timeout
- unknown outcome
- internal error mapping

---

# 50. Error Acceptance Criteria

Error Handling Standards are adopted when:

1. Errors have defined categories.
2. Machine-readable codes are stable.
3. Stack traces stay internal.
4. Provider errors are normalized.
5. Business rejection is distinct from technical failure.
6. Timeout is distinct from known failure.
7. Unknown financial outcomes remain explicit.
8. Retries depend on failure semantics.
9. Errors are observable and correlated.
10. Client-facing messages never claim certainty the platform does not have.
