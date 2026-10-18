---
id: BOS-UX-PRN-001
title: UX Principles
version: 1.0.0
status: Draft
owner: Product Design & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN UX Principles

## 1. Purpose

This document defines the user-experience principles that guide all TOVARYN interfaces.

These principles apply to:

- Staff Portal
- Partner Portal
- Administrative tools
- Customer digital channels

The objective is to ensure consistency even when different modules are designed by different teams.

---

# 2. UX-PRN-001 — Make State Obvious

Users shall be able to understand the current state of a resource without guessing.

Example:

```text id="uxprn1"
Transfer

Status:
PENDING CONFIRMATION
```

is preferable to a generic spinner or unclear `Processing` state that remains indefinitely.

---

# 3. UX-PRN-002 — Never Invent Certainty

The UI shall not represent:

```text id="uxprn2"
FAILED
```

when the backend knows only:

```text id="uxprn3"
UNKNOWN_OUTCOME
```

The interface must preserve actual system certainty.

---

# 4. UX-PRN-003 — Design Around User Tasks

A screen should help a user complete work.

It should not simply expose database entities.

Bad:

```text id="uxprn4"
Table 1
Table 2
Table 3
```

Better:

```text id="uxprn5"
Pending Approvals
Assigned Cases
Items Near SLA
```

---

# 5. UX-PRN-004 — Put Context Next to Decisions

Users should not need to open several unrelated screens before making a decision.

An approval view should show enough relevant context to decide safely.

---

# 6. UX-PRN-005 — Progressive Disclosure

Primary information should appear first.

Secondary detail may be shown through:

- Tabs
- drawers
- expandable sections
- drill-down

---

# 7. UX-PRN-006 — Minimize Cognitive Load

Avoid requiring users to remember information from previous pages unnecessarily.

Use:

- Clear labels
- preserved context
- summaries
- inline references

---

# 8. UX-PRN-007 — High-Risk Actions Require Deliberate Interaction

High-impact actions should not be accidental.

Examples:

- Suspend partner
- approve large transaction
- revoke credential
- disable integration
- change production configuration

Safeguards may include:

- Confirmation
- reason
- maker-checker
- step-up authentication

---

# 9. UX-PRN-008 — Routine Work Should Stay Fast

Do not apply excessive friction to every ordinary action.

Confirmation fatigue can make users less attentive during genuinely critical actions.

---

# 10. UX-PRN-009 — Design for Repetition

Staff users may perform the same task hundreds of times.

Repeated work should support:

- Keyboard use
- predictable layouts
- saved filters
- bulk operations where safe
- minimal unnecessary clicks

---

# 11. UX-PRN-010 — Status Should Be Semantic

Status should describe actual business state.

Preferred:

```text id="uxprn6"
AWAITING_APPROVAL
REJECTED
RECONCILIATION_REQUIRED
```

rather than arbitrary visual-only states.

---

# 12. UX-PRN-011 — Color Is Supplemental

Status shall not rely on color alone.

Use:

- Text
- icon
- shape
- accessible labeling

alongside color.

---

# 13. UX-PRN-012 — Consistency Builds Trust

A button, status, form, and table interaction should behave consistently across modules.

---

# 14. UX-PRN-013 — Match User Mental Models

Use terminology familiar to banking users.

Prefer:

```text id="uxprn7"
Customer
Account
Approval
Reconciliation Exception
```

over internal engineering terminology.

---

# 15. UX-PRN-014 — Technical Detail Is Progressive

Operational users should receive useful business explanations first.

Technical diagnostic detail may be available to authorized support users separately.

---

# 16. UX-PRN-015 — Show Cause Where Known

Bad:

```text id="uxprn8"
Request failed.
```

Better:

```text id="uxprn9"
This request cannot be approved because the account is closed.
```

---

# 17. UX-PRN-016 — Preserve User Input on Recoverable Error

A temporary validation or system error should not force a user to re-enter a long form unnecessarily.

---

# 18. UX-PRN-017 — Prevent Invalid Actions Early

Where the platform already knows an action is not allowed, the interface should communicate that before submission.

Backend validation still remains mandatory.

---

# 19. UX-PRN-018 — Explain Disabled Actions

Where practical, a disabled action should explain why it cannot currently be performed.

Example:

```text id="uxprn10"
Approve
Disabled — you created this request and cannot self-approve.
```

---

# 20. UX-PRN-019 — Preserve Navigation Context

After completing a task, users should return to a meaningful location.

Example:

```text id="uxprn11"
Exception List
→ Exception Detail
→ Resolve
→ Return to filtered Exception List
```

---

# 21. UX-PRN-020 — Filters Are Part of Workflow

Operational users rely heavily on filters.

Filters should support:

- Persistence
- sharing where appropriate
- reset
- visibility

---

# 22. UX-PRN-021 — Search and Filter Are Different

Search is useful for locating a known or approximate record.

Filters narrow a working set.

Both should be designed intentionally.

---

# 23. UX-PRN-022 — Design for Dense Information

Enterprise operational interfaces may use higher density than consumer products.

Density shall remain:

- Structured
- readable
- hierarchical

---

# 24. UX-PRN-023 — Summaries First, Detail Available

A customer page may begin with:

```text id="uxprn12"
Identity
Account Overview
Active Cases
Recent Activity
Risk Flags
```

with detailed history available afterward.

---

# 25. UX-PRN-024 — Distinguish Authoritative and Derived Information

If data comes from a:

- Cache
- search index
- analytical system

and freshness matters, the interface should communicate appropriate freshness/source context.

---

# 26. UX-PRN-025 — Do Not Hide Material Risk

A warning affecting a financial or compliance decision shall not be buried in a secondary tab.

---

# 27. UX-PRN-026 — Avoid Alert Fatigue

Warnings should be meaningful.

Do not render every informational note as a warning or critical alert.

---

# 28. UX-PRN-027 — Confirmation Must State Consequence

Bad confirmation:

```text id="uxprn13"
Are you sure?
```

Better:

```text id="uxprn14"
Suspend this partner?

Their production applications will no longer be able to access TOVARYN APIs.
```

---

# 29. UX-PRN-028 — Destructive Actions Are Visually Distinct

Actions such as:

- Delete
- revoke
- suspend
- terminate

shall be distinguishable from routine primary actions.

---

# 30. UX-PRN-029 — Use Undo Where Safe

Undo may be preferable to confirmation for reversible low-risk actions.

Do not offer fake undo for irreversible financial or security operations.

---

# 31. UX-PRN-030 — Accessibility Is Foundational

Accessibility shall be considered during component design, not added after completion.

---

# 32. UX-PRN-031 — Keyboard Support Matters

Staff users should be able to efficiently navigate forms, tables, dialogs, and queues using keyboard controls where practical.

---

# 33. UX-PRN-032 — Focus Must Be Predictable

After:

- Opening modal
- submitting form
- closing drawer
- validation failure

keyboard focus should move to a sensible location.

---

# 34. UX-PRN-033 — Loading Should Preserve Meaning

Use:

- Skeletons
- localized loading
- progress indicators

instead of blocking the entire application for minor data refreshes.

---

# 35. UX-PRN-034 — Long-Running Work Needs Persistent Status

If processing continues after the user leaves the page, the user should be able to find that operation later.

---

# 36. UX-PRN-035 — Avoid Duplicate Submission

Buttons for duplicate-sensitive operations shall:

- Indicate submission
- prevent accidental repeated click
- rely on backend idempotency

UI prevention alone is insufficient.

---

# 37. UX-PRN-036 — Sensitive Data Is Revealed Intentionally

Sensitive values should be:

- Masked
- role-gated
- revealed only when necessary

---

# 38. UX-PRN-037 — Do Not Expose Secrets

Interfaces shall never reveal:

- Passwords
- private keys
- full authentication tokens
- CVV

after controlled credential creation flows where such values should no longer be retrievable.

---

# 39. UX-PRN-038 — Every Error Should Offer the Next Reasonable Step

Where possible, errors should help users understand what to do next.

Example:

```text id="uxprn15"
The Core Banking service is temporarily unavailable.

Your request was not completed.

Try again later.
```

or for uncertain financial operations:

```text id="uxprn16"
The final transfer outcome is still being confirmed.

Do not create another transfer.

View transaction status.
```

---

# 40. UX-PRN-039 — Empty States Have Meaning

Examples:

```text id="uxprn17"
No reconciliation exceptions for this business date.
```

is better than an empty blank table.

---

# 41. UX-PRN-040 — Respect User Permissions Without Creating Mystery

If a user cannot perform an action, either:

- Hide it when irrelevant
- disable and explain it when useful context exists

depending on workflow.

---

# 42. UX-PRN-041 — Use Familiar Patterns

Avoid custom interactions when established UI patterns work well.

Innovation should solve a user problem rather than make basic navigation unfamiliar.

---

# 43. UX-PRN-042 — Mobile Behavior Matches Context

A dense treasury/reconciliation workstation should not be forced into an identical mobile layout.

A customer digital channel should be designed mobile-first where that matches usage.

---

# 44. UX-PRN-043 — Preserve Audit Context

Controlled operations should clearly show:

- Who initiated
- who approved
- when
- current status

where relevant.

---

# 45. UX-PRN-044 — Historical Records Are Clearly Historical

Archived, retired, or historical versions shall not appear as if they are current active configuration.

---

# 46. UX-PRN-045 — Design for Multi-Tenancy

Platform administrators operating across tenants shall always have clear indication of the active tenant/context.

---

# 47. UX-PRN-046 — Prevent Tenant Context Confusion

Cross-tenant administrators should see prominent tenant context before performing sensitive actions.

---

# 48. UX-PRN-047 — Partner Environment Is Always Visible

Partner interfaces shall make:

```text id="uxprn18"
SANDBOX
```

versus:

```text id="uxprn19"
PRODUCTION
```

obvious.

Production credential/configuration actions should not be visually indistinguishable from sandbox actions.

---

# 49. UX-PRN-048 — Use Realistic Operational Language

Examples:

Prefer:

```text id="uxprn20"
Retry Delivery
```

over:

```text id="uxprn21"
Reprocess Object
```

for partner webhook operations.

---

# 50. UX-PRN-049 — Consistent Formatting

Shared standards shall exist for:

- Money
- dates
- timestamps
- percentages
- IDs
- status
- phone numbers

---

# 51. UX-PRN-050 — Measure Outcomes, Not Decoration

UX improvement should be evaluated by signals such as:

- Fewer errors
- lower task time
- fewer support escalations
- increased completion
- accessibility compliance

rather than subjective aesthetics alone.

---

# 52. UX Review Checklist

Before release:

```text id="uxprn22"
[ ] Current state is obvious
[ ] Primary task is obvious
[ ] High-risk actions are deliberate
[ ] Unknown outcomes remain explicit
[ ] Error states have recovery guidance
[ ] Permission behavior is understandable
[ ] Sensitive data is minimized
[ ] Loading/empty states exist
[ ] Keyboard/focus behavior works
[ ] Mobile/responsive behavior fits the context
```

---

# 53. Acceptance Criteria

The UX Principles are acceptable when:

1. Interfaces preserve actual system certainty.
2. User tasks drive screen design.
3. high-risk actions receive proportional friction.
4. routine operational work remains efficient.
5. status terminology is explicit.
6. accessibility is embedded in design.
7. sensitive data exposure is minimized.
8. long-running and asynchronous work remains visible.
9. multi-tenant and environment context is unmistakable.
10. product teams can use these principles during design and review.
