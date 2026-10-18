---
id: BOS-API-ASYNC-001
title: Asynchronous Operations
version: 1.0.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Asynchronous Operations

## 1. Purpose

This document defines the standard contract for TOVARYN API operations that cannot or should not complete within one synchronous HTTP request.

Examples include:

- Large reports
- Bulk processing
- Document processing
- Reconciliation runs
- Long-running provider interactions
- Data exports
- Some onboarding operations

---

# 2. Core Principle

> A synchronous API request shall not remain open indefinitely while long-running work executes.

Long-running work should be represented as an explicit operation resource.

---

# 3. Basic Pattern

```text id="async1"
Client
  ↓
POST Command
  ↓
202 Accepted
  ↓
Operation Resource
  ↓
Worker / Workflow
  ↓
Final Operation State
```

---

# 4. Initial Response

Recommended response:

```http id="async2"
HTTP/1.1 202 Accepted
```

```json id="async3"
{
  "operation": {
    "id": "op_123",
    "status": "PENDING",
    "created_at": "2026-09-24T20:00:00Z"
  }
}
```

---

# 5. Operation Resource

Recommended endpoint:

```text id="async4"
GET /api/v1/operations/{operation_id}
```

---

# 6. Standard States

Generic operation states:

```text id="async5"
PENDING
RUNNING
SUCCEEDED
FAILED
CANCELLED
UNKNOWN
```

Domain-specific APIs may add states if needed.

---

# 7. Pending

`PENDING` means work has been accepted but substantive execution has not yet completed.

---

# 8. Running

`RUNNING` means processing is underway.

---

# 9. Succeeded

`SUCCEEDED` means the defined operation completion criteria have been met.

---

# 10. Failed

`FAILED` means the system has established a definitive failure.

---

# 11. Unknown

`UNKNOWN` means final outcome cannot currently be established.

This is especially important for external financially material operations.

---

# 12. Cancelled

`CANCELLED` means the operation was intentionally cancelled where cancellation is supported.

Cancellation does not guarantee rollback of already completed side effects.

---

# 13. Operation Response

Conceptual representation:

```json id="async6"
{
  "id": "op_123",
  "type": "report_generation",
  "status": "RUNNING",
  "progress": {
    "percent": 40
  },
  "created_at": "2026-09-24T20:00:00Z",
  "updated_at": "2026-09-24T20:01:14Z"
}
```

---

# 14. Progress

Progress information is optional.

If exposed, it shall be meaningful.

Avoid fabricated precision such as `63%` when the system cannot genuinely estimate progress.

---

# 15. Result

Successful operations may provide:

```json id="async7"
{
  "id": "op_123",
  "status": "SUCCEEDED",
  "result": {
    "report_id": "rpt_456"
  }
}
```

---

# 16. Failure

Failed operations shall use the standard TOVARYN error object.

Example:

```json id="async8"
{
  "id": "op_123",
  "status": "FAILED",
  "error": {
    "code": "BANKOS_REPORT_SOURCE_UNAVAILABLE",
    "category": "dependency_failure",
    "message": "The report could not be completed.",
    "correlation_id": "..."
  }
}
```

---

# 17. Unknown Outcome

Example:

```json id="async9"
{
  "id": "op_123",
  "status": "UNKNOWN",
  "error": {
    "code": "BANKOS_TRANSFER_OUTCOME_UNKNOWN",
    "category": "unknown_outcome",
    "message": "The final outcome could not be confirmed.",
    "correlation_id": "..."
  }
}
```

---

# 18. Resource Link

The initial `202` response should make status retrieval obvious.

The API may provide:

```text id="async10"
Location: /api/v1/operations/op_123
```

or an equivalent response link.

---

# 19. Polling

Clients may poll operation state.

Recommended guidance shall define:

- Minimum polling interval
- backoff
- final states

---

# 20. Retry-After

The API may return:

```text id="async11"
Retry-After: 5
```

to guide polling.

---

# 21. Polling Backoff

Clients should avoid aggressive constant polling.

Recommended behavior:

```text id="async12"
5 sec
→ 10 sec
→ 20 sec
```

or service-defined guidance.

---

# 22. Completion Notification

Some operations may optionally provide completion through:

- Webhook
- Event
- In-app notification

Polling shall remain available where appropriate unless the API contract intentionally provides another reliable mechanism.

---

# 23. Idempotency

Async command endpoints that can be retried shall support appropriate idempotency.

Duplicate submission should map to the original operation resource.

---

# 24. Operation Ownership

An operation shall record enough context to establish:

- Requesting principal
- tenant
- partner/application
- operation type

---

# 25. Authorization

A caller shall only be able to retrieve operations it is authorized to access.

Knowledge of `operation_id` alone is insufficient.

---

# 26. Operation Expiry

Operation metadata may have a retention period.

After expiry, APIs may return:

- archived result
- resource reference
- `404`

according to documented lifecycle.

---

# 27. Long-Term Results

Large result payloads should not remain embedded indefinitely inside operation records.

Instead:

```text id="async13"
Operation
→ report_id
→ export_id
→ document_id
```

---

# 28. Cancellation

If supported:

```text id="async14"
POST /operations/{id}/cancel
```

may request cancellation.

---

# 29. Cancellation Semantics

Cancellation shall distinguish:

```text id="async15"
Cancellation requested
≠
Cancellation completed
```

---

# 30. Non-Cancellable Operations

Financially material commands may become non-cancellable after execution reaches a defined point.

The API shall expose this explicitly.

---

# 31. Timeout

The operation itself may have a processing timeout independent from the original HTTP request timeout.

---

# 32. Job Retry

Internal job retries shall not create multiple operation resources for the same logical request.

---

# 33. Failure Recovery

An operation may transition through internal recovery without exposing every technical retry to the client.

Example:

```text id="async16"
RUNNING
→ internal retry
→ RUNNING
→ SUCCEEDED
```

---

# 34. State Transition Rules

Operation state transitions shall be controlled.

Example conceptual:

```text id="async17"
PENDING → RUNNING → SUCCEEDED
                  → FAILED
                  → UNKNOWN

PENDING → CANCELLED
RUNNING → CANCELLED (only where supported)
```

---

# 35. Terminal States

Typical terminal states:

```text id="async18"
SUCCEEDED
FAILED
CANCELLED
```

`UNKNOWN` may be operationally non-terminal until reconciliation resolves it.

---

# 36. Unknown Resolution

A financial operation may transition:

```text id="async19"
UNKNOWN
→ SUCCEEDED
```

or:

```text id="async20"
UNKNOWN
→ FAILED
```

after status enquiry/reconciliation establishes outcome.

---

# 37. Bulk Operations

Bulk async processing should expose aggregate and item-level status where required.

---

# 38. Bulk Example

```json id="async21"
{
  "id": "op_bulk_123",
  "status": "RUNNING",
  "progress": {
    "total": 1000,
    "processed": 450,
    "succeeded": 440,
    "failed": 10
  }
}
```

---

# 39. Partial Completion

Bulk completion may be:

```text id="async22"
SUCCEEDED_WITH_ERRORS
```

if an API family explicitly defines this domain-specific state.

Alternatively, `SUCCEEDED` may include item failures if documented.

Consistency is required.

---

# 40. Correlation

Operations shall preserve the original correlation ID.

---

# 41. Audit

Material async operations shall record applicable:

- Initiator
- submission
- status transitions
- cancellation
- final outcome

---

# 42. Observability

Metrics should include:

- Operations submitted
- queue delay
- execution duration
- failures
- cancellations
- unknown outcomes

---

# 43. Operation Type

Generic operation objects should expose a stable operation type.

Examples:

```text id="async23"
report.generate
reconciliation.run
document.process
bulk.partner.import
```

---

# 44. API-Specific Resources

An API may expose a domain-specific job resource instead of a universal `/operations` resource if that produces a clearer contract.

Example:

```text id="async24"
/reconciliation-runs/{id}
```

The same state and error principles still apply.

---

# 45. OpenAPI

Async APIs shall document:

- `202` response
- operation schema
- status endpoint
- terminal states
- error behavior
- cancellation if supported

---

# 46. Testing

Tests shall cover:

1. Initial acceptance
2. transition to running
3. success
4. definitive failure
5. cancellation
6. unknown outcome where applicable
7. authorization
8. duplicate/idempotent submission
9. operation expiry

---

# 47. Acceptance Criteria

Async API behavior is acceptable when:

1. Long-running work is represented explicitly.
2. `202` does not imply final success.
3. Operation state is queryable.
4. Failure uses the standard error model.
5. Unknown outcomes are supported where required.
6. Polling guidance exists.
7. Cancellation semantics are explicit.
8. Operations remain authorization-protected.
9. Duplicate submission maps safely to the same logical operation.
10. Operation lifecycle is represented in OpenAPI.
