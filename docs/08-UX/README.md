---
id: BOS-UX-README-001
title: TOVARYN UX Documentation
version: 1.0.0
status: Draft
owner: Product Design & Product Management
category: UX
parent: TOVARYN
last_updated: 2026-09-25
---

# TOVARYN UX Documentation

## 1. Purpose

This directory defines the user experience standards for TOVARYN across:

- Staff Portal
- Partner Portal
- Administrative interfaces
- Customer-facing digital channels
- Embedded operational tools

The UX layer translates product capabilities into interfaces that are:

- Clear
- Efficient
- Consistent
- Accessible
- Safe for high-impact banking actions
- Appropriate for high-volume operational work

---

# 2. UX Directory

```text id="uxreadme1"
docs/
└── 08-UX/
    ├── README.md
    ├── 01-UX_Principles.md
    ├── 02-Information_Architecture.md
    ├── 03-Navigation_Standards.md
    ├── 04-Design_System.md
    ├── 05-Forms_and_Data_Entry.md
    ├── 06-Tables_and_Data_Grids.md
    ├── 07-Workflow_and_Approval_UX.md
    ├── 08-Error_and_Status_UX.md
    ├── 09-Accessibility.md
    ├── 10-Responsive_Design.md
    ├── 11-Staff_Portal_UX.md
    ├── 12-Partner_Portal_UX.md
    ├── 13-Digital_Channel_UX.md
    └── CHANGELOG.md
```

---

# 3. UX Scope

TOVARYN UX standards apply to interfaces used for:

- Customer servicing
- Operations
- Workflow
- Approvals
- Case management
- Reconciliation
- Treasury
- BaaS administration
- Reporting
- Platform configuration
- Audit
- Risk operations
- Developer/partner management
- Digital banking experiences

---

# 4. Core UX Principle

> TOVARYN interfaces shall make the correct action easy, the risky action deliberate, and the current system state understandable.

---

# 5. UX Goals

TOVARYN interfaces should optimize for:

- Task completion
- Low ambiguity
- Safe decision-making
- Fast operational scanning
- Clear status
- Strong contextual awareness
- Reduced repetitive work
- Predictable interaction patterns
- Accessible usage

---

# 6. User Groups

Primary user groups include:

```text id="uxreadme2"
Staff Users
├── Customer Service
├── Operations
├── Relationship Management
├── Branch Management
├── Compliance
├── Risk
├── Finance
├── Treasury
├── Platform Administration
└── Audit

External Users
├── BaaS Partner Admin
├── Partner Developer
└── Customer
```

Each user group may receive a different experience while still sharing common design foundations.

---

# 7. Role-Based UX

The interface may adapt to:

- Role
- permission
- tenant
- branch
- product
- assigned work

However:

> Interface visibility is not authorization.

The backend remains authoritative for access control.

---

# 8. Experience Layers

TOVARYN UX can be viewed in layers:

```text id="uxreadme3"
Global Navigation
      ↓
Domain Workspace
      ↓
Resource View
      ↓
Task / Decision
      ↓
Confirmation / Outcome
```

---

# 9. Global Navigation

Global navigation should expose major capability areas relevant to the user.

Examples:

- Home
- Customers
- Operations
- Cases
- Approvals
- Reconciliation
- Reports
- Administration

Only relevant areas should appear for a given role.

---

# 10. Domain Workspace

Each domain should provide a task-oriented workspace rather than a collection of unrelated database screens.

Example:

```text id="uxreadme4"
Reconciliation
├── Overview
├── Runs
├── Exceptions
└── Rules
```

---

# 11. Resource Views

Resource detail pages should provide:

- Identity
- status
- key metadata
- actions
- timeline/history
- related records

where applicable.

---

# 12. Action Safety

High-impact actions should use appropriate safeguards such as:

- Clear action naming
- confirmation
- reason input
- approval
- step-up authentication

depending on business risk.

---

# 13. State Visibility

The UI shall make current state explicit.

Examples:

```text id="uxreadme5"
PENDING APPROVAL
PROCESSING
FAILED
UNKNOWN
COMPLETED
SUSPENDED
```

Avoid ambiguous generic states such as:

```text id="uxreadme6"
DONE
OK
ERROR
```

when business meaning requires precision.

---

# 14. Unknown Financial Outcome

Where the platform cannot confirm a financial outcome, the UI shall not display a false failure.

Preferred:

```text id="uxreadme7"
Status:
Outcome Pending Confirmation
```

with guidance for:

- Status enquiry
- reconciliation
- support action

---

# 15. Information Density

Staff interfaces may be information-dense because users operate them professionally and repeatedly.

Density shall remain:

- Structured
- scannable
- consistent
- accessible

rather than visually cluttered.

---

# 16. Progressive Disclosure

Show essential information first.

Secondary or specialist detail may be revealed through:

- Tabs
- drawers
- accordions
- drill-down

---

# 17. Consistency

Shared concepts shall behave similarly across modules.

Examples:

- Status badges
- tables
- filters
- confirmation dialogs
- timestamps
- monetary values
- pagination

---

# 18. Design System

A shared design system shall govern:

- Typography
- spacing
- colors
- icons
- buttons
- forms
- tables
- dialogs
- alerts
- navigation
- status indicators

---

# 19. Accessibility

Accessibility is a baseline product requirement.

Interfaces shall support applicable:

- Keyboard navigation
- focus states
- semantic markup
- contrast
- assistive technology
- zoom/reflow

---

# 20. Responsive Design

Not all TOVARYN features require identical mobile behavior.

The UX shall distinguish:

- Desktop-first operational interfaces
- responsive partner portals
- customer-facing mobile-first experiences

---

# 21. Staff Portal

The Staff Portal is optimized primarily for:

- Desktop/laptop
- high-volume work
- multiple data points
- operational queues
- repeated workflows

---

# 22. Partner Portal

The Partner Portal is optimized for:

- Application management
- credentials
- API docs
- webhooks
- usage
- support
- production promotion

---

# 23. Digital Channels

Customer-facing channels require:

- Simpler interaction
- stronger progressive disclosure
- clear trust indicators
- concise language
- mobile usability

---

# 24. Terminology

UX language shall use business terminology familiar to the target user.

Technical infrastructure terms should not appear unless relevant.

Bad:

```text id="uxreadme8"
HTTP 504 from CBA connector.
```

Better staff-facing message:

```text id="uxreadme9"
The Core Banking service did not respond in time.
```

---

# 25. Error Handling

The UX shall distinguish:

- Input error
- permission denial
- business rejection
- technical failure
- unknown outcome

These should not all appear as:

```text id="uxreadme10"
Something went wrong.
```

---

# 26. Confirmation

Confirmation shall be proportional to action risk.

Low-risk routine actions should not create confirmation fatigue.

High-impact actions require stronger friction.

---

# 27. Notifications

In-product notifications shall support meaningful:

- success
- warning
- error
- action-required

states.

---

# 28. Audit Awareness

Where users perform controlled actions, interfaces should show relevant evidence such as:

- Submitted by
- approved by
- timestamps
- current workflow state

---

# 29. Data Freshness

Derived or cached information should indicate freshness where stale data could affect decisions.

---

# 30. Empty States

Empty states should explain:

- Why there are no records
- Whether filters are active
- What action may be taken

---

# 31. Loading States

Long-running operations shall provide clear progress or status indication.

Avoid leaving users uncertain whether the system accepted the action.

---

# 32. Async UX

For long-running work:

```text id="uxreadme11"
Submit
→ Accepted
→ Processing
→ Final Result
```

The user should be able to leave and later return to the operation state where appropriate.

---

# 33. Localization

The UX architecture should allow:

- Locale-aware dates
- localized labels
- regional formatting

without changing underlying data semantics.

---

# 34. Time

Interfaces shall distinguish where relevant:

- Timestamp
- business date
- value date
- settlement date

---

# 35. Money

Money shall display:

- Currency
- correctly formatted amount
- sign/direction where meaningful

---

# 36. Masking

Sensitive information shall be masked based on:

- Role
- context
- need

---

# 37. Search

Enterprise Search should allow users to locate authorized:

- Customers
- accounts
- cases
- transactions
- documents
- partner records

without bypassing domain permissions.

---

# 38. UX Telemetry

Product teams may measure:

- Completion rate
- error rate
- time on task
- abandonment
- repeated corrections

without collecting unnecessary sensitive content.

---

# 39. UX Documentation Relationship

The UX layer shall remain aligned with:

```text id="uxreadme12"
Product Requirements
        ↓
User Journeys
        ↓
UX Standards
        ↓
Design System
        ↓
Implementation
        ↓
Usability / Accessibility Testing
```

---

# 40. UX Acceptance Criteria

The UX documentation layer is complete when:

1. UX principles are defined.
2. Information architecture is defined.
3. Navigation patterns are standardized.
4. A design-system model exists.
5. Forms and data grids are standardized.
6. Workflow/approval UX is defined.
7. Error/status handling is standardized.
8. Accessibility requirements are defined.
9. Responsive behavior is documented.
10. Staff, Partner, and Digital Channel experiences have dedicated guidance.
