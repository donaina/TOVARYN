---
id: BOS-UX-STATUS-001
title: Error and Status UX
version: 1.0.0
status: Draft
owner: Product Design, Product Management & Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Error and Status UX

## 1. Purpose

This document defines how TOVARYN communicates:

- Success
- processing
- warnings
- validation
- business rejection
- authorization failures
- technical failure
- degraded dependency state
- unknown outcome

The objective is to ensure that users understand:

- What happened
- What did not happen
- Whether action is required
- What they can safely do next

---

# 2. Core Principle

> TOVARYN shall communicate actual system state, not a simplified status that creates false certainty.

---

# 3. Status Categories

Interfaces shall distinguish:

```text id="status1"
Informational
In Progress
Successful
Warning
Blocked / Business Rejection
Technical Failure
Unknown Outcome
```

---

# 4. Success

Success means the defined operation completed successfully.

Example:

```text id="status2"
Case created successfully.
```

---

# 5. Accepted vs Completed

An accepted async request is not yet complete.

Example:

```text id="status3"
Report request accepted.

We are preparing the report.
```

---

# 6. Processing

Use processing state when work is actively continuing.

Example:

```text id="status4"
Processing transfer...
```

---

# 7. Pending

Use pending when work is waiting for:

- Approval
- external response
- scheduled execution
- queue processing

---

# 8. Pending Label

The label should identify what is pending when useful.

Prefer:

```text id="status5"
Pending Approval
```

over:

```text id="status6"
Pending
```

---

# 9. Unknown Outcome

Unknown outcome is a first-class UX state.

Example:

```text id="status7"
Outcome Pending Confirmation
```

---

# 10. Unknown Financial State

For an ambiguous financial operation:

```text id="status8"
We could not confirm the final outcome of this transfer.

Do not submit another transfer while confirmation is in progress.
```

Provide:

- Transaction reference
- status enquiry
- support/escalation path

as appropriate.

---

# 11. Never Convert Unknown to Failed

The UI shall not map backend `UNKNOWN_OUTCOME` to generic `FAILED`.

---

# 12. Warning

Warnings indicate:

- Elevated risk
- unusual condition
- non-blocking issue

Example:

```text id="status9"
The supporting document expires in 7 days.
```

---

# 13. Blocking State

A blocking business rule should clearly explain why the user cannot continue.

Example:

```text id="status10"
This request cannot be approved because the account is closed.
```

---

# 14. Business Rejection

A business rejection is not a system outage.

Example:

```text id="status11"
This customer is not eligible for the selected product.
```

---

# 15. Technical Failure

Technical failures should explain:

- What failed at a useful level
- whether the request completed
- safe next step

Example:

```text id="status12"
The Core Banking service is temporarily unavailable.

This request was not completed.
Try again later.
```

only when non-execution is known.

---

# 16. Dependency Timeout

Timeout messaging shall reflect certainty.

Example:

```text id="status13"
The external service did not respond in time.
```

If outcome is ambiguous, follow the unknown-outcome pattern.

---

# 17. Validation Error

Validation errors shall be:

- Specific
- near the field
- actionable

Bad:

```text id="status14"
Invalid input.
```

Better:

```text id="status15"
Amount must be greater than zero.
```

---

# 18. Multiple Validation Errors

Complex forms should use:

- Inline field messages
- optional top-level error summary

---

# 19. Authentication Error

Example:

```text id="status16"
Your session has expired.

Sign in again to continue.
```

---

# 20. Authorization Error

Example:

```text id="status17"
You do not have permission to perform this action.
```

Do not imply that the action failed technically.

---

# 21. Resource Not Found

Example:

```text id="status18"
This case could not be found.
```

Do not reveal resource existence where security policy requires concealment.

---

# 22. Conflict

Concurrency conflict:

```text id="status19"
This record changed after you opened it.

Refresh to view the latest version before saving.
```

---

# 23. Duplicate Submission

Example:

```text id="status20"
This request has already been submitted.

Reference: REQ-10023
```

rather than creating another operation.

---

# 24. Rate Limiting

Example:

```text id="status21"
Too many requests were submitted.

Try again shortly.
```

Provide safe retry guidance when known.

---

# 25. Maintenance

Scheduled/unavailable state:

```text id="status22"
This service is temporarily unavailable for maintenance.
```

where that cause is known.

---

# 26. Degraded State

A module may remain usable while one dependency is degraded.

Example:

```text id="status23"
Account balances may be delayed.

Customer service functions remain available.
```

---

# 27. Global Outage Banner

Use a global banner only when the issue materially affects broad user behavior.

Avoid using global banners for isolated minor errors.

---

# 28. Local Error

A failed widget or panel should preferably display a localized error rather than crashing the entire page.

---

# 29. Error Containment

Example:

```text id="status24"
Recent Transactions

Unable to load transactions.
Retry
```

while other customer information remains available.

---

# 30. Severity

Status severity should reflect impact.

Conceptually:

```text id="status25"
Info
Success
Warning
Error
Critical
```

---

# 31. Critical

Critical treatment should be reserved for conditions that require immediate attention or create substantial risk.

Overuse reduces effectiveness.

---

# 32. Color

Color is supplemental.

Always include:

- Text
- label
- icon where helpful

---

# 33. Icons

Use consistent icon semantics.

Do not rely on unfamiliar custom symbols for critical status.

---

# 34. Toast vs Inline vs Banner

Use:

## Toast

Transient confirmation.

## Inline

Field/component issue.

## Page Alert

Issue affecting current task.

## Global Banner

Broad platform/module condition.

---

# 35. Toast Limitations

Do not place:

- Unknown financial outcome
- critical failure
- required user action

only in a disappearing toast.

---

# 36. Success Toast

Suitable:

```text id="status26"
Changes saved.
```

---

# 37. Persistent Success

For a completed high-impact action, show persistent result information on the resource page.

---

# 38. Actionable Errors

Errors should offer the next safe action where possible.

Examples:

- Retry
- Refresh
- View status
- Contact support
- Correct field

---

# 39. Unsafe Retry

Do not display:

```text id="status27"
Retry
```

for financially ambiguous commands unless domain logic confirms retry is safe.

---

# 40. Correlation Reference

Supportable technical errors may show a safe reference:

```text id="status28"
Reference: corr_83H...
```

Users should not receive raw stack traces.

---

# 41. Technical Detail

Technical diagnostic details may be exposed only to authorized support/admin roles through a separate view.

---

# 42. Raw Error Messages

Frontend applications shall not display raw database/provider exception strings directly.

---

# 43. Provider Terminology

Translate provider-specific codes into TOVARYN terminology.

Raw provider codes may remain visible to support users when useful.

---

# 44. Status Vocabulary

Domains shall maintain explicit status vocabularies.

Do not invent alternate UX synonyms that change meaning.

Example:

If domain state is:

```text id="status29"
REJECTED
```

do not display:

```text id="status30"
FAILED
```

---

# 45. Status Mapping

A domain may have detailed internal states mapped to user-friendly labels, but the mapping must preserve meaning.

---

# 46. Current State vs Historical Event

Example:

```text id="status31"
Current Status:
APPROVED
```

Timeline:

```text id="status32"
Approved by Jane Doe at 10:42
```

These are different concepts.

---

# 47. Archived Status

Historical resources should display:

```text id="status33"
ARCHIVED
```

or equivalent persistent context.

---

# 48. Suspended Status

Suspended entities should explain impact where useful.

Example:

```text id="status34"
Partner Suspended

Production API access is disabled.
```

---

# 49. Draft

Draft state shall make clear that the resource has not yet been submitted/published.

---

# 50. Scheduled

Scheduled state shall include the intended execution/effective time where relevant.

---

# 51. Expired

Expired state should show:

- Expiry date/time
- next action

where applicable.

---

# 52. SLA Status

Suggested semantics:

```text id="status35"
On Track
At Risk
Breached
```

alongside time information.

---

# 53. Processing Duration

For long-running tasks, show meaningful duration/freshness.

Example:

```text id="status36"
Processing for 2 minutes
```

---

# 54. Indeterminate Progress

If actual completion percentage is unknown, use indeterminate progress.

Do not invent:

```text id="status37"
72%
```

---

# 55. Background Completion

If users may leave the page:

```text id="status38"
You can leave this page.

Processing will continue in the background.
```

where true.

---

# 56. Notification on Completion

The system may notify users when long-running work completes.

---

# 57. Offline / Connectivity

Digital channels should distinguish local connectivity problems from server rejection where possible.

---

# 58. Retry After Connectivity

Safe read operations may automatically retry after reconnection.

Financial writes require idempotency and domain-safe behavior.

---

# 59. Empty vs Error

An empty result is not an error.

Example:

```text id="status39"
No open cases.
```

should not display an error alert.

---

# 60. Partial Success

For bulk operations:

```text id="status40"
97 processed successfully.
3 require attention.
```

Users should be able to inspect failed items.

---

# 61. Bulk Failure

Avoid collapsing every batch item into one generic failure if outcomes differ.

---

# 62. Reconciliation Status

Reconciliation-specific statuses should distinguish:

```text id="status41"
MATCHED
UNMATCHED
EXCEPTION
RESOLVED
```

where those are the domain states.

---

# 63. Webhook Status

Partner UI may distinguish:

```text id="status42"
DELIVERED
RETRYING
FAILED
DISABLED
```

with delivery history.

---

# 64. Integration Status

Connector status might show:

```text id="status43"
Healthy
Degraded
Unavailable
Disabled
```

only if derived from defined operational health rules.

---

# 65. Data Freshness Status

If information may be stale:

```text id="status44"
Last updated 8 minutes ago
```

or:

```text id="status45"
Data may be delayed
```

---

# 66. Permission-Aware Status

Do not reveal sensitive status details to unauthorized users.

---

# 67. Accessibility

Status changes shall be communicated to assistive technologies where appropriate.

Dynamic messages should use suitable live-region behavior without overwhelming users.

---

# 68. Focus

When a blocking error appears after submission, focus should move to:

- Error summary
- first relevant invalid field

depending on context.

---

# 69. Recovery State

After a failed dependency recovers, the UI should update appropriately rather than leaving a permanent stale error.

---

# 70. Retry State

A retrying operation should show:

```text id="status46"
Retrying
```

when that is useful to the user.

Do not expose every low-level internal retry if it creates unnecessary noise.

---

# 71. Incident Context

During a known broader incident, user-facing status should be consistent with the incident-management message.

---

# 72. Error Telemetry

Frontend error telemetry should record:

- Error code
- route/component
- correlation ID
- application version

without capturing unnecessary sensitive content.

---

# 73. Error Testing

UX testing shall cover:

- Validation
- permission denial
- business rejection
- technical failure
- timeout
- unknown outcome
- partial failure
- recovery

---

# 74. Acceptance Criteria

Error and Status UX is acceptable when:

1. Success, pending, failure, warning, rejection, and unknown states remain distinct.
2. unknown financial outcomes never appear as definitive failure.
3. validation errors are actionable.
4. technical messages avoid raw implementation details.
5. retry is only offered when safe.
6. asynchronous work remains visible after submission.
7. global, page, inline, and toast patterns are used appropriately.
8. status labels preserve domain meaning.
9. status information is accessible without relying on color alone.
10. users are told what they can safely do next.
