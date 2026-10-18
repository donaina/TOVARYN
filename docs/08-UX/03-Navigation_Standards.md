---
id: BOS-UX-NAV-001
title: Navigation Standards
version: 1.0.0
status: Draft
owner: Product Design & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Navigation Standards

## 1. Purpose

This document defines navigation behavior across TOVARYN interfaces.

It covers:

- Global navigation
- Local/module navigation
- breadcrumbs
- tabs
- back behavior
- context preservation
- tenant context
- environment context
- deep links
- responsive navigation

The objective is to make TOVARYN predictable for frequent operational use while preserving security boundaries.

---

# 2. Core Principles

## UX-NAV-PRN-001 — Location Is Always Clear

Users should understand:

- Which module they are in
- which resource they are viewing
- which tenant/environment is active

---

## UX-NAV-PRN-002 — Navigation Follows Work

Navigation should expose business capabilities rather than backend service names.

---

## UX-NAV-PRN-003 — Context Is Preserved

Returning from a detail view should preserve the user's working set where practical.

---

## UX-NAV-PRN-004 — Navigation Does Not Replace Authorization

A hidden menu does not secure a resource.

Every destination shall re-check authorization.

---

# 3. Navigation Layers

TOVARYN may use:

```text id="nav1"
Global Navigation
      ↓
Module Navigation
      ↓
Resource Navigation
      ↓
Task Navigation
```

---

# 4. Global Navigation

Global navigation should contain major work areas relevant to the current user.

Examples:

```text id="nav2"
Home
Customers
Operations
Cases
Approvals
Reconciliation
Treasury
Reports
Partners
Administration
```

Visibility is role and deployment dependent.

---

# 5. Primary Navigation Placement

For desktop staff applications, a persistent left-side navigation is preferred where it supports dense enterprise workflows.

Alternative patterns may be used if the shell remains consistent.

---

# 6. Navigation Density

Global navigation shall avoid excessive top-level entries.

Related capabilities should be grouped under broader business areas.

---

# 7. New Top-Level Items

A new module shall not automatically create a new top-level item.

Design review should first consider whether it belongs under an existing workspace.

---

# 8. Navigation Labels

Labels should use user-facing business language.

Prefer:

```text id="nav3"
Approvals
```

over:

```text id="nav4"
Workflow Engine
```

---

# 9. Active State

The current navigation item shall be visually and programmatically identifiable.

---

# 10. Collapsed Navigation

Collapsed navigation may use icons, but icons alone shall not make meaning ambiguous.

Tooltips or accessible labels shall remain available.

---

# 11. Module Navigation

Large modules may have secondary navigation.

Example:

```text id="nav5"
Reconciliation
├── Overview
├── Runs
├── Exceptions
└── Rules
```

---

# 12. Secondary Navigation Pattern

Within one module, use one consistent pattern such as:

- Sub-navigation
- tabs
- sidebar

rather than mixing several competing local navigation models without reason.

---

# 13. Breadcrumbs

Breadcrumbs are recommended for deep hierarchical administrative flows.

Example:

```text id="nav6"
Partners
/
Acme Fintech
/
Applications
/
Production App
```

---

# 14. Breadcrumb Semantics

Breadcrumbs represent hierarchy.

They shall not be used as arbitrary action history.

---

# 15. Breadcrumb Links

Each intermediate breadcrumb should be clickable where appropriate.

---

# 16. Resource Header Navigation

A resource page should show:

- Resource identity
- status
- context
- primary actions

before secondary sections.

---

# 17. Resource Tabs

Tabs are appropriate for parallel views of one resource.

Example:

```text id="nav7"
Overview | Accounts | Cases | Documents | Activity
```

---

# 18. Tab Behavior

Tabs should:

- Preserve resource context
- support deep linking where practical
- indicate active state
- remain keyboard navigable

---

# 19. Avoid Nested Tabs

Deeply nested tab structures create confusion.

If more than one level is needed, reconsider information architecture.

---

# 20. Back Navigation

The browser Back button should behave predictably.

Custom application back buttons should only be used where they add contextual value.

---

# 21. Contextual Return

Example:

```text id="nav8"
Cases
Filtered: Priority = High

→ Open CASE-1001
→ Resolve
→ Back to High-Priority Cases
```

The filter should remain where practical.

---

# 22. List State Preservation

When moving from list to detail and back, preserve applicable:

- Search
- filters
- sort
- page/cursor
- selected saved view

---

# 23. Cross-Module Links

Related records may link between domains.

Example:

```text id="nav9"
Customer
→ Case
→ Related Transaction
```

Each destination shall independently authorize access.

---

# 24. External Links

Links leaving TOVARYN should be visually distinguishable where that prevents confusion.

---

# 25. New Tab Behavior

Do not force every internal link into a new tab.

Users may choose browser-native new-tab behavior.

High-volume operational workflows may intentionally open detail in side panels or new tabs where tested.

---

# 26. Deep Links

Important resources should support stable URLs.

Examples:

```text id="nav10"
/customers/{id}
/cases/{id}
/partners/{id}
```

---

# 27. Deep-Link Security

Deep links shall never bypass:

- Authentication
- tenant validation
- resource authorization

---

# 28. URL State

Where useful, filters and tabs may be reflected in the URL.

Example:

```text id="nav11"
/cases?status=OPEN&priority=HIGH
```

This supports:

- Bookmarking
- sharing
- browser navigation

provided sensitive information is not placed in URLs.

---

# 29. Sensitive URL Data

Do not place:

- Tokens
- passwords
- private keys
- full sensitive documents

in query strings or paths.

---

# 30. Search Navigation

Selecting a global search result should navigate directly to the authoritative resource view where possible.

---

# 31. Search Result Context

Search results should show enough context to distinguish similarly named resources.

Example:

```text id="nav12"
John Doe
Customer
ID: CUS-1002
Branch: Ikeja
```

subject to field-visibility permissions.

---

# 32. Home Navigation

Home should provide direct access to:

- Assigned work
- urgent items
- recent resources
- saved views

where relevant.

---

# 33. Favorites

Favorites may link to:

- Reports
- saved searches
- dashboards
- resources

Favorites remain user- and tenant-scoped.

---

# 34. Recent Items

Recent navigation history should avoid exposing resource names from tenants or contexts no longer authorized.

---

# 35. Multi-Tenant Context

Cross-tenant administrators shall see active tenant context persistently.

---

# 36. Tenant Switcher

If a tenant switcher exists:

- It shall clearly show the selected tenant.
- switching shall reload/re-evaluate authorization.
- tenant-specific unsaved work should trigger appropriate warning.

---

# 37. Tenant Context in URL

Tenant context may be represented in:

- Session
- route
- subdomain
- trusted application state

according to architecture.

The UI shall not allow unauthorized tenant switching through URL manipulation.

---

# 38. Partner Application Context

Partner Portal should clearly expose:

```text id="nav13"
Partner
→ Application
→ Environment
```

---

# 39. Environment Indicator

Sandbox and Production shall be visually distinct.

The current environment shall remain visible on credential, webhook, and API configuration pages.

---

# 40. Environment Switching

Switching between sandbox and production should:

- Preserve application identity where appropriate
- re-fetch environment-specific data
- avoid carrying unsaved secret/configuration state

---

# 41. Production Warning

High-risk production configuration areas may include stronger environment banners.

Avoid excessive warning banners across ordinary production usage where they create alert fatigue.

---

# 42. Modal Navigation

Modals should not contain complex multi-page navigation.

If a task grows beyond a focused interaction, use a dedicated page or stepper.

---

# 43. Drawer Navigation

A side drawer can support quick inspection without leaving a work queue.

The URL may update if deep linking to drawer state is valuable.

---

# 44. Unsaved Changes

Navigation away from a modified form should warn users when meaningful unsaved changes would be lost.

---

# 45. Auto-Saved Interfaces

If a page auto-saves:

- Save state shall be visible.
- navigation should not imply unsaved work when everything is persisted.

---

# 46. Keyboard Navigation

Navigation components shall support logical keyboard interaction.

---

# 47. Focus After Navigation

After route change, focus should move to a meaningful location such as:

- Page heading
- main content

rather than remaining on a removed navigation element.

---

# 48. Responsive Navigation

Desktop staff navigation may collapse on smaller screens.

Customer and partner experiences may use patterns such as:

- Bottom navigation
- hamburger menu
- responsive sidebar

based on task context.

---

# 49. Mobile Staff Experience

Dense staff modules may provide limited mobile functionality rather than forcing every desktop feature into small-screen navigation.

---

# 50. Navigation Error State

If a previously valid bookmarked route is no longer available due to permissions, display an appropriate:

- not authorized
- not found

state rather than redirecting silently to an unrelated page.

---

# 51. Disabled Navigation Items

Navigation items generally should be hidden when the user has no capability to use them.

Disabled items are appropriate when they explain an upcoming/unavailable state.

---

# 52. Feature Flags

Navigation linked to feature flags shall update consistently when the feature is disabled.

Hidden navigation shall not be the only feature protection.

---

# 53. Module Unavailability

If a module is temporarily unavailable, navigation may remain visible with a clear service state if users need awareness.

---

# 54. Navigation Analytics

Product telemetry may measure:

- Route usage
- abandoned flows
- search-to-resource navigation
- repeated backtracking

without collecting unnecessary sensitive values.

---

# 55. Acceptance Criteria

Navigation Standards are acceptable when:

1. Users can identify their current module and resource.
2. Top-level navigation remains task-oriented.
3. List/filter context is preserved where practical.
4. Resource tabs and breadcrumbs are used consistently.
5. Deep links re-check authorization.
6. URLs do not expose secrets.
7. Tenant and environment context remain visible.
8. Browser navigation works predictably.
9. Keyboard and focus behavior are supported.
10. Responsive navigation matches the experience type.
