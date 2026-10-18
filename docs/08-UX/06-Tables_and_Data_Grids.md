---
id: BOS-UX-TABLE-001
title: Tables and Data Grids
version: 1.0.0
status: Draft
owner: Product Design & Frontend Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Tables and Data Grids

## 1. Purpose

This document defines how TOVARYN presents structured collections of operational data.

It applies to:

- Work queues
- customer lists
- transaction lists
- case lists
- reconciliation exceptions
- partner applications
- audit events
- configuration records
- reports
- administrative records

The goal is to support high-volume, repeatable work without sacrificing clarity, accessibility, or performance.

---

# 2. Core Principles

## UX-TABLE-PRN-001 — Tables Are for Comparison

Use tables when users need to compare records across consistent attributes.

## UX-TABLE-PRN-002 — Show What Supports the Task

Columns shall be selected based on user decisions, not because every database field is available.

## UX-TABLE-PRN-003 — Keep Collections Bounded

Large datasets shall use pagination, filtering, or virtualization rather than rendering uncontrolled record counts.

## UX-TABLE-PRN-004 — Data Density Must Remain Scannable

Dense does not mean cluttered.

---

# 3. Table Anatomy

A standard TOVARYN data grid may contain:

```text id="table1"
Toolbar
├── Search
├── Filters
├── Saved View
├── Actions
└── Export where permitted

Header
├── Columns
└── Sort Controls

Body
├── Rows
└── Row Actions

Footer
└── Pagination / Result Metadata
```

---

# 4. Column Selection

Default columns should answer the most important questions.

Example for cases:

```text id="table2"
Case Reference
Customer
Type
Status
Priority
Owner
SLA
Created
```

---

# 5. Avoid Excessive Columns

If users must horizontally scroll through dozens of fields to understand a record, the view likely needs:

- Fewer defaults
- customizable columns
- a detail drawer
- a dedicated detail page

---

# 6. Column Priority

Columns should be ordered by:

1. Resource identity
2. decision-critical status/context
3. primary operational metadata
4. secondary detail

---

# 7. Fixed Identity Column

For wide tables, the primary identity column may remain sticky.

Example:

```text id="table3"
Case Reference
```

---

# 8. Sticky Header

Long tables should use sticky headers where this improves readability.

---

# 9. Column Alignment

Recommended:

- Text: left
- Numeric values: right
- Status: consistent
- Actions: right

---

# 10. Monetary Values

Money should display:

- Amount
- currency
- proper grouping
- consistent decimal precision

Example:

```text id="table4"
NGN 1,250,000.00
```

---

# 11. Numeric Comparison

Numeric columns should use consistent formatting to support scanning.

---

# 12. Dates

Table dates should use a concise, readable format.

Exact timestamp may be available through:

- Secondary text
- tooltip
- detail drawer

where needed.

---

# 13. Relative Time

Relative time such as:

```text id="table5"
5 min ago
```

can support operational queues, but the exact timestamp should remain available where precision matters.

---

# 14. Status

Status shall use standardized status components.

Example:

```text id="table6"
PENDING APPROVAL
```

not color alone.

---

# 15. SLA Status

Operational queues may show SLA through:

- Remaining time
- breached state
- at-risk indicator

The meaning shall be explicit.

---

# 16. Row Click

If the whole row is clickable:

- Keyboard access shall exist.
- nested controls shall behave predictably.
- users should understand what opens.

---

# 17. Row Actions

Use row actions for context-specific operations.

Examples:

```text id="table7"
View
Assign
Retry
Resolve
```

---

# 18. Action Overflow

Rare secondary actions may use an overflow menu.

Critical primary queue actions may remain directly visible.

---

# 19. Destructive Actions

Destructive row actions should not appear beside routine actions without visual distinction.

---

# 20. Bulk Selection

Bulk selection is appropriate when the same safe operation applies to several records.

---

# 21. Bulk Action Safety

Bulk operations shall clearly show:

- Number selected
- action
- consequence

---

# 22. Bulk Financial Actions

Mass financial execution requires explicit product and risk design.

Bulk selection shall not be introduced merely because the table component supports it.

---

# 23. Select All

"Select all" shall define whether it means:

```text id="table8"
All records on current page
```

or:

```text id="table9"
All records matching the current query
```

These semantics must not be ambiguous.

---

# 24. Search

Table search should target documented searchable fields.

---

# 25. Filters

Filters shall reflect operational needs.

Examples:

- Status
- priority
- owner
- date
- branch
- product
- partner
- SLA

---

# 26. Filter Visibility

Active filters shall remain visible.

Users should understand why records are missing.

---

# 27. Filter Chips

Applied filters may appear as removable chips.

Example:

```text id="table10"
Status: OPEN
Priority: HIGH
```

---

# 28. Filter Reset

Provide a clear way to reset filters.

---

# 29. Saved Views

High-volume operational grids should support saved views where useful.

Example:

```text id="table11"
My High-Priority Exceptions
```

---

# 30. Saved View Scope

Saved views may be:

- Personal
- Team-shared
- tenant-wide

according to permissions.

---

# 31. Sort

Sortable columns shall visually indicate:

- Current sort field
- direction

---

# 32. Default Sort

Every grid shall have a deterministic default sort.

Example:

```text id="table12"
Newest First
```

or:

```text id="table13"
Highest Priority, Oldest First
```

depending on workflow.

---

# 33. Multi-Column Sort

Only introduce multi-column sort if users genuinely need it.

---

# 34. Client vs Server Sort

Large datasets shall use server-side sorting.

Client-only sorting of one partial page shall not imply the full dataset is sorted.

---

# 35. Pagination

Pagination shall match API semantics.

For cursor-based APIs, use controls such as:

```text id="table14"
Previous
Next
```

rather than displaying invented total page counts.

---

# 36. Result Count

If exact total count is unavailable or expensive, the UI shall not fabricate one.

It may show:

```text id="table15"
Showing 50 results
```

without claiming:

```text id="table16"
of 2,481
```

unless that count is known.

---

# 37. Page Size

Where configurable, offer a limited set of approved values.

Avoid arbitrary user-entered page sizes.

---

# 38. Infinite Scroll

Infinite scroll is generally not preferred for staff operational grids that require:

- Selection
- comparison
- return-to-position
- auditability

It may be suitable for selected customer-facing feeds.

---

# 39. Virtualization

Virtualization may improve rendering of large local datasets but does not replace server-side pagination or bounded API responses.

---

# 40. Loading State

Loading should preserve table structure.

Use:

- Skeleton rows
- local loading indicator

rather than replacing the entire page unexpectedly.

---

# 41. Refresh

Operational grids may support manual refresh.

Auto-refresh should not interrupt user selection or active work.

---

# 42. Data Freshness

Where timing matters, show:

```text id="table17"
Last updated 10:42
```

or equivalent freshness information.

---

# 43. Real-Time Updates

If records update in real time, avoid moving rows under the user's cursor unexpectedly.

Potential pattern:

```text id="table18"
3 new items available — Refresh
```

---

# 44. Empty State

Differentiate:

```text id="table19"
No records exist.
```

from:

```text id="table20"
No records match your filters.
```

---

# 45. Error State

A failed data load should provide:

- Clear explanation
- retry
- correlation/support reference where applicable

---

# 46. Partial Data Failure

If only a secondary column/service fails, consider showing degraded data rather than failing the entire grid.

---

# 47. Missing Values

Use a consistent representation for missing information.

Examples:

```text id="table21"
—
Not available
```

Do not use blank cells when blank could be mistaken for a rendering error.

---

# 48. Sensitive Data

Sensitive values shall be:

- Masked
- omitted
- permission-gated

according to role and classification.

---

# 49. Column Customization

Power users may be allowed to:

- Show/hide columns
- reorder selected columns
- save the arrangement

where useful.

---

# 50. Required Columns

Some columns may remain mandatory because they preserve context or safety.

Example:

```text id="table22"
Environment
```

in a production partner-credential list.

---

# 51. Column Resizing

Column resizing may be supported in dense desktop workspaces.

---

# 52. Density

Staff grids may support:

```text id="table23"
Comfortable
Compact
```

density.

Compact mode shall still meet interaction and accessibility requirements.

---

# 53. Detail Drawer

A detail drawer is useful when users need to inspect several records without losing queue context.

---

# 54. Drawer Content

The drawer should show:

- Identity
- key status
- relevant summary
- actions

without duplicating every detail from the full resource page.

---

# 55. Table Links

Resource identifiers should usually link to the full detail page.

---

# 56. Export

Export shall be available only where:

- Authorized
- operationally justified

---

# 57. Export Scope

Export should clearly state whether it includes:

- Current page
- selected rows
- all filtered records

---

# 58. Large Export

Large exports should use async report generation rather than attempting immediate browser download.

---

# 59. Export Sensitive Data

Sensitive exports may require:

- Additional permission
- reason
- audit
- secure temporary download

---

# 60. Print

Print views should be deliberately designed where required.

Do not assume a dense interactive grid prints correctly by default.

---

# 61. Accessibility

Tables shall support applicable:

- Semantic headers
- keyboard navigation
- accessible sort announcement
- selectable row controls
- status text

---

# 62. Responsive Behavior

On small screens, a dense staff table may:

- reduce columns
- use stacked rows/cards
- require desktop for advanced operations

depending on the module.

---

# 63. Horizontal Scroll

If unavoidable, preserve key identity/context columns where possible.

---

# 64. Testing

Grid testing shall cover:

- Sorting
- filtering
- pagination
- empty state
- loading
- access restrictions
- keyboard interaction

---

# 65. Acceptance Criteria

Tables and Data Grids are acceptable when:

1. Default columns support the user task.
2. Data sets are bounded and server-driven at scale.
3. Sorting and filtering are explicit and deterministic.
4. active filters are visible.
5. bulk operations communicate scope clearly.
6. loading, empty, and error states are distinct.
7. sensitive data remains permission-aware.
8. exports are controlled and auditable where needed.
9. keyboard and assistive-technology support exists.
10. users can inspect records without unnecessarily losing queue context.
