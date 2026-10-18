---
id: BOS-UX-DS-001
title: Design System
version: 1.0.0
status: Draft
owner: Product Design & Frontend Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Design System

## 1. Purpose

This document defines the foundations and governance model for the TOVARYN shared design system.

The design system exists to provide reusable, accessible, consistent components across:

- Staff Portal
- Partner Portal
- Platform Administration
- Customer channels where appropriate

It defines principles and component expectations rather than final visual branding assets.

---

# 2. Core Principle

> Common interactions shall use common components unless the use case genuinely requires a different pattern.

---

# 3. Design System Layers

TOVARYN design system consists of:

```text id="ds1"
Design Tokens
     ↓
Foundations
     ↓
Components
     ↓
Patterns
     ↓
Domain Experiences
```

---

# 4. Design Tokens

Tokens should represent reusable visual decisions.

Examples:

- Color
- spacing
- typography
- radius
- elevation
- motion
- breakpoint

---

# 5. Token Naming

Token names should describe semantic purpose rather than arbitrary value.

Prefer:

```text id="ds2"
color.text.primary
color.status.danger
spacing.md
```

over:

```text id="ds3"
blue500
space16
```

for consumption-facing semantic tokens.

Primitive tokens may exist underneath.

---

# 6. Branding Layer

Institution-specific visual branding may map to shared semantic tokens.

This supports white-label capability without rebuilding each component.

---

# 7. Theme Support

The system may support:

- Light theme
- dark theme
- institution theme

if required.

Component semantics shall remain consistent across themes.

---

# 8. Typography

Typography shall define:

- Display
- heading
- body
- label
- caption
- numeric/tabular text where needed

---

# 9. Typography Hierarchy

Page hierarchy should remain clear without relying solely on font size.

Use:

- Weight
- spacing
- structure
- semantic headings

---

# 10. Numeric Display

Financial tables should use typography that supports efficient comparison of numeric values.

Tabular-number support should be considered where available.

---

# 11. Spacing

A consistent spacing scale shall be used across:

- Layout
- forms
- tables
- cards
- dialogs

---

# 12. Density Modes

Enterprise staff interfaces may support:

```text id="ds4"
Comfortable
Compact
```

density modes if user testing justifies them.

Accessibility shall not be sacrificed for compactness.

---

# 13. Color

Color tokens shall have semantic roles such as:

- Primary
- neutral
- success
- warning
- danger
- information

---

# 14. Color Accessibility

Text and critical controls shall meet approved contrast requirements.

Status shall not depend on color alone.

---

# 15. Status Colors

Status color meaning shall remain consistent across modules.

For example, a danger-style treatment should not mean:

```text id="ds5"
Failed
```

in one module and:

```text id="ds6"
Completed
```

in another.

---

# 16. Icons

Icons should:

- Use a consistent visual family
- support accessible labels where needed
- supplement text rather than replace unclear concepts

---

# 17. Buttons

Core button variants may include:

```text id="ds7"
Primary
Secondary
Tertiary
Destructive
Icon
```

---

# 18. Primary Button

Each focused task should generally have one visually dominant primary action.

---

# 19. Destructive Button

Destructive actions shall use a distinct treatment.

Examples:

- Delete
- revoke
- terminate
- suspend where high-impact

---

# 20. Button Labels

Use specific verbs.

Prefer:

```text id="ds8"
Approve Request
Suspend Partner
Retry Delivery
```

over:

```text id="ds9"
Submit
OK
Proceed
```

where the action has meaningful consequences.

---

# 21. Loading Button

A submitted action should show processing state and prevent accidental duplicate clicks where appropriate.

Backend idempotency remains required.

---

# 22. Inputs

Core input components include:

- Text
- textarea
- number
- money
- date
- datetime
- select
- multi-select
- checkbox
- radio
- switch
- search/autocomplete
- file upload

---

# 23. Labeling

Inputs shall have visible labels or equivalent accessible names.

Placeholder text shall not replace labels.

---

# 24. Helper Text

Helper text should explain:

- Format
- consequence
- optionality

when useful.

---

# 25. Error Text

Validation error should appear close to the field and describe how to fix the issue.

---

# 26. Money Input

Money components should separate:

- Currency
- amount

where multiple currencies are possible.

---

# 27. Date Components

Date/date-time controls shall make clear whether the field represents:

- Calendar date
- timestamp
- business date

---

# 28. Select Components

Use searchable selection for long lists.

Do not force users to scroll through hundreds of options.

---

# 29. Status Badge

A shared status badge component should support:

- Label
- icon where helpful
- semantic tone

The actual text remains the primary state indicator.

---

# 30. Alert Components

Alerts may include:

```text id="ds10"
Information
Success
Warning
Error
Critical
```

Use the lowest appropriate severity.

---

# 31. Toasts

Toasts are suitable for transient feedback such as:

- Saved
- copied
- completed lightweight action

They should not be the only place important errors or irreversible outcomes appear.

---

# 32. Banner

Persistent banners are appropriate for page-level/system conditions such as:

- Degraded integration
- account suspension
- sandbox environment

---

# 33. Cards

Cards should group related information.

Avoid creating a separate card for every small field.

---

# 34. Tables

A shared data-grid foundation shall support applicable:

- Sorting
- filtering
- pagination
- selection
- density
- loading
- empty states

Detailed table standards are defined separately.

---

# 35. Modal

Modals shall be used for short focused tasks.

They shall:

- trap focus appropriately
- support keyboard close when safe
- have explicit title
- have clear action hierarchy

---

# 36. Destructive Modal

A destructive confirmation should state:

- What is being changed
- consequence
- reversibility
- required reason where applicable

---

# 37. Drawer

Drawers may support:

- Quick preview
- supplementary editing
- timeline detail
- lightweight workflows

---

# 38. Tabs

Tabs shall be:

- Keyboard navigable
- clearly selected
- limited to parallel views

---

# 39. Accordion

Accordions are suitable for secondary details.

Critical warnings shall not be hidden inside a collapsed accordion by default.

---

# 40. Pagination

Pagination components shall support the API pagination model.

Cursor-based APIs may display:

- Next
- Previous

rather than fabricated page numbers when total pages are unknown.

---

# 41. Breadcrumb

Breadcrumb component shall represent hierarchy and support accessible navigation.

---

# 42. Command/Search Interface

Global search/command interfaces should:

- identify result type
- support keyboard navigation
- respect permissions

---

# 43. Timeline

A shared timeline component should support:

- Event
- actor
- timestamp
- detail
- status changes

---

# 44. Activity Entry

Activity entries should visually differentiate:

- User action
- automated system action
- external provider action

where useful.

---

# 45. Empty State

Shared empty-state component may include:

- Explanation
- illustration/icon if useful
- primary action where applicable

---

# 46. Skeleton

Skeleton loaders should roughly reflect the expected content structure.

Avoid skeleton animation for actions that complete almost instantly.

---

# 47. Progress

Progress components may include:

- Spinner
- progress bar
- stepper
- status tracker

Choose based on whether actual progress is known.

---

# 48. Stepper

Steppers are appropriate for:

- Onboarding
- multi-stage setup
- complex application forms

They should show:

- Current step
- completed steps
- remaining steps

---

# 49. Unknown Duration

If actual completion percentage is unknown, use indeterminate state instead of invented progress.

---

# 50. Tooltip

Tooltips are supplemental.

Essential instructions shall not exist only inside hover tooltips.

---

# 51. Copy Button

Fields such as:

- IDs
- API endpoints
- references

may provide copy controls.

Secrets require stricter handling.

---

# 52. Secret Display Component

For one-time credential creation:

```text id="ds11"
Secret generated
→ display once
→ copy/download where policy permits
→ explicit acknowledgement
→ no later plaintext retrieval
```

---

# 53. Code Block

Partner/developer experiences should use reusable code-display components with:

- Copy
- language label
- horizontal overflow
- accessible formatting

---

# 54. File Upload

File upload component should show:

- Accepted types
- maximum size
- upload state
- validation errors
- scanning/processing state where applicable

---

# 55. Avatar / Identity

Where avatars are used, identity shall never depend on image alone.

Show:

- Name
- role/context

as appropriate.

---

# 56. Currency Component

Shared money-display component should support:

- Currency symbol/code
- exact amount
- negative values
- locale display

Underlying API value remains exact and locale-independent.

---

# 57. Timestamp Component

Shared timestamp display may support:

- Local display
- exact tooltip/detail
- relative time where useful

Example:

```text id="ds12"
5 minutes ago
24 Sep 2026, 20:15 WAT
```

where appropriate.

---

# 58. Sensitive Value Component

Sensitive values may support:

```text id="ds13"
Masked
→ Reveal
→ Auto-hide
```

subject to authorization.

---

# 59. Accessibility

Every design-system component shall define:

- Keyboard behavior
- focus behavior
- accessible name
- semantic role
- error announcement behavior where applicable

---

# 60. Motion

Motion shall be subtle and functional.

Respect reduced-motion preferences.

---

# 61. Focus Ring

Interactive elements shall have visible keyboard focus.

---

# 62. Hover

No critical functionality shall depend only on hover because:

- Touch devices lack hover
- keyboard users may not trigger it

---

# 63. Responsive Behavior

Each component shall define how it behaves at narrower widths.

---

# 64. Internationalization

Components shall tolerate:

- Longer translated labels
- different currency symbols
- different date representations
- right-to-left support if later required

without structural assumptions that prevent expansion.

---

# 65. Component API

Frontend components should expose typed, stable props/interfaces.

Avoid excessive domain-specific behavior inside general design-system components.

---

# 66. Composition

Domain experiences should compose general components rather than fork and rewrite them unnecessarily.

---

# 67. Component Variants

New variants require a clear use case.

Avoid unlimited combinations that undermine consistency.

---

# 68. Design Tokens as Source

Hardcoded visual values in product components should be minimized.

Use approved design tokens.

---

# 69. Versioning

The design system shall be versioned.

Breaking component changes require migration guidance.

---

# 70. Documentation

Each component should document:

- Purpose
- usage
- variants
- states
- accessibility
- examples
- anti-patterns

---

# 71. Storybook / Component Catalog

A component explorer may be used to document and test components.

The exact tooling is an implementation choice.

---

# 72. Visual Regression Testing

Critical reusable components should support automated visual regression testing where practical.

---

# 73. Accessibility Testing

Design-system components shall receive accessibility testing before widespread adoption.

---

# 74. Governance

New core components should receive review from:

- Product Design
- Frontend Engineering
- Accessibility owner where applicable

---

# 75. Contribution Model

Product teams may contribute components back to the shared system when the pattern is reusable.

---

# 76. Deprecated Components

Deprecated design-system components shall:

- identify replacement
- remain temporarily available
- be removed through versioned migration

---

# 77. White-Label Support

Institution branding should primarily customize:

- Logo
- semantic brand colors
- typography where approved
- selected imagery

without changing core interaction semantics.

---

# 78. Acceptance Criteria

The TOVARYN Design System is acceptable when:

1. Semantic design tokens exist.
2. Core typography, spacing, color, and interaction foundations are standardized.
3. Buttons, forms, alerts, tables, modals, navigation, and status components are reusable.
4. Accessibility behavior is defined per component.
5. Staff and partner products can share components without losing role-specific UX.
6. White-labeling uses controlled token overrides.
7. Sensitive credential/value components have secure behavior.
8. Visual and accessibility testing can be automated.
9. Component changes are versioned.
10. Teams can contribute without creating inconsistent forks.
