---
id: BOS-UX-A11Y-001
title: Accessibility Standards
version: 1.0.0
status: Draft
owner: Product Design & Frontend Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Accessibility Standards

## 1. Purpose

This document defines accessibility requirements for TOVARYN interfaces.

Accessibility applies to:

- Staff Portal
- Partner Portal
- administrative interfaces
- customer digital channels
- shared design-system components

TOVARYN shall be designed so that users with different visual, motor, auditory, cognitive, and assistive-technology needs can complete supported tasks.

---

# 2. Core Principle

> Accessibility is a product and engineering requirement, not a post-release visual enhancement.

---

# 3. Standards Baseline

TOVARYN should target conformance with applicable accessibility requirements and use WCAG as the primary web-accessibility reference framework.

The exact WCAG version and required conformance level for a deployment shall be defined through organizational and jurisdiction-specific policy rather than assumed universally in this document.

---

# 4. Accessibility by Design

Accessibility shall be considered during:

```text id="a11y1"
Research
→ Design
→ Component Development
→ Feature Development
→ Testing
→ Release
→ Regression Testing
```

---

# 5. Design System Responsibility

Shared design-system components shall provide accessible defaults.

Product teams should not repeatedly rebuild accessibility behavior independently.

---

# 6. Semantic HTML

Web interfaces shall use native semantic elements where appropriate.

Prefer:

```text id="a11y2"
button
input
table
nav
main
heading
```

over generic elements recreated with custom JavaScript.

---

# 7. ARIA

ARIA shall supplement semantic HTML when necessary.

ARIA shall not be used to repair avoidable misuse of basic HTML semantics.

---

# 8. Page Structure

Pages shall have a logical structure using:

- Main content
- navigation
- headings
- sections
- landmarks

---

# 9. Heading Hierarchy

Headings should follow a meaningful hierarchy.

Do not choose heading levels merely for visual size.

---

# 10. Page Title

Each major route should expose a meaningful page title.

Example:

```text id="a11y3"
CASE-10043 · Cases · TOVARYN
```

---

# 11. Keyboard Access

All essential functionality shall be usable without a mouse where the underlying platform supports keyboard interaction.

---

# 12. Tab Order

Keyboard tab order shall follow the logical visual/task order.

---

# 13. Focus Visibility

Interactive controls shall have a clearly visible focus indicator.

---

# 14. Focus Management

Focus shall be managed intentionally after:

- Route changes
- modal opening
- modal closing
- form validation failure
- destructive confirmation
- async completion where appropriate

---

# 15. Modal Focus

A modal shall:

- Move focus into the dialog
- constrain focus appropriately
- return focus to a sensible trigger/control after closing

---

# 16. Keyboard Traps

Users shall not become trapped inside an interface component unintentionally.

---

# 17. Skip Navigation

Complex staff interfaces should provide mechanisms allowing keyboard/screen-reader users to skip repeated navigation and reach primary content.

---

# 18. Keyboard Shortcuts

If TOVARYN introduces shortcuts:

- They shall not conflict unnecessarily with browser/assistive technology.
- They should be discoverable.
- critical actions shall not execute from accidental single-key presses.

---

# 19. Touch Targets

Interactive controls shall have sufficient usable target area for the target device class.

Exact minimum sizing should follow the approved accessibility/design-system baseline.

---

# 20. Color

Color shall not be the sole method for communicating:

- Status
- error
- warning
- selection
- approval state

---

# 21. Contrast

Text, controls, focus indicators, and meaningful visual states shall meet the approved accessibility contrast baseline.

---

# 22. Status Example

Do not use only:

```text id="a11y4"
Red circle
```

Use:

```text id="a11y5"
● Failed
```

with accessible text semantics.

---

# 23. Text Scaling

Interfaces shall tolerate user text enlargement without:

- Losing essential content
- overlapping controls
- hiding required actions

within the supported accessibility baseline.

---

# 24. Browser Zoom

Desktop web interfaces shall remain usable at supported browser zoom levels.

---

# 25. Reflow

Content should reflow where practical rather than requiring unnecessary two-dimensional scrolling.

Complex data grids are an exception where horizontal scrolling may be functionally necessary.

---

# 26. Tables

Accessible tables shall identify:

- Headers
- row/column relationships
- sorting state

where applicable.

---

# 27. Complex Data Grids

Advanced grids shall document their keyboard interaction model.

---

# 28. Forms

Every form control shall have an accessible name.

Visible labels are preferred.

---

# 29. Required State

Required fields shall be communicated programmatically and visually.

---

# 30. Error State

Field errors shall be associated with their inputs.

---

# 31. Error Summary

Complex forms should provide a summary that allows users to navigate to invalid fields.

---

# 32. Placeholder

Placeholder text shall not be the only field label or instruction.

---

# 33. Helper Text

Helper text should be programmatically associated with the relevant field where needed.

---

# 34. Input Purpose

Common personal-data fields in customer channels should use appropriate semantic/autocomplete metadata where supported and safe.

---

# 35. Authentication Accessibility

Authentication flows shall not introduce unnecessary barriers to:

- Password managers
- copy/paste
- assistive technology

subject to security requirements.

---

# 36. OTP

OTP interfaces should support accessible entry and appropriate autofill where supported.

---

# 37. CAPTCHA

If anti-automation challenges are introduced, accessible alternatives shall be considered.

---

# 38. Images

Meaningful images require appropriate text alternatives.

Decorative images should not create unnecessary screen-reader noise.

---

# 39. Icons

Icon-only buttons require accessible names.

Example:

```text id="a11y6"
[trash icon]
Accessible name:
Delete document
```

---

# 40. Charts

Charts shall not be the only representation of important data.

Provide:

- Text summary
- accessible data
- table

where appropriate.

---

# 41. Financial Charts

Critical treasury/risk decisions shall not require interpreting inaccessible visual charts alone.

---

# 42. Tooltips

Critical information shall not exist only in hover tooltips.

Tooltips should also be accessible by keyboard where used.

---

# 43. Dynamic Content

Important dynamic status changes should be announced appropriately to assistive technologies.

---

# 44. Live Regions

Live regions shall be used carefully.

Excessive announcements can make applications unusable.

---

# 45. Toasts

Important toast messages shall be accessible.

Critical information shall not disappear before users can understand it.

---

# 46. Async Operations

When async work changes state:

```text id="a11y7"
Processing
→ Completed
```

the change should be available to assistive technology without unnecessarily moving focus.

---

# 47. Loading

Loading indicators should have accessible state/text.

---

# 48. Motion

TOVARYN shall respect reduced-motion preferences where supported.

---

# 49. Flashing Content

Interfaces shall avoid unsafe flashing/strobing content.

---

# 50. Auto-Advancing Content

Carousels or automatically rotating information should generally be avoided in operational banking interfaces.

Where used, users need appropriate control.

---

# 51. Time Limits

If a workflow has a time limit:

- Warn users before expiry where appropriate.
- allow extension where security/business policy permits.

---

# 52. Session Timeout

Session-expiry UX should provide enough warning for users to preserve legitimate work where security policy permits.

---

# 53. Language

The page/application language should be identified programmatically.

---

# 54. Plain Language

User-facing messages should use concise, understandable language.

Avoid unnecessary internal terminology.

---

# 55. Error Language

Prefer:

```text id="a11y8"
Enter an amount greater than zero.
```

over:

```text id="a11y9"
Invalid request payload.
```

---

# 56. Cognitive Accessibility

Interfaces should reduce unnecessary cognitive load through:

- Consistent layouts
- predictable navigation
- descriptive actions
- progressive disclosure
- grouped fields

---

# 57. Confirmation

Confirmation dialogs should describe the actual consequence.

Avoid ambiguous:

```text id="a11y10"
Are you sure?
```

---

# 58. Destructive Actions

Destructive actions should be distinguishable through:

- Text
- iconography
- position
- visual treatment

not color alone.

---

# 59. Mobile Accessibility

Mobile experiences shall support applicable platform accessibility capabilities.

---

# 60. Screen Orientation

Customer interfaces should not unnecessarily force one orientation unless essential to functionality.

---

# 61. Responsive Accessibility

Responsive layouts shall preserve:

- Reading order
- focus order
- action availability

---

# 62. Accessibility Testing

Testing should include:

- Automated checks
- keyboard testing
- screen-reader testing for critical flows
- zoom/reflow checks
- contrast checks

---

# 63. Automated Testing Limitation

Automated accessibility scanning cannot establish complete accessibility.

Manual testing remains necessary.

---

# 64. Critical User Journeys

Priority accessibility testing should cover:

- Sign in
- customer lookup
- form submission
- approval
- case management
- partner credential setup
- customer payments where enabled

---

# 65. Design Review

Design reviews shall consider:

- Focus order
- color usage
- labels
- error behavior
- keyboard behavior
- screen-reader semantics

before implementation.

---

# 66. Component Acceptance

A reusable component should not enter the shared design system without documented accessibility behavior.

---

# 67. Accessibility Defects

Accessibility defects shall be triaged based on:

- User impact
- task criticality
- availability of workaround
- affected population

---

# 68. Third-Party Components

Third-party UI libraries shall be evaluated for accessibility before adoption.

TOVARYN remains responsible for the final user experience.

---

# 69. Accessibility Documentation

Complex components should document:

```text id="a11y11"
Keyboard Interaction
ARIA/Semantics
Focus Behavior
Error Behavior
Known Limitations
```

---

# 70. Procurement / Partner Content

Embedded third-party experiences should meet applicable TOVARYN accessibility expectations where TOVARYN controls their selection/integration.

---

# 71. White-Labeling

Tenant branding shall not reduce accessibility.

For example, institution brand colors shall not override semantic tokens in a way that creates insufficient contrast.

---

# 72. Accessibility Exceptions

Any approved exception should document:

- Issue
- impact
- rationale
- owner
- mitigation
- remediation plan

---

# 73. Acceptance Criteria

Accessibility standards are acceptable when:

1. Accessibility is part of design and engineering lifecycle.
2. essential functions support keyboard use.
3. focus behavior is defined.
4. color is never the only status mechanism.
5. forms expose labels and errors accessibly.
6. dynamic states are communicated appropriately.
7. critical charts have non-visual alternatives.
8. responsive experiences preserve logical reading/focus order.
9. shared components have accessibility requirements.
10. automated and manual accessibility testing are included in release quality.
