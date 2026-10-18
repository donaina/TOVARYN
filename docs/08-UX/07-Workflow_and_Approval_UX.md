---
id: BOS-UX-WF-001
title: Workflow and Approval UX
version: 1.0.0
status: Draft
owner: Product Design, Workflow & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Workflow and Approval UX

## 1. Purpose

This document defines how TOVARYN presents:

- Workflow
- maker-checker
- approvals
- rejections
- returns
- escalations
- delegation
- SLA state
- workflow history

The objective is to help users make controlled decisions with sufficient context and clear consequences.

---

# 2. Core Principle

> Approval UX shall make it clear what is being approved, why approval is required, what will happen afterward, and who is accountable.

---

# 3. Workflow States

The UI shall use explicit domain states.

Potential generic examples:

```text id="wfux1"
DRAFT
SUBMITTED
PENDING_APPROVAL
APPROVED
REJECTED
RETURNED
CANCELLED
EXPIRED
```

Exact states depend on workflow definition.

---

# 4. Approval Workspace

Approvals should have a dedicated workspace.

Suggested structure:

```text id="wfux2"
My Approvals
Submitted by Me
Returned
Escalated
History
```

---

# 5. Approval Queue

The queue should show decision-critical attributes.

Example:

```text id="wfux3"
Request
Customer / Entity
Request Type
Amount where relevant
Submitted By
Submitted At
Priority
SLA
```

---

# 6. Approval Detail

An approval detail view should contain:

```text id="wfux4"
Request Summary
↓
Decision-Critical Context
↓
Change / Transaction Details
↓
Risk / Validation Warnings
↓
Supporting Documents
↓
Workflow History
↓
Approve / Reject / Return
```

---

# 7. Decision Context

Approvers should not need to reconstruct the request manually from unrelated pages.

Relevant context may include:

- Customer
- account
- amount
- current state
- requested change
- supporting documents
- risk indicators

---

# 8. Before / After View

Configuration or profile changes should present:

```text id="wfux5"
Before
vs
After
```

for the fields being changed.

---

# 9. Financial Approval

Financial approval should clearly show:

- Source
- destination
- amount
- currency
- charges where relevant
- transaction reference
- reason/purpose

---

# 10. Approval Consequence

The interface shall explain what approval causes.

Example:

```text id="wfux6"
Approving this request will authorize TOVARYN to submit the transfer to the Core Banking integration.
```

where that reflects the actual workflow.

---

# 11. Approval Is Not Always Completion

The UI shall distinguish:

```text id="wfux7"
Approved
```

from:

```text id="wfux8"
Executed
```

when approval only authorizes a later step.

---

# 12. Maker-Checker

The maker/checker relationship should be explicit.

Example:

```text id="wfux9"
Created by:
Jane Doe

Awaiting approval from:
Operations Manager
```

---

# 13. Self-Approval

If self-approval is forbidden:

- The approve action should not be available.
- The reason should be understandable where useful.

Example:

```text id="wfux10"
You cannot approve this request because you created it.
```

Backend enforcement remains mandatory.

---

# 14. Approve Action

The action label should be specific:

```text id="wfux11"
Approve Request
```

rather than generic:

```text id="wfux12"
Submit
```

---

# 15. Approval Confirmation

Confirmation should be proportional to risk.

For high-impact actions, repeat critical information before final confirmation.

---

# 16. Rejection

Rejecting should normally require a reason.

---

# 17. Rejection Reason

Use:

- Structured reason code
- optional/required comment

where reporting matters.

---

# 18. Return for Correction

`RETURNED` shall be distinct from `REJECTED`.

Return means the initiator may correct and resubmit.

---

# 19. Return UX

The approver should specify:

- What requires correction
- comment/reason
- affected section where possible

---

# 20. Initiator Experience

The initiator should clearly see:

```text id="wfux13"
Returned for correction

Reason:
Beneficiary account details require confirmation.
```

---

# 21. Resubmission

After correction:

- Preserve original workflow history.
- indicate what changed.
- restart/continue approval according to workflow rules.

---

# 22. Rejection History

Rejected requests should preserve the full decision history.

---

# 23. Multi-Level Approval

For multi-level approval, show current position.

Example:

```text id="wfux14"
Approval Progress

✓ Team Lead
→ Operations Manager
○ Financial Controller
```

---

# 24. Parallel Approval

If several approvals are required in parallel, the UI should show:

- Required approvals
- completed approvals
- pending approvals

---

# 25. Threshold-Based Approval

If workflow level depends on amount/risk, users need not see complex internal rule expressions, but the resulting approval path should be understandable.

---

# 26. Delegation

Delegated tasks shall clearly indicate:

```text id="wfux15"
Assigned to:
John Doe

Delegated from:
Jane Doe
```

where relevant.

---

# 27. Delegation Scope

The UI should communicate whether delegation applies to:

- One task
- a period
- a workflow type

---

# 28. Escalation

Escalated tasks should be visibly distinguished.

---

# 29. SLA

Approval screens may show:

```text id="wfux16"
Due in 1h 20m
```

or:

```text id="wfux17"
SLA breached by 35m
```

where SLA applies.

---

# 30. SLA Color

Color may support SLA state but text shall communicate it explicitly.

---

# 31. Approval Timeline

Workflow history should show:

```text id="wfux18"
Submitted
→ Assigned
→ Approved
→ Escalated
→ Completed
```

with:

- Actor
- timestamp
- comments

---

# 32. Automated Steps

Automated workflow steps shall be distinguishable from human decisions.

Example:

```text id="wfux19"
System
Validated account status
```

---

# 33. External Dependency Step

If execution waits on an external system:

```text id="wfux20"
Approved
→ Processing with Core Banking
```

shall be distinct from final completion.

---

# 34. Unknown Outcome

If execution is ambiguous:

```text id="wfux21"
Approved
→ Execution Pending Confirmation
```

rather than:

```text id="wfux22"
Failed
```

unless failure is definitive.

---

# 35. Retry

Approvers should not be offered a generic retry of financially material execution unless the domain has determined retry is safe.

---

# 36. Approval Documents

Supporting documents should be accessible from the approval context.

---

# 37. Document Verification

If document verification is relevant, show:

- Verification state
- who verified
- date

where permitted.

---

# 38. Risk Indicators

Material risk or compliance warnings shall be visible before the decision.

They shall not be hidden in a secondary tab if the warning affects approval.

---

# 39. Warning vs Block

The UI shall distinguish:

```text id="wfux23"
Warning
```

from:

```text id="wfux24"
Approval blocked
```

---

# 40. Blocking Validation

If a business rule makes approval impossible, disable/prevent approval and explain why.

---

# 41. Comments

Workflow comments shall distinguish:

- Decision comment
- general discussion
- system event

where useful.

---

# 42. Mentioning Users

User mentions may be supported for collaboration but shall not change workflow assignment/authorization implicitly.

---

# 43. Bulk Approval

Bulk approval shall only be supported for workflows where:

- Individual context remains sufficient.
- approval policy permits it.
- risks are acceptable.

---

# 44. Bulk Approval Confirmation

Show:

```text id="wfux25"
Approve 12 requests
```

and relevant aggregate warnings.

---

# 45. Bulk Approval Exceptions

Requests that cannot be approved should remain individually identifiable.

---

# 46. High-Risk Bulk Restrictions

Bulk approval should generally be avoided for transactions requiring individual review.

---

# 47. Search and Filter

Approval queues should support:

- Request type
- status
- submitter
- date
- priority
- SLA
- amount range where relevant

---

# 48. Saved Approval Views

Users may save views such as:

```text id="wfux26"
High-Value Requests Awaiting My Approval
```

---

# 49. Approval Notification

Notifications may link directly to the approval detail page.

The link shall re-check authorization.

---

# 50. Stale Approval

If the underlying resource changes while an approver is viewing the request, the UI shall prevent decisions based on stale context.

Potential behavior:

```text id="wfux27"
This request has changed since you opened it.

Refresh before approving.
```

---

# 51. Optimistic Concurrency

Approval submission should include resource/workflow version checks where needed.

---

# 52. Expired Workflow

If a request expires before decision, clearly show:

```text id="wfux28"
This approval request has expired.
```

---

# 53. Cancelled Workflow

Cancelled requests shall not remain actionable in approval queues.

---

# 54. Permission Change

If a user loses approval permission while a task is open, the page shall revalidate authorization before action.

---

# 55. Mobile Approval

Simple low-risk approvals may be supported responsively.

Complex financial or configuration approvals may require larger-screen review if the product determines small-screen context is insufficient.

---

# 56. Accessibility

Approval controls shall support:

- Keyboard operation
- visible focus
- semantic status
- accessible warnings
- clear action labels

---

# 57. Audit

The interface should make available applicable evidence:

- Initiator
- approver
- decision
- reason
- timestamp
- workflow path

---

# 58. Completion

After decision, show the actual resulting state.

Example:

```text id="wfux29"
Approved.

Execution is now pending.
```

not simply:

```text id="wfux30"
Success.
```

---

# 59. Acceptance Criteria

Workflow and Approval UX is acceptable when:

1. Approval queues expose decision-critical information.
2. detail pages show sufficient context before decision.
3. maker and checker identities are clear.
4. self-approval restrictions are understandable.
5. approve, reject, and return have distinct semantics.
6. approval does not imply execution where those are separate.
7. SLA, escalation, delegation, and multi-level progress are visible.
8. unknown financial outcomes remain explicit.
9. stale data cannot be approved silently.
10. workflow history supports audit reconstruction.
