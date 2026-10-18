---
id: BOS-UX-DCH-001
title: Digital Channel UX
version: 1.0.0
status: Draft
owner: Product Design, Digital Channels & Product Management
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Digital Channel UX

## 1. Purpose

This document defines UX principles for customer-facing digital banking channels powered by TOVARYN.

Potential channels include:

- Mobile banking
- Internet banking
- customer web portals
- other institution-approved digital experiences

This specification defines shared experience requirements without assuming that every institution exposes the same features.

---

# 2. Core Principle

> Customer digital channels shall provide simple, trustworthy experiences while preserving the actual state and safety of underlying banking operations.

---

# 3. Architectural Boundary

Digital channels shall interact with controlled TOVARYN APIs/orchestration layers.

They shall not directly implement or bypass Core Banking integration logic.

Conceptually:

```text id="dch1"
Customer
   ↓
Digital Channel
   ↓
TOVARYN API / Channel Orchestration
   ↓
Enterprise Integration Hub
   ↓
CBA / Payment / External Systems
```

---

# 4. Source of Truth

Where account, balance, or transaction information comes from the CBA, the digital channel presents that authoritative financial data through TOVARYN.

The channel itself does not become the financial System of Record.

---

# 5. Experience Goals

Customer experiences should optimize for:

- Simplicity
- trust
- speed
- accessibility
- mobile usability
- transaction clarity
- recovery from interruption
- security without unnecessary friction

---

# 6. Potential Information Architecture

A typical institution might expose:

```text id="dch2"
Home
Accounts
Payments
Cards
Support
Profile
```

Actual navigation depends on enabled products.

---

# 7. Home

Home should prioritize:

- Account summary
- recent activity
- common actions
- important alerts

---

# 8. Account Summary

Account cards may show:

- Product/account name
- masked account identifier
- balance
- currency
- status

according to permissions and available CBA data.

---

# 9. Balance Freshness

Where balances may not be current, the UI shall communicate appropriate freshness.

---

# 10. Account Detail

Potential:

```text id="dch3"
Balance
Account Information
Recent Transactions
Statements
Related Actions
```

---

# 11. Transaction History

Transactions should expose understandable:

- Description
- amount
- direction
- date
- status
- reference

where available.

---

# 12. Debit/Credit Clarity

Transaction direction shall not rely only on color.

Example:

```text id="dch4"
- NGN 15,000.00
Transfer to John
```

versus:

```text id="dch5"
+ NGN 25,000.00
Incoming Transfer
```

with accessible semantics.

---

# 13. Transfer Flow

A transfer experience may follow:

```text id="dch6"
Select Source
→ Enter / Select Beneficiary
→ Enter Amount
→ Review
→ Authenticate / Authorize
→ Submit
→ Processing / Result
```

---

# 14. Review Screen

Before financially material submission, show:

- Source
- destination
- beneficiary
- amount
- currency
- fees where known
- total debit where applicable

---

# 15. Confirmation Language

The final action should be explicit.

Prefer:

```text id="dch7"
Send NGN 50,000
```

over:

```text id="dch8"
Continue
```

where appropriate.

---

# 16. Duplicate Submission

The UI should prevent accidental repeated taps.

Backend idempotency remains the actual duplicate-execution protection.

---

# 17. Processing State

After submission:

```text id="dch9"
Processing transfer
```

should appear while the final state is being established.

---

# 18. Successful Transfer

Success should include:

- Amount
- beneficiary
- reference
- date/time
- receipt/share capability where approved

---

# 19. Failed Transfer

A definitive failure should explain:

- That the transfer did not complete
- reason where safe
- next action

---

# 20. Unknown Transfer Outcome

If the final outcome is unknown:

```text id="dch10"
We're confirming your transfer status.

Do not send the transfer again.
```

The interface should provide a transaction reference and later status resolution.

---

# 21. Never Encourage Blind Retry

A timeout or connectivity issue does not automatically mean a financial command failed.

Retry UX shall follow backend outcome semantics.

---

# 22. Status Vocabulary

Potential customer-facing labels:

```text id="dch11"
Processing
Successful
Failed
Pending Confirmation
Reversed
```

Actual mappings shall derive from domain states.

---

# 23. Pending Confirmation

Pending confirmation shall remain visible in transaction history until resolved.

---

# 24. Reversal

Reversal shall be shown as a distinct financial event/state according to authoritative transaction data.

---

# 25. Beneficiary Management

Beneficiary creation may require:

- Account details
- institution
- validation
- authorization

depending on product rules.

---

# 26. Beneficiary Confirmation

Before saving, show enough verified context to reduce destination mistakes where supported.

---

# 27. Authentication

Customer authentication shall use the Digital Identity architecture.

The channel shall not implement independent unmanaged identity logic.

---

# 28. Step-Up Authentication

Sensitive actions may require stronger authentication based on:

- Risk
- amount
- device
- action type

according to security policy.

---

# 29. Authentication Messaging

Security challenges should explain the requested action without exposing sensitive risk logic.

---

# 30. Session Expiry

Where possible, warn customers before session expiry.

Financial operations already submitted shall not become ambiguous simply because the UI session expires.

---

# 31. Device Trust

If trusted-device functionality is introduced, customers should be able to understand and manage trusted devices.

Exact design depends on Digital Identity architecture.

---

# 32. Profile

Profile may include:

- Contact information
- security settings
- notification preferences
- identity information

according to institution policy.

---

# 33. Sensitive Profile Changes

Changes such as:

- phone
- email
- security settings

may require additional verification.

---

# 34. Cards

Where Card Services is enabled, customer channels may expose:

- Card summary
- status
- transactions
- allowed controls

depending on card processor/institution capabilities.

---

# 35. Card Masking

Card numbers shall be appropriately masked.

---

# 36. Sensitive Card Data

The UI shall not expose prohibited sensitive authentication data.

---

# 37. Card Controls

If supported, controls such as:

- Freeze
- unfreeze
- channel controls

shall clearly communicate whether the change is immediate, pending, or failed.

---

# 38. Support

Customer support may provide:

```text id="dch12"
Help
FAQs
Create Case
Track Cases
Contact Support
```

---

# 39. Case Creation

Where a transaction is disputed, the channel may prefill the related transaction reference rather than forcing manual re-entry.

---

# 40. Case Status

Customers should see understandable case status without internal workflow terminology.

Example:

```text id="dch13"
Received
Under Review
Waiting for Information
Resolved
```

mapped from internal case states.

---

# 41. Document Upload

Where customers submit documents, show:

- File requirements
- upload progress
- processing state
- rejection reason where appropriate

---

# 42. Notifications

Customer notifications may include:

- Transaction activity
- security events
- case updates
- account/product information

according to preferences and mandatory-notice policy.

---

# 43. Notification Consistency

Push, email, SMS, and in-app messages should not provide contradictory transaction status.

---

# 44. Sensitive Notifications

Avoid placing unnecessary full financial/identity details in lock-screen or SMS notifications.

---

# 45. Offline State

The channel should identify connectivity loss where possible.

---

# 46. Cached Information

Cached account information should not be presented as current without appropriate freshness indication.

---

# 47. Offline Financial Submission

Offline queues shall not silently store and later execute financial commands unless explicitly designed, risk-reviewed, and supported by the underlying architecture.

---

# 48. Low-Bandwidth Use

Customer channels should consider:

- Small payloads
- progressive loading
- efficient images
- recoverable network failures

---

# 49. Loading

Primary account information should load before nonessential secondary content where practical.

---

# 50. Skeletons

Skeleton loading should reflect content structure without creating false data.

---

# 51. Error Containment

Failure of one secondary service should not necessarily block the entire home screen.

---

# 52. Service Degradation

Example:

```text id="dch14"
Card controls are temporarily unavailable.

Your account information is still available.
```

---

# 53. Maintenance

Planned maintenance messaging should communicate:

- affected capability
- expected user impact
- available alternatives

when known.

---

# 54. Privacy

Customer channels shall minimize display of sensitive information, especially on:

- Home screens
- app switchers
- notifications

where supported.

---

# 55. Screenshot Protection

Platform-specific screenshot restrictions may be considered for selected sensitive views if required by security policy.

They are not assumed as a universal TOVARYN requirement.

---

# 56. Accessibility

Customer digital channels shall follow TOVARYN Accessibility Standards and applicable native-platform accessibility guidance.

---

# 57. Mobile-First Design

Where mobile is the primary customer channel, workflows should be designed for:

- One-handed use where practical
- touch
- small viewport
- virtual keyboard
- intermittent connectivity

---

# 58. Forms

Customer forms should minimize manual typing through safe use of:

- Autofill
- saved beneficiaries
- document capture
- structured selection

---

# 59. Camera Capture

Identity/document capture may use the device camera where supported.

Alternative upload/input mechanisms should exist where appropriate.

---

# 60. Localization

Customer channels should support:

- Locale formatting
- localized content
- appropriate currency display

according to deployment requirements.

---

# 61. Plain Language

Customer-facing copy should avoid:

- Internal system names
- raw provider codes
- infrastructure terminology

---

# 62. Error Example

Avoid:

```text id="dch15"
NIP provider timeout: 504.
```

Prefer:

```text id="dch16"
We're still confirming this transfer.

Please don't send it again yet.
```

when the actual state is uncertain.

---

# 63. Receipts

Receipts should include sufficient transaction reference information without exposing unnecessary sensitive data.

---

# 64. Sharing

If receipt sharing is supported, the generated content shall be intentionally designed for external sharing and appropriately masked.

---

# 65. Deep Links

Notifications may deep-link to relevant:

- Transaction
- case
- security event

after authentication/authorization.

---

# 66. Analytics

Customer UX telemetry may measure:

- Completion
- abandonment
- technical failure
- screen performance

without collecting sensitive form values unnecessarily.

---

# 67. Feature Flags

New customer capabilities may use controlled rollout.

Disabled features shall not leave broken navigation.

---

# 68. White-Labeling

Institution branding may alter approved:

- Logo
- brand tokens
- typography
- selected imagery

without changing core security or accessibility behavior.

---

# 69. Customer Trust

Financial status, balances, fees, and transaction outcomes shall not be manipulated for cosmetic simplicity.

Accuracy takes precedence over a visually "clean" but misleading interface.

---

# 70. Acceptance Criteria

Digital Channel UX is acceptable when:

1. customer channels consume controlled TOVARYN interfaces rather than directly embedding CBA integration.
2. financial source-of-truth boundaries remain intact.
3. transfer review clearly shows material details.
4. duplicate submission is prevented at UX and backend layers.
5. unknown financial outcomes remain explicit.
6. authentication and step-up behavior use governed identity/security capabilities.
7. customer copy avoids raw technical terminology.
8. sensitive data is minimized in screens and notifications.
9. mobile, accessibility, and low-bandwidth conditions are considered.
10. customer trust and financial accuracy take precedence over cosmetic simplification.
