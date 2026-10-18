---
id: BOS-UX-RESP-001
title: Responsive Design Standards
version: 1.0.0
status: Draft
owner: Product Design & Frontend Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Responsive Design Standards

## 1. Purpose

This document defines how TOVARYN interfaces adapt across screen sizes and device classes.

TOVARYN includes different experience types with different responsive requirements:

```text id="resp1"
Staff Portal
Partner Portal
Platform Administration
Customer Digital Channels
```

Responsive design shall preserve task usability rather than merely shrink desktop layouts.

---

# 2. Core Principle

> Responsive TOVARYN experiences shall adapt the information hierarchy and interaction model to the device, not simply scale the desktop interface down.

---

# 3. Experience Strategy

TOVARYN does not require every feature to have identical functionality across every screen size.

Responsive scope depends on:

- User
- task
- risk
- information density
- device context

---

# 4. Staff Portal

Staff Portal is primarily optimized for:

```text id="resp2"
Desktop / Laptop
```

because many workflows require:

- Dense tables
- multiple data points
- document review
- reconciliation
- financial comparison
- operational queues

---

# 5. Staff Mobile Support

Selected staff functions may support smaller screens.

Examples may include:

- Viewing assigned work
- simple approval
- case status
- alerts

where the task can be completed safely.

---

# 6. Complex Staff Workflows

Complex tasks may intentionally require a larger screen.

Examples may include:

- Large reconciliation workbench
- complex treasury analysis
- detailed configuration
- multi-document review

This limitation should be explicit rather than delivering an unsafe compressed experience.

---

# 7. Partner Portal

Partner Portal should generally support:

- Desktop
- tablet
- practical mobile viewing

because partner administrators may need to inspect:

- Applications
- usage
- webhook deliveries
- support information

from multiple device types.

---

# 8. Partner High-Risk Operations

Production credential and security configuration flows may use additional safeguards on small screens if context is constrained.

---

# 9. Customer Digital Channels

Customer-facing experiences should generally be designed mobile-first where mobile usage is expected.

---

# 10. Responsive Foundations

Layouts should be built using:

- Flexible containers
- grid/flex layouts
- responsive spacing
- content-based adaptation

rather than fixed desktop widths.

---

# 11. Breakpoints

Breakpoint values shall be centralized in the design system.

They should represent meaningful layout transitions rather than device-brand assumptions.

---

# 12. No Device-Specific Assumption

Avoid designing specifically for:

```text id="resp3"
iPhone model X
Laptop model Y
```

Design for capabilities and available viewport.

---

# 13. Content Priority

When space decreases:

1. Preserve identity.
2. preserve current status.
3. preserve critical actions.
4. preserve risk/warnings.
5. progressively hide secondary detail.

---

# 14. Do Not Hide Critical Information

Responsive layouts shall not remove information required for a safe decision merely to fit a small screen.

---

# 15. Navigation

Desktop Staff Portal may use persistent sidebar navigation.

At smaller widths, it may collapse into a drawer/menu.

---

# 16. Navigation State

Collapsed navigation shall still show:

- Current module
- tenant context where relevant
- environment where relevant

---

# 17. Tenant Context

Cross-tenant administrators shall not lose active tenant visibility on smaller screens.

---

# 18. Partner Environment

`SANDBOX` versus `PRODUCTION` shall remain clearly visible regardless of viewport.

---

# 19. Tables

Tables require explicit responsive behavior.

Possible strategies:

- Hide low-priority columns
- horizontal scrolling
- sticky identity column
- stacked row/card representation
- desktop-only advanced grid

---

# 20. Table Transformation

A table should only transform into cards if comparison between columns is not essential.

---

# 21. Horizontal Scrolling

Horizontal scrolling is acceptable for data structures that genuinely require two-dimensional comparison.

---

# 22. Forms

Forms should typically transition from multi-column to single-column layouts on narrower screens.

---

# 23. Form Field Width

Input width should reflect expected content where possible.

On mobile, full-width fields are often appropriate.

---

# 24. Keyboard Types

Customer mobile forms should request suitable keyboards for:

- Numeric input
- phone
- email

where supported.

---

# 25. Action Placement

Critical actions should remain reachable without requiring excessive scrolling.

---

# 26. Sticky Actions

Long mobile forms may use a sticky action area if it does not obscure content or accessibility controls.

---

# 27. Modals

Large desktop modals may become:

- Full-screen dialogs
- dedicated routes

on smaller screens.

---

# 28. Drawers

Side drawers may become full-screen sheets/pages on mobile.

---

# 29. Hover

Responsive interactions shall never depend on hover alone.

---

# 30. Touch

Touch controls should provide sufficient spacing and target size.

---

# 31. Gestures

Essential functionality shall not require undiscoverable gestures.

Provide visible alternatives.

---

# 32. Typography

Typography should scale within controlled ranges.

Avoid reducing text below usable sizes simply to fit more content.

---

# 33. Line Length

Large-screen content should not create excessively long text lines.

---

# 34. Dashboard Layout

Desktop dashboards may use multiple columns.

Smaller screens should reorder cards by importance.

---

# 35. Dashboard Priority

Responsive reordering shall prioritize:

```text id="resp4"
Requires Action
→ Exceptions
→ Operational Status
→ Trends
→ Informational Metrics
```

where appropriate.

---

# 36. Charts

Charts shall adapt without losing:

- Labels
- units
- legends
- accessible alternatives

---

# 37. Chart Simplification

Mobile charts may show less secondary detail while preserving underlying meaning.

---

# 38. Customer 360

Desktop Customer 360 may display several panels.

Mobile layouts should stack them by priority.

---

# 39. Approval UX

Small-screen approval shall still show all decision-critical information before the approval action.

---

# 40. Approval Action Position

The approve button shall not appear before required risk/context information in the reading flow.

---

# 41. Documents

Document review may require:

- Zoom
- rotate
- page navigation

Responsive document viewers shall not make supporting evidence unreadable.

---

# 42. Multi-Document Review

Complex multi-document comparison may require desktop.

---

# 43. Search

Global search should remain easily accessible at all supported widths.

---

# 44. Filters

Desktop filter panels may become:

- Drawer
- bottom sheet
- dedicated filter screen

on mobile.

---

# 45. Active Filters

Active filters must remain visible after the filter panel closes.

---

# 46. Saved Views

Saved operational views should remain accessible where the underlying workflow is supported on the device.

---

# 47. Responsive Errors

Error messages shall remain near their related controls.

They shall not be hidden off-screen.

---

# 48. Toasts

Mobile toasts shall not obscure:

- Primary actions
- navigation
- important input

---

# 49. Virtual Keyboard

Forms shall remain usable when the on-screen keyboard reduces viewport height.

---

# 50. Orientation

Interfaces should support appropriate orientation changes unless the task genuinely requires a specific orientation.

---

# 51. Safe Areas

Mobile layouts should account for platform safe areas where relevant.

---

# 52. Performance

Responsive/mobile experiences should consider:

- Network variability
- device capability
- asset size
- initial payload

---

# 53. Progressive Loading

Load the most important information first where practical.

---

# 54. Images

Responsive images should avoid downloading unnecessarily large assets.

---

# 55. Offline Awareness

Customer channels may need explicit connectivity state.

Do not imply a financial command completed if connectivity disappeared before confirmation.

---

# 56. Responsive Testing

Testing should include representative:

- Narrow mobile
- wider mobile
- tablet
- laptop
- desktop

viewport categories.

Exact devices may vary.

---

# 57. Browser Support

Supported browsers and minimum versions shall be defined separately through product/engineering support policy.

---

# 58. Zoom Testing

Desktop layouts shall be tested under browser zoom because effective viewport width may change substantially.

---

# 59. Text Expansion

Layouts shall tolerate longer localized strings without:

- Truncating critical actions
- overlapping
- hiding status

---

# 60. Responsive Accessibility

Responsive transformations shall preserve:

- Semantic order
- focus order
- labels
- status relationships

---

# 61. Source Order

DOM/source order should remain logical even when CSS visually rearranges content.

---

# 62. Content Truncation

Truncation may be used for:

- Long references
- filenames
- secondary descriptions

provided the full value is accessible where needed.

Critical status/action text should generally not be truncated.

---

# 63. Acceptance Criteria

Responsive Design Standards are acceptable when:

1. Each experience defines its device strategy.
2. Staff Portal remains desktop-first where workflow density requires it.
3. customer channels can support mobile-first experiences.
4. critical context is never hidden merely to fit a viewport.
5. tables have explicit responsive behavior.
6. forms and navigation adapt appropriately.
7. tenant and environment context remain visible.
8. touch and keyboard interactions remain usable.
9. responsive transformations preserve accessibility.
10. unsupported complex small-screen workflows are explicitly identified rather than poorly compressed.
