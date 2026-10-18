---
id: BOS-IMPL-FE-001
title: Frontend Implementation Guide
version: 1.0.0
status: Draft
owner: Frontend Engineering & Product Design
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Frontend Implementation Guide

## 1. Purpose

This document defines implementation standards for TOVARYN frontend applications.

It applies to:

- Staff Portal
- Partner Portal
- Platform Administration
- Customer web channels
- shared frontend packages/components

Native mobile applications may use platform-specific implementation patterns while preserving the same product, security, API, and UX principles.

---

# 2. Core Principle

> TOVARYN frontends are trusted user interfaces, but they are not trusted authorization or financial execution boundaries.

---

# 3. Frontend Responsibilities

Frontend applications are responsible for:

- Rendering information
- capturing user input
- client-side usability validation
- navigation
- workflow presentation
- status communication
- accessibility
- local presentation state

---

# 4. Backend Responsibilities

The frontend shall not become the sole authority for:

- Authorization
- financial validation
- workflow rules
- tenant isolation
- transaction state
- audit
- idempotency

---

# 5. Application Structure

A frontend application should conceptually separate:

```text id="fe1"
Application Shell
Routing
Features
Shared UI
API Clients
State
Telemetry
Configuration
```

Exact framework structure remains implementation-specific.

---

# 6. Feature Organization

Code should be organized around business capabilities where practical.

Example:

```text id="fe2"
features/
├── customers/
├── cases/
├── approvals/
├── reconciliation/
└── partners/
```

rather than one giant global folder for every controller/component type.

---

# 7. Shared Components

Generic components belong in the shared design-system/component layer.

Domain-specific components should remain close to their feature.

---

# 8. Design System

Frontend implementation shall consume the TOVARYN Design System.

Avoid local copies of:

- Buttons
- form controls
- status badges
- dialogs
- tables

without justification.

---

# 9. Design Tokens

Use semantic design tokens instead of scattered hardcoded visual values.

---

# 10. White-Labeling

Institution branding should be applied through approved theme/token mechanisms.

Tenant-specific branding shall not require forking the entire frontend.

---

# 11. Routing

Routes should correspond to meaningful resources and workflows.

Example:

```text id="fe3"
/customers/{id}
/cases/{id}
/approvals/{id}
```

---

# 12. Deep Linking

Important resources should support stable deep links where appropriate.

---

# 13. Authorization on Navigation

Route visibility may depend on permissions, but backend authorization remains mandatory.

---

# 14. Unauthorized Route

If a user directly navigates to a route they cannot access, the frontend shall handle the authorization response safely.

---

# 15. Authentication State

Authentication state shall use the approved identity architecture.

---

# 16. Token Storage

Authentication token storage shall follow the selected identity/security architecture.

The frontend shall not invent independent long-lived credential storage.

---

# 17. Secrets

Frontend bundles shall never contain:

- Private API keys
- database passwords
- service credentials
- private signing keys

Anything shipped to a browser should be considered discoverable by the user.

---

# 18. Runtime Configuration

Public frontend runtime configuration may include non-secret values such as:

- API base URL
- environment label
- supported feature metadata

Secrets must remain server-side.

---

# 19. API Client

Frontend applications should use a standardized API client layer.

---

# 20. API Client Responsibilities

Applicable responsibilities:

- Base URL
- authentication
- correlation/request headers
- serialization
- standard error parsing
- cancellation
- safe retry policy

---

# 21. API Error Model

The frontend shall consume TOVARYN structured errors.

Do not build UX around parsing arbitrary error-message strings.

---

# 22. Request Cancellation

Obsolete read requests should be cancellable where practical.

Example:

```text id="fe4"
User changes customer search
→ previous search request cancelled
```

---

# 23. Automatic Retry

Automatic frontend retry should primarily target safe read operations or explicitly safe commands.

Do not automatically retry financially material writes merely because the HTTP client reports a network error.

---

# 24. Idempotency

For duplicate-sensitive write APIs, the frontend should generate/manage idempotency keys according to API standards.

---

# 25. Idempotency Key Lifecycle

The same logical submission should preserve its idempotency key across appropriate network retry attempts.

A genuinely new user operation receives a new key.

---

# 26. Double Click

Disable/restrict repeated submit interaction while processing.

Backend idempotency remains required.

---

# 27. Unknown Outcome

The frontend shall support an explicit unknown/pending-confirmation state.

---

# 28. Financial Timeout

On an ambiguous financial timeout, the UI shall not reset to a fresh form encouraging immediate resubmission.

---

# 29. Status Polling

For async operations, the frontend may:

- Poll operation status
- consume events/streaming mechanisms

according to API architecture.

---

# 30. Polling Backoff

Polling shall use controlled intervals/backoff and stop when:

- Terminal state reached
- page no longer needs status
- defined timeout/expiry reached

---

# 31. Server State

Remote/server state should remain conceptually distinct from transient local UI state.

---

# 32. Avoid Duplicate Truth

Do not maintain long-lived independent frontend copies of authoritative server state without refresh/invalidation semantics.

---

# 33. Cache

Frontend caching should define:

- Freshness
- invalidation
- refetch
- tenant/user scope

---

# 34. Tenant Switch

Changing tenant shall invalidate tenant-scoped cached data.

---

# 35. Logout

Logout shall clear sensitive user-scoped frontend state.

---

# 36. Environment Switch

Partner sandbox/production switching shall invalidate environment-scoped state.

---

# 37. Forms

Forms shall follow `BOS-UX-FORM-001`.

---

# 38. Client Validation

Client validation may provide immediate feedback.

Server validation remains authoritative.

---

# 39. Form Schemas

Where practical, validation rules should use typed/shared schema definitions to reduce inconsistencies.

---

# 40. Server Validation Errors

Field-level backend errors should map to the corresponding form controls.

---

# 41. Unsaved Changes

Forms should detect meaningful dirty state before destructive navigation.

---

# 42. Drafts

Draft persistence should use server-side storage for business-significant drafts where continuity across devices/sessions matters.

---

# 43. Local Storage

Browser local storage shall not be treated as a secure database for sensitive banking information.

---

# 44. Sensitive Client Persistence

Avoid persisting sensitive:

- Customer payloads
- documents
- authentication secrets
- financial commands

in browser storage unless specifically designed and security-reviewed.

---

# 45. Tables

Data grids shall follow `BOS-UX-TABLE-001`.

---

# 46. Server-Side Collections

Large collections should use server-side:

- Pagination
- filtering
- sorting

rather than downloading entire datasets.

---

# 47. URL State

Safe search/filter state may be represented in the URL.

Sensitive information shall not be placed in query strings.

---

# 48. Saved Views

Persistent saved views should be stored server-side where they need to follow the user across devices.

---

# 49. Loading States

Every asynchronous region shall define:

- Initial loading
- refresh
- success
- empty
- error

states.

---

# 50. Avoid Global Blocking

A secondary widget's loading state should not necessarily block the whole page.

---

# 51. Skeletons

Skeletons should approximate expected layout without implying real data.

---

# 52. Error Boundaries

Frontend architecture should isolate rendering failures where the framework supports it.

One failed widget should not unnecessarily crash the entire Staff Portal.

---

# 53. Global Fatal Error

Unrecoverable application errors should provide:

- Safe recovery
- reload option
- support reference where available

without displaying raw stack traces.

---

# 54. Status Components

Use standardized status components from the design system.

---

# 55. Status Mapping

Domain state → UX label mappings shall be centralized/documented.

---

# 56. No False State

The frontend shall not infer:

```text id="fe5"
FAILED
```

from:

```text id="fe6"
Request timed out
```

unless the backend contract confirms failure.

---

# 57. Optimistic Updates

Optimistic UI updates may be used for low-risk reversible interactions.

---

# 58. Financial Optimistic Updates

Do not optimistically mark financially material operations successful before authoritative confirmation.

---

# 59. Concurrency

Editable resources should support version/concurrency tokens where required.

---

# 60. Stale Resource

When the backend detects stale state:

```text id="fe7"
This record changed after you opened it.
```

should trigger refresh/review rather than silent overwrite.

---

# 61. Accessibility

Frontend implementation shall follow `BOS-UX-A11Y-001`.

---

# 62. Semantic Components

Prefer native semantic elements over custom recreations.

---

# 63. Focus Management

Frontend routing/dialog/form libraries shall preserve deliberate focus behavior.

---

# 64. Dynamic Announcements

Async state changes should use accessible announcements where appropriate.

---

# 65. Responsive Design

Frontend layouts shall follow `BOS-UX-RESP-001`.

---

# 66. Desktop Staff Portal

Staff Portal may prioritize large-screen productivity.

Mobile support should not degrade decision safety.

---

# 67. Customer Channels

Customer web experiences should prioritize responsive/mobile usability.

---

# 68. Performance

Frontend performance should measure user-visible behavior.

Potential metrics include:

- Initial load
- interaction responsiveness
- route transition
- API wait time
- rendering cost

---

# 69. Bundle Size

Frontend bundles should avoid unnecessary dependencies and duplicate libraries.

---

# 70. Code Splitting

Large applications should load feature code progressively where supported.

---

# 71. Lazy Loading

Nonessential heavy components may load on demand.

---

# 72. Image Optimization

Images should be appropriately sized and compressed.

---

# 73. Large Documents

Document viewers should avoid loading unnecessarily large content entirely into memory where streaming/pagination is supported.

---

# 74. Search Debounce

Search-as-you-type may use controlled debounce.

---

# 75. Search Minimum Input

Where backend search is expensive, require an appropriate minimum query length.

---

# 76. Security

Frontend applications shall follow applicable OWASP-aligned secure engineering practices.

---

# 77. XSS

User/provider content shall not be injected into HTML unsafely.

---

# 78. Content Sanitization

Rich content shall use an approved sanitization strategy.

---

# 79. CSRF

If the selected authentication/session model is susceptible to CSRF, appropriate protection shall be implemented.

---

# 80. Clickjacking

Sensitive TOVARYN web applications should use appropriate framing controls according to security architecture.

---

# 81. Content Security Policy

A Content Security Policy should be considered for production web applications.

Exact directives depend on deployed dependencies.

---

# 82. Dependency Security

Frontend dependencies shall follow TOVARYN Dependency Management standards.

---

# 83. Third-Party Scripts

Third-party scripts shall be minimized and security/privacy reviewed.

---

# 84. Analytics

Analytics shall not collect:

- Passwords
- secrets
- private keys
- unrestricted form values
- sensitive banking payloads

---

# 85. Session Replay

If session-replay tooling is considered, it requires explicit privacy/security review and strong masking controls.

It is not assumed by TOVARYN.

---

# 86. Logging

Browser console logging shall not expose sensitive production information.

---

# 87. Frontend Telemetry

Frontend telemetry may include:

```text id="fe8"
Application Version
Environment
Route
Error Code
Correlation ID
Performance Metrics
```

subject to data-classification policy.

---

# 88. Correlation

Where available, API failures should expose safe correlation IDs for support.

---

# 89. Feature Flags

Feature flags should be resolved through approved configuration.

---

# 90. Flag Security

A hidden/disabled frontend feature flag does not secure the backend capability.

---

# 91. Internationalization

User-visible text should not be scattered as unmanageable hardcoded strings if localization is in scope.

---

# 92. Currency Formatting

Use locale-aware display while preserving exact server values.

---

# 93. Date Formatting

Display dates/times according to user/institution context while preserving exact timestamp semantics.

---

# 94. Testing

Frontend tests should include applicable:

```text id="fe9"
Unit
Component
Accessibility
Integration
Contract
End-to-End
Visual Regression
```

---

# 95. Critical Journey Tests

Prioritize automation for:

- Sign in
- customer search
- case creation
- approval
- operational request
- partner credential management
- financial flow where enabled

---

# 96. API Mocking

Frontend development may use contract-based mocks.

Mocks should not become substitutes for integration testing against real TOVARYN APIs.

---

# 97. Contract Drift

CI should detect where practical when frontend assumptions no longer match OpenAPI contracts.

---

# 98. Browser Support

Supported browsers shall be defined through a separate product/engineering support policy.

---

# 99. Source Maps

Production source maps require a deliberate security/observability strategy.

If uploaded to an error-monitoring platform, access shall be controlled.

---

# 100. Build

Frontend builds shall be reproducible and produce immutable artifacts.

---

# 101. Environment Values

Do not rebuild frontend source solely to embed secrets.

Public runtime environment configuration may be injected through approved mechanisms.

---

# 102. Deployment

Frontend deployments shall follow CI/CD and environment promotion standards.

---

# 103. Cache Busting

Static assets should use versioned/content-hashed naming where supported.

---

# 104. Rollback

Frontend releases should support reverting to a previously validated artifact.

---

# 105. Backward Compatibility

Frontend and backend rollout sequencing should account for temporary version overlap.

---

# 106. Frontend Documentation

Each frontend application should document:

- Purpose
- setup
- configuration
- architecture
- feature structure
- testing
- build
- deployment
- telemetry

---

# 107. Acceptance Criteria

A TOVARYN frontend implementation is acceptable when:

1. it follows TOVARYN UX and design-system standards.
2. backend authorization remains authoritative.
3. no secrets are embedded in browser bundles.
4. API calls use governed clients/contracts.
5. financial writes use correct idempotency and unknown-outcome handling.
6. tenant/environment switches invalidate scoped state.
7. server, local UI, and cached state have clear ownership.
8. accessibility and responsive behavior are tested.
9. sensitive data is excluded from browser storage and telemetry unless explicitly approved.
10. builds are immutable, testable, observable, and safely deployable.
