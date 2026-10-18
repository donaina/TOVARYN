---
id: BOS-UX-FORM-001
title: Forms and Data Entry
version: 1.0.0
status: Draft
owner: Product Design & Frontend Engineering
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Forms and Data Entry

## 1. Purpose

This document defines standards for forms, data entry, validation, and submission across TOVARYN.

It applies to:

- Customer servicing
- Case creation
- approvals
- configuration
- partner administration
- onboarding
- digital channels

The objective is to reduce errors while keeping frequent operational work efficient.

---

# 2. Core Principles

## UX-FORM-PRN-001 — Ask Only for Necessary Data

Every field should have a clear purpose.

## UX-FORM-PRN-002 — Validate Early, Confirm on the Server

Client validation improves usability.

Server validation remains authoritative.

## UX-FORM-PRN-003 — Preserve User Work

Recoverable errors shall not unnecessarily erase completed input.

## UX-FORM-PRN-004 — High-Risk Fields Require Clarity

Financial, identity, and production configuration fields require precise labels and confirmation.

---

# 3. Form Structure

Long forms should be divided into logical sections.

Example:

```text id="form1"
Customer Information
Contact Information
Identity
Product Selection
Documents
Review
```

---

# 4. Field Order

Fields should follow the user's natural workflow rather than underlying database column order.

---

# 5. Labels

Every field shall have a visible label.

Prefer:

```text id="form2"
Account Number
```

over placeholder-only:

```text id="form3"
Enter value...
```

---

# 6. Required Fields

Required fields shall be identifiable consistently.

The form should not force users to discover required fields only after submission.

---

# 7. Optional Fields

Optional fields should be marked where that improves clarity.

Do not label nearly every field "Optional" if only a few fields are required; choose a consistent design strategy.

---

# 8. Helper Text

Use helper text when users need to understand:

- Format
- purpose
- consequence
- source

Example:

```text id="form4"
Partner Reference

Your unique reference for this transfer.
```

---

# 9. Placeholder Text

Placeholders may provide examples.

They shall not carry critical instructions or replace field labels.

---

# 10. Default Values

Defaults should:

- Reduce repetitive work
- be safe
- be obvious

Do not preselect risky options simply to reduce clicks.

---

# 11. Autofill

Where information is already known, prefill it where appropriate.

Users should not repeatedly enter information TOVARYN already has and is authorized to use.

---

# 12. Read-Only Data

Read-only fields shall look different from editable fields.

Avoid making users click into controls they cannot change.

---

# 13. Computed Fields

Computed values should indicate that they are system-calculated.

---

# 14. Disabled vs Read-Only

Use:

- Read-only when the user should still read/copy a value
- disabled controls when interaction is not currently allowed

Disabled fields shall not be the only explanation for why an action is unavailable.

---

# 15. Text Inputs

Text inputs should enforce sensible maximum lengths consistent with API/database contracts.

---

# 16. Free Text

Free-text fields should be minimized for information that requires structured reporting.

Example:

Prefer:

```text id="form5"
Reason Code
+
Additional Comment
```

over one uncontrolled:

```text id="form6"
Reason
```

field when structured categorization matters.

---

# 17. Numeric Inputs

Numeric fields shall:

- Accept valid numeric formats
- reject invalid characters
- show units

where units matter.

---

# 18. Money Input

Money entry shall show:

- Currency
- amount

Example:

```text id="form7"
Currency: NGN
Amount: 50,000.00
```

---

# 19. Financial Precision

The UI shall not introduce floating-point rounding errors.

Formatting shall preserve backend-defined precision.

---

# 20. Amount Confirmation

For high-impact financial operations, confirmation should repeat:

- Amount
- Currency
- Source
- Destination
- Charges where applicable

before final submission.

---

# 21. Rate Input

A rate field shall clearly identify the unit.

Example:

```text id="form8"
Interest Rate (%)
```

or:

```text id="form9"
Fee Rate (basis points)
```

---

# 22. Date Input

Use date controls for date-only concepts.

Examples:

- Business date
- date of birth
- effective date

---

# 23. Date-Time Input

Use date-time controls when the precise instant matters.

---

# 24. Time Zone

Where users schedule across zones, display the effective time zone.

---

# 25. Business Date

Business date shall not be confused with current calendar timestamp.

---

# 26. Select

Use selects for small controlled sets.

---

# 27. Autocomplete

Use autocomplete/searchable selection for:

- Customers
- accounts
- institutions
- large reference datasets

---

# 28. Multi-Select

Use multi-select only when selecting several values is genuinely required.

Do not use it to avoid designing a clearer structured workflow.

---

# 29. Radio Buttons

Radio buttons are appropriate when:

- A small number of mutually exclusive options exist
- users benefit from seeing all options immediately

---

# 30. Checkboxes

Checkboxes are appropriate for independent boolean choices.

---

# 31. Switches

Switches should generally represent immediate binary settings such as:

```text id="form10"
Webhook Enabled
```

They should not be used for actions requiring explicit submit unless the interaction clearly communicates deferred saving.

---

# 32. File Upload

Upload forms shall show:

- Accepted file types
- maximum size
- current progress
- processing/scanning state
- validation errors

---

# 33. Drag and Drop

Drag-and-drop may supplement file selection.

Keyboard-accessible file selection shall remain available.

---

# 34. Upload Processing

If malware scanning or document processing continues after upload, distinguish:

```text id="form11"
Uploaded
```

from:

```text id="form12"
Verified / Processed
```

---

# 35. Sensitive Fields

Sensitive values should be masked where appropriate.

---

# 36. Secret Creation

For generated secrets:

```text id="form13"
Create Credential
→ Secret displayed once
→ User copies securely
→ User confirms acknowledgement
→ Plaintext no longer retrievable
```

---

# 37. Password Fields

If password entry exists:

- Support paste unless security policy explicitly says otherwise
- allow password-manager use
- provide reveal control where appropriate
- do not log values

---

# 38. OTP Fields

OTP input should:

- Support paste
- support mobile autofill where possible
- communicate expiry/retry behavior

---

# 39. Form Validation

Validation occurs at several layers:

```text id="form14"
Input Format
→ Cross-Field Validation
→ Server Validation
→ Business Rules
```

---

# 40. Inline Validation

Simple format validation may occur when:

- Leaving the field
- enough input exists

Avoid showing an error while the user is still beginning to type.

---

# 41. Submission Validation

All relevant validation shall run on submission.

---

# 42. Server Error Mapping

Server validation errors should map back to the affected fields where possible.

---

# 43. Field Error

Example:

```text id="form15"
Account Number

[0123]

Account number must contain 10 digits.
```

---

# 44. Form-Level Error

Use form-level errors when failure is not tied to one field.

Example:

```text id="form16"
This request cannot be submitted because the customer account is closed.
```

---

# 45. Error Summary

Long or complex forms should provide an error summary linking to invalid fields.

---

# 46. Preserve Input

If server validation rejects the request, preserve valid user input.

---

# 47. Sensitive Input Preservation

Do not automatically repopulate secrets if security requirements prohibit it.

---

# 48. Cross-Field Validation

Example:

```text id="form17"
effective_to
must be after
effective_from
```

The error should explain the relationship.

---

# 49. Conditional Fields

Show conditional fields only when relevant.

Example:

```text id="form18"
Reason = OTHER
→ Show "Specify reason"
```

---

# 50. Hidden Required Fields

A field that is hidden by current conditional logic shall not remain inexplicably required.

---

# 51. Multi-Step Forms

Use steppers when:

- The task is naturally staged
- there are many fields
- later fields depend on earlier decisions

---

# 52. Step Validation

Validate a step before progressing when later steps depend on valid information.

---

# 53. Step Persistence

Long processes should preserve completed steps if the user safely leaves and returns.

---

# 54. Review Step

High-impact multi-step forms should include a review step before final submission.

---

# 55. Maker-Checker Submission

When a request requires approval, submission should clearly state:

```text id="form19"
This request will be submitted for approval.
```

It shall not imply immediate execution.

---

# 56. Save Draft

Complex forms may support draft state.

Draft status must be clear and shall not trigger business execution.

---

# 57. Autosave

Autosave is appropriate for draft-like low-risk input.

It is generally inappropriate for immediately executing financial or security-sensitive commands.

---

# 58. Submission Button

The button should name the action.

Examples:

```text id="form20"
Create Case
Submit for Approval
Save Configuration
Initiate Transfer
```

---

# 59. Duplicate Submission

After submission:

- Show processing state
- disable repeated accidental click where appropriate
- rely on backend idempotency for actual safety

---

# 60. Async Submission

For long-running operations:

```text id="form21"
Submit
→ Request accepted
→ Processing status
→ Final result later
```

Do not leave the form indefinitely spinning.

---

# 61. Success State

Success feedback should explain what happened.

Example:

```text id="form22"
Partner suspension request submitted for approval.
```

rather than:

```text id="form23"
Success.
```

---

# 62. Unknown Outcome

For ambiguous financial operations:

```text id="form24"
Transfer outcome is being confirmed.

Do not submit another transfer.
```

Provide a route to status tracking.

---

# 63. Confirmation Dialog

Confirmation should be used for:

- Destructive actions
- high-risk financial actions
- irreversible configuration

not every routine form submission.

---

# 64. Typed Confirmation

Requiring users to type a resource name/reference may be appropriate for rare very high-impact actions.

It should not be overused.

---

# 65. Reason Input

Sensitive administrative actions may require a reason.

The reason should be stored as part of workflow/audit where applicable.

---

# 66. Keyboard Flow

Tab order should follow the visual and logical form order.

---

# 67. Enter Key

Pressing Enter should not accidentally execute a high-impact action from an arbitrary field.

---

# 68. Focus on Error

After failed submission, move focus to:

- Error summary
- or first invalid field

according to form complexity.

---

# 69. Accessibility

Form inputs shall expose:

- Label
- required state
- error state
- helper text relationship

to assistive technologies.

---

# 70. Mobile Forms

Mobile forms should:

- Use suitable keyboard types
- avoid tiny touch targets
- minimize unnecessary typing
- preserve context while the keyboard is open

---

# 71. Customer Mobile Data Entry

Customer-facing channels should prefer:

- Autofill
- camera/document capture
- OTP autofill
- beneficiary selection

where secure and supported.

---

# 72. Staff Data Entry

Staff forms may optimize for:

- Keyboard speed
- tab navigation
- searchable references
- shortcuts
- compact layout

---

# 73. Bulk Entry

Bulk input is appropriate only when:

- Data structure is consistent
- validation is clear
- partial failure is supported safely

---

# 74. Bulk Upload

Bulk upload workflow should include:

```text id="form25"
Upload
→ Validate
→ Preview
→ Confirm
→ Process
→ Results
```

---

# 75. Bulk Validation

Before processing, show:

- Valid records
- invalid records
- duplicate records
- warnings

---

# 76. Partial Bulk Failure

If items process independently, provide downloadable or inspectable per-item results.

---

# 77. Search-and-Select

When linking an existing resource, search should show enough context to avoid choosing the wrong record.

---

# 78. Customer Search Selection

Potential disambiguation:

```text id="form26"
John Doe
CUS-10222
Account ending 9081
```

subject to data-access policy.

---

# 79. Account Input

Where possible, select an authorized existing account rather than requiring users to retype an account ID.

---

# 80. Data Masking

Masked values should remain sufficiently distinct for safe user selection.

---

# 81. Reference Data

Form options driven by reference data shall use stable machine codes underneath display labels.

---

# 82. Retired Reference Values

Historical forms may display retired values but new records should not select them unless explicitly allowed.

---

# 83. Form Configuration

Configuration-driven forms shall still enforce:

- Schema
- accessibility
- validation
- security

Dynamic form generation is not a reason for inconsistent UX.

---

# 84. Dirty State

Forms shall track unsaved modifications when navigation could cause loss.

---

# 85. Reset

A Reset/Clear action should not be offered casually on long forms unless its consequence is obvious.

---

# 86. Cancel

Cancel should return to the logical previous context without creating partial business effects.

---

# 87. Audit

Sensitive form submissions should preserve relevant:

- Actor
- values changed
- reason
- approval

through the audit/workflow system.

---

# 88. Telemetry

Form telemetry may measure:

- Validation frequency
- abandonment
- completion time
- repeated correction

without capturing sensitive entered values unnecessarily.

---

# 89. Acceptance Criteria

Forms and Data Entry standards are acceptable when:

1. Fields have clear labels and purpose.
2. Required/optional behavior is consistent.
3. validation exists both client- and server-side.
4. recoverable failures preserve user work.
5. monetary/date/rate inputs have explicit semantics.
6. high-risk submissions provide appropriate review/confirmation.
7. maker-checker flows do not imply immediate execution.
8. duplicate submission is addressed in both UX and backend.
9. forms remain keyboard and assistive-technology accessible.
10. bulk and asynchronous operations expose clear processing/results.
