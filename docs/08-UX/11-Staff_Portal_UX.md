---
id: BOS-UX-STAFF-001
title: Staff Portal UX
version: 1.0.0
status: Draft
owner: Product Design & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Staff Portal UX

## 1. Purpose

This document defines the experience model for the TOVARYN Staff Portal.

The Staff Portal is the primary operational interface through which authorized institution personnel interact with TOVARYN capabilities.

It shall provide a unified operational experience without pretending that TOVARYN owns financial data belonging to the Core Banking Application.

---

# 2. Core Principle

> The Staff Portal is a banking operations workspace, not a collection of administrative screens.

---

# 3. Primary Users

The portal may serve:

```text id="staff1"
Customer Service Officers
Operations Officers
Relationship Managers
Branch Managers
Compliance Officers
Risk Officers
Finance Officers
Treasury Officers
Platform Administrators
Security Administrators
Integration Engineers
API / Partner Managers
Executives
Auditors
```

Available capabilities depend on authorization and deployment.

---

# 4. Experience Goals

The Staff Portal shall optimize for:

- Operational speed
- situational awareness
- safe decision-making
- clear ownership
- exception handling
- traceability
- reduced system switching

---

# 5. Portal Shell

Conceptual shell:

```text id="staff2"
┌─────────────────────────────────────────────┐
│ Institution / Tenant | Search | User       │
├───────────────┬─────────────────────────────┤
│               │                             │
│ Navigation    │ Main Workspace              │
│               │                             │
│               │                             │
└───────────────┴─────────────────────────────┘
```

---

# 6. Persistent Context

The shell should expose applicable:

- Institution/tenant
- user identity
- environment if relevant
- notifications
- global search

---

# 7. Home Workspace

Home should answer:

```text id="staff3"
What requires my attention?
```

rather than functioning primarily as a decorative dashboard.

---

# 8. Home Components

Potential components include:

- Assigned work
- pending approvals
- cases nearing SLA
- reconciliation exceptions
- operational alerts
- recent resources

according to role.

---

# 9. Role-Specific Home

Example:

```text id="staff4"
Operations Officer
├── My Work
├── Failed/Pending Operations
├── Reconciliation Exceptions
└── Pending Follow-Up
```

---

# 10. Customer Service Home

Potential:

```text id="staff5"
Customer Service
├── Customer Search
├── My Cases
├── Recent Customers
└── SLA Alerts
```

---

# 11. Treasury Home

Potential:

```text id="staff6"
Treasury
├── Positions
├── Settlement Obligations
├── Exceptions
└── Alerts
```

Exact data depends on enabled treasury capability.

---

# 12. Executive Home

Executive views should emphasize:

- Trends
- exceptions
- operational health
- drill-down

rather than exposing operational editing controls unnecessarily.

---

# 13. Global Search

Search shall provide rapid access to authorized resources such as:

- Customer
- account
- transaction
- case
- partner
- document

---

# 14. Search Disambiguation

Results shall identify resource type and useful context.

---

# 15. Customer 360

Customer 360 is a primary staff workspace.

It should aggregate authorized information from relevant domains while preserving source-of-truth boundaries.

---

# 16. Customer Header

Potential:

```text id="staff7"
Customer Name
Customer Reference
Status
Relationship / Segment
Key Risk or Compliance Indicators
```

subject to permissions.

---

# 17. Customer Summary

The overview may contain:

- Identity summary
- contact information
- account summary
- active cases
- documents
- recent interactions
- recent activity

---

# 18. CBA-Sourced Information

Financial information obtained from the CBA should not be presented as TOVARYN-owned ledger truth.

TOVARYN is presenting/orchestrating the authoritative source.

---

# 19. Data Freshness

Where CBA or derived information may not be real-time, freshness should be visible when material.

---

# 20. Customer Actions

Actions may include:

- Create case
- initiate service request
- collect document
- begin approved operational workflow

depending on permission.

---

# 21. Account Context

Account views may show:

- Account identity
- product
- status
- balance
- recent transactions

where available from the CBA.

---

# 22. Financial Action Safety

Financial commands shall:

- identify source/destination
- display amount/currency
- use workflow/approval where required
- preserve idempotency
- expose unknown outcomes correctly

---

# 23. Operations Workspace

Operations should be queue-oriented.

Conceptual:

```text id="staff8"
My Work
Team Queue
Unassigned
Exceptions
Pending External Confirmation
Completed
```

---

# 24. Queue Prioritization

Queues may prioritize based on:

- SLA
- risk
- age
- priority
- assignment

according to configured business rules.

---

# 25. Assignment

Work items should clearly identify:

- Owner
- team
- assignment state

---

# 26. Claiming Work

If users may claim unassigned items, the action should update ownership atomically.

---

# 27. Concurrent Work

If another user claims or changes a record, the current user should receive updated state rather than unknowingly overwrite it.

---

# 28. Case Workspace

Cases should provide:

```text id="staff9"
Summary
Customer / Related Entity
Status
Priority
SLA
Owner
Timeline
Comments
Documents
Related Transactions
Actions
```

where applicable.

---

# 29. Approval Workspace

Approvals shall follow the dedicated Workflow & Approval UX standard.

---

# 30. Reconciliation Workspace

Reconciliation should support:

- Runs
- exceptions
- matching context
- resolution
- evidence

without exposing unnecessary implementation details.

---

# 31. Reconciliation Exception

A reconciliation exception should show:

- Expected record
- observed record
- variance
- source
- relevant references
- resolution actions

---

# 32. Treasury Workspace

Treasury interfaces should prioritize:

- Current positions
- settlement obligations
- liquidity/risk indicators
- exceptions

based on actual configured data sources.

---

# 33. Risk Workspace

Risk users may receive:

- Alerts
- investigations
- rules
- related customer/activity context

according to enabled Risk capabilities.

---

# 34. Compliance Context

Compliance indicators shall be:

- Clear
- appropriately permissioned
- traceable to their source

where applicable.

---

# 35. Reporting Workspace

Staff should be able to:

- Find reports
- generate reports
- schedule where authorized
- view recent outputs
- download securely

---

# 36. Large Reports

Large report generation shall use asynchronous processing.

---

# 37. Partner Administration

Authorized staff may manage:

- Partners
- applications
- entitlements
- credentials
- webhooks
- usage

---

# 38. Sandbox and Production

Partner management shall clearly distinguish environment.

---

# 39. Administration

Administrative capabilities should be grouped into understandable areas.

Potential:

```text id="staff10"
Users & Access
Configuration
Reference Data
Workflows
Products
Integrations
Notifications
Security
Audit
```

---

# 40. Administrative Context

Administration should display the active:

- Tenant
- environment
- configuration scope

before sensitive changes.

---

# 41. Configuration Changes

Sensitive configuration changes may require:

- Reason
- approval
- effective date
- audit

according to configuration policy.

---

# 42. Integration Management

Integration users may inspect:

- Connector state
- configuration
- recent errors
- health
- retry/recovery controls

subject to authorization.

---

# 43. Technical Detail

Technical detail should be progressive.

Operations users may see:

```text id="staff11"
Core Banking service unavailable
```

while integration engineers may additionally inspect:

- Provider code
- request reference
- trace/correlation ID

where safe.

---

# 44. Notifications

Staff notifications should prioritize actionable events.

Examples:

- Approval assigned
- SLA escalation
- case reassignment
- report ready
- integration issue requiring intervention

---

# 45. Notification Center

A notification center may support:

- Unread
- all
- action-required

---

# 46. Notification vs Work Queue

Notifications are not a replacement for durable work queues.

A user should not lose an assigned task merely because a notification was dismissed.

---

# 47. Global Alerts

Broad incidents may appear as banners when they materially affect staff behavior.

---

# 48. Unknown Outcome Queue

Financial operations awaiting confirmation should be discoverable in a dedicated operational view or equivalent filtered queue.

---

# 49. Unknown Outcome Action

Staff may be offered:

- Status enquiry
- reconciliation reference
- escalation

but not unsafe blind resubmission.

---

# 50. Audit Awareness

Controlled resource views should expose relevant history.

Example:

```text id="staff12"
Created by
Submitted by
Approved by
Last updated
```

where applicable.

---

# 51. Audit Portal

Auditors may receive dedicated read-oriented capabilities for:

- Search
- event reconstruction
- evidence packages
- export

subject to strict permissions.

---

# 52. Auditor UX

Audit users should not receive write controls merely because they can inspect sensitive records.

---

# 53. Sensitive Data

Sensitive fields shall follow:

- Data Classification
- role permissions
- masking standards

---

# 54. Reveal Controls

Sensitive-value reveal should:

- Require permission
- be intentional
- be audited where policy requires

---

# 55. Multi-Tenant Administration

Platform-level users with cross-tenant access shall have persistent tenant context.

---

# 56. Tenant Switching

Switching tenants shall:

- Re-evaluate permissions
- clear tenant-specific transient state
- reload data

---

# 57. Cross-Tenant Search

Cross-tenant search shall only exist for explicitly authorized platform roles.

---

# 58. Impersonation

If support impersonation is ever introduced, it requires separate security architecture, audit controls, and explicit visual indication.

It is not assumed by this specification.

---

# 59. Staff Session

Session behavior shall balance:

- Security
- operational continuity
- preservation of legitimate unsaved work

---

# 60. Concurrent Tabs

Staff may work in multiple browser tabs.

TOVARYN shall avoid unsafe assumptions that only one resource/context is open at a time.

---

# 61. Context Per Tab

Tenant/resource context should remain stable within each tab where architecture permits.

---

# 62. Keyboard Efficiency

High-volume staff tasks should support efficient keyboard navigation.

---

# 63. Shortcuts

Domain-specific shortcuts may be introduced only when:

- Discoverable
- safe
- non-conflicting

---

# 64. Dense Mode

Staff Portal may support compact data density for experienced users.

---

# 65. Saved Preferences

Safe preferences may include:

- Density
- saved filters
- visible columns
- favorites

---

# 66. Personalization Boundaries

Personalization shall not hide mandatory:

- Risk warnings
- compliance indicators
- critical status

---

# 67. Responsive Scope

Staff Portal is desktop-first.

Selected capabilities may adapt to tablet/mobile according to Responsive Design Standards.

---

# 68. Accessibility

All supported staff workflows shall follow TOVARYN Accessibility Standards.

---

# 69. Performance

Operational pages should prioritize fast access to task-critical information.

Large secondary data should load progressively where appropriate.

---

# 70. Failure Containment

Failure of one secondary widget should not necessarily make the entire staff workspace unusable.

---

# 71. Read-Only Degraded Mode

Where architecture supports it, selected screens may remain available read-only during dependency degradation.

This behavior must not present stale data as current without indication.

---

# 72. Empty State

Role-specific empty states should be meaningful.

Example:

```text id="staff13"
You have no approvals awaiting action.
```

---

# 73. Permission State

Users shall not see actions they cannot perform unless showing the unavailable action with an explanation improves workflow understanding.

---

# 74. Feature Availability

Disabled modules should not produce broken navigation.

---

# 75. Staff Support Context

Supportable errors may provide:

- Correlation reference
- transaction/reference ID
- time

without exposing secrets or raw stack traces.

---

# 76. Operational Timeline

Material operational resources should expose a timeline where historical state matters.

---

# 77. Data Export

Staff exports shall respect:

- Authorization
- classification
- audit
- size controls
- retention

---

# 78. Print

Where staff require printable evidence, dedicated print/report output should be used rather than relying on arbitrary browser screenshots.

---

# 79. UX Telemetry

Staff UX telemetry may evaluate:

- Task completion time
- queue age
- validation errors
- abandoned workflows
- repeated navigation

without collecting unnecessary sensitive content.

---

# 80. Staff Portal Acceptance Criteria

The Staff Portal UX is acceptable when:

1. Home prioritizes actionable work.
2. Customer 360 combines relevant context without redefining source-of-truth ownership.
3. operations are queue-oriented.
4. approvals preserve maker-checker and workflow semantics.
5. reconciliation, treasury, risk, and reporting have clear workspaces.
6. unknown financial outcomes remain visible and actionable without unsafe retry.
7. tenant and environment context are explicit.
8. technical details are progressively exposed based on role.
9. sensitive data is permission-aware and masked appropriately.
10. the portal supports dense, keyboard-efficient professional workflows while maintaining accessibility.
