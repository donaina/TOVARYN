---
id: BOS-UX-IA-001
title: Information Architecture
version: 1.0.0
status: Draft
owner: Product Design & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Information Architecture

## 1. Purpose

This document defines how TOVARYN capabilities are organized into understandable user-facing structures.

The information architecture shall help users answer:

- Where am I?
- Where do I go for this task?
- What is related to this record?
- What requires my attention?
- How do I return to my work?

---

# 2. Core Principle

> TOVARYN information architecture shall reflect user work and banking capabilities rather than internal microservice topology.

A user does not need to know which backend service owns a function in order to use it.

---

# 3. Primary Experience Domains

The Staff Portal may expose capability groups such as:

```text id="uxia1"
Home
Customers
Operations
Cases
Approvals
Reconciliation
Treasury
Risk
Reports
Partners
Administration
```

Visibility depends on role and deployment.

---

# 4. Platform vs Institution Capabilities

Some modules may appear only for platform-level users.

Examples:

- Tenant administration
- marketplace
- platform health
- global configuration

Institution staff should not see irrelevant platform infrastructure.

---

# 5. Home

Home should answer:

```text id="uxia2"
What requires my attention now?
```

Potential content:

- Assigned work
- pending approvals
- SLA risks
- recent alerts
- operational exceptions
- shortcuts

---

# 6. Role-Specific Home

Home content should vary by role.

Example:

```text id="uxia3"
Operations Officer
→ assigned requests
→ failed transactions
→ reconciliation exceptions

Relationship Manager
→ assigned customers
→ upcoming appointments
→ open service cases
```

---

# 7. Customers

Customer workspace may organize:

```text id="uxia4"
Search
Customer 360
Relationships
Documents
Cases
Accounts
Activity
```

Financial information retrieved from the CBA should remain clearly contextualized.

---

# 8. Customer 360

Customer 360 is a composite experience, not one monolithic source of truth.

Potential layout:

```text id="uxia5"
Customer Header

Overview
├── Identity
├── Relationship
├── Accounts
├── Active Cases
├── Risk / Compliance Context
└── Recent Activity

Tabs
├── Accounts
├── Transactions
├── Cases
├── Documents
├── Interactions
└── Audit / Timeline where permitted
```

---

# 9. Operations

Operations workspace should focus on work queues.

Possible structure:

```text id="uxia6"
Operations
├── My Work
├── Unassigned
├── Exceptions
├── Failed / Pending Operations
└── Operational Requests
```

---

# 10. Cases

Case Management should organize:

```text id="uxia7"
Cases
├── My Cases
├── Team Queue
├── Complaints
├── SLA Risk
├── Closed
└── Search
```

---

# 11. Approvals

Approvals should be a first-class workspace.

Example:

```text id="uxia8"
Approvals
├── Pending My Approval
├── Submitted by Me
├── Returned
├── Escalated
└── History
```

---

# 12. Reconciliation

Suggested structure:

```text id="uxia9"
Reconciliation
├── Overview
├── Runs
├── Exceptions
├── Rules
└── Reports
```

---

# 13. Treasury

Suggested structure:

```text id="uxia10"
Treasury
├── Overview
├── Positions
├── Settlement Obligations
├── Limits
├── Counterparties
└── Alerts
```

---

# 14. Risk

Suggested structure:

```text id="uxia11"
Risk
├── Alerts
├── Investigations
├── Rules
├── Operational Risk Events
└── Reports
```

Exact scope depends on enabled Risk capabilities.

---

# 15. Reports

Reports should organize:

- Favorites
- Recent
- Scheduled
- Available reports
- Generated exports

---

# 16. Partners

BaaS administration may use:

```text id="uxia12"
Partners
├── Partner Directory
├── Applications
├── Credentials
├── Entitlements
├── Webhooks
├── Usage
└── Billing
```

---

# 17. Administration

Administration should be grouped by task rather than a flat settings list.

Possible:

```text id="uxia13"
Administration
├── Users & Access
├── Configuration
├── Reference Data
├── Workflows
├── Products
├── Integrations
├── Notifications
├── Security
└── Audit
```

---

# 18. Contextual Administration

Where possible, configure a resource from its own context.

Example:

```text id="uxia14"
Partner
→ Webhooks
```

may be easier than forcing users to navigate:

```text id="uxia15"
Administration
→ Integrations
→ Webhooks
→ Search Partner
```

---

# 19. Global Search

Enterprise Search should provide a universal lookup for authorized:

- Customers
- accounts
- cases
- transactions
- documents
- partners

---

# 20. Search Result Types

Results should clearly indicate type.

Example:

```text id="uxia16"
Ayoola Aina
Customer

TRF-90821
Transaction

CASE-10043
Complaint Case
```

---

# 21. Global Search Scope

Search shall not expose results outside the user's:

- Tenant
- role
- permission
- partner context

---

# 22. Breadcrumbs

Deep administrative or domain pages should support location awareness through breadcrumbs where useful.

Example:

```text id="uxia17"
Partners
/
Acme Fintech
/
Applications
/
Mobile App
```

---

# 23. Resource Header

Major resource pages should use a consistent header.

Example:

```text id="uxia18"
CASE-10043
Transfer Dispute

Status: OPEN
Priority: HIGH
Owner: Operations Team
```

with contextual actions.

---

# 24. Summary vs Detail

Resource pages should begin with a summary of information required to understand the record.

Detailed raw metadata should not dominate the first screen.

---

# 25. Tabs

Tabs are appropriate when content represents parallel aspects of one resource.

Example:

```text id="uxia19"
Customer

Overview | Accounts | Cases | Documents | Activity
```

---

# 26. Avoid Excessive Tabs

Do not create a tab for every field group.

Tabs should represent meaningful conceptual sections.

---

# 27. Drawers

Drawers are suitable for:

- Quick record inspection
- secondary details
- lightweight edit
- context-preserving actions

---

# 28. Modal Dialogs

Modals are appropriate for:

- Confirmation
- short focused task
- high-impact action explanation

Long multi-step workflows should generally use dedicated pages or steppers.

---

# 29. Timeline

Timeline is useful for resources with meaningful historical activity.

Examples:

- Case
- workflow
- customer interaction
- partner lifecycle

---

# 30. Timeline Events

Timeline entries should identify:

- Action
- actor
- timestamp
- relevant status
- detail

---

# 31. Work Queues

Operational queues should expose:

- Count
- filters
- priority
- age
- SLA state
- assignment

---

# 32. Saved Views

High-volume staff workflows should support saved views where practical.

Example:

```text id="uxia20"
My High-Priority Transfer Exceptions
```

---

# 33. Cross-Domain Links

Related records should link contextually.

Example:

```text id="uxia21"
Transaction
→ related Case

Case
→ related Customer

Customer
→ related Documents
```

---

# 34. Cross-Domain Navigation

Links shall preserve authorization.

A visible relationship does not guarantee access to the linked resource.

---

# 35. Context Preservation

When a user drills into a record from a filtered list, returning should preserve:

- Filters
- sort
- pagination
- search

where practical.

---

# 36. Primary vs Secondary Actions

Each page should have a clear primary action if one exists.

Secondary actions belong in:

- action menu
- contextual controls
- secondary buttons

---

# 37. Destructive Actions

Destructive actions should not compete visually with the normal primary action.

---

# 38. Dashboard Information Hierarchy

Dashboards should prioritize:

1. Requires action
2. Operational exceptions
3. trend/context
4. informational metrics

Do not place vanity metrics above urgent work.

---

# 39. Dashboard Drill-Down

Dashboard metrics should link to the relevant underlying records where permissions allow.

Example:

```text id="uxia22"
23 SLA-Breached Cases
→ filtered Cases view
```

---

# 40. Status Grouping

Workspaces should organize resources by actionable state where useful.

Example:

```text id="uxia23"
Needs Attention
In Progress
Waiting
Completed
```

while preserving actual domain status underneath.

---

# 41. Customer-Facing IA

Customer channels should be simpler.

Potential top-level model:

```text id="uxia24"
Home
Accounts
Payments
Cards
Support
Profile
```

Exact functionality depends on institution deployment.

---

# 42. Partner Portal IA

Suggested Partner Portal:

```text id="uxia25"
Overview
Applications
API Access
Webhooks
Usage
Billing
Documentation
Support
```

---

# 43. Application Context

Partner Portal should require clear selected:

```text id="uxia26"
Application
+
Environment
```

before performing credential/webhook operations.

---

# 44. Sandbox vs Production

Environment must remain visually obvious.

Example:

```text id="uxia27"
Acme Mobile
PRODUCTION
```

---

# 45. Platform Administrator IA

Platform administrators may need an initial tenant selector before entering tenant-specific context.

Example:

```text id="uxia28"
Platform
→ Tenants
→ Katsu MFB
→ Administration
```

---

# 46. Tenant Context Indicator

When operating inside tenant context, the current tenant shall remain visible in the shell/header.

---

# 47. Avoid Tenant Context Leakage

Opening links in new tabs or restoring sessions shall preserve the intended tenant context safely.

---

# 48. Navigation Permission

Menu items may be hidden based on authorization.

Backend permission remains authoritative.

---

# 49. Favorites

Users may favorite:

- Reports
- saved views
- customers
- dashboards

where appropriate.

---

# 50. Recent Items

Recent-resource navigation can improve high-volume staff efficiency.

Sensitive recent history shall be role/tenant isolated.

---

# 51. Deep Linking

Important TOVARYN resources should support stable deep links where security permits.

Example:

```text id="uxia29"
/cases/<id>
```

The target page must re-check authorization.

---

# 52. Browser Navigation

Back/forward navigation should behave predictably.

Application routing should not trap users unnecessarily.

---

# 53. Page Titles

Browser/page titles should identify current resource or workspace.

Example:

```text id="uxia30"
CASE-10043 · Cases · TOVARYN
```

---

# 54. Empty Navigation States

If a user has no access to any module in a category, do not show an empty top-level category.

---

# 55. Information Architecture Review

New modules shall define:

- Primary users
- top-level location
- resource hierarchy
- search behavior
- related resources
- primary actions
- permission behavior

before UX implementation.

---

# 56. Module Placement Rule

New functionality shall not automatically create a new top-level navigation item.

It should first be evaluated as part of an existing user workflow.

---

# 57. IA Acceptance Criteria

The Information Architecture is acceptable when:

1. Navigation reflects user work rather than microservices.
2. Home prioritizes assigned/urgent activity.
3. Customer 360 acts as a composite view without implying data ownership.
4. Operations, Cases, Approvals, Reconciliation, Treasury, Risk, Reports, Partners, and Administration have clear conceptual homes.
5. related records are contextually linked.
6. global search remains permission-aware.
7. filters and navigation context are preserved.
8. multi-tenant and partner environment context remain explicit.
9. new modules do not automatically expand top-level navigation.
10. the structure can support both dense staff workflows and simpler partner/customer experiences.
