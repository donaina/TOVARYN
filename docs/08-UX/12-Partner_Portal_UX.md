---
id: BOS-UX-PARTNER-001
title: Partner Portal UX
version: 1.0.0
status: Draft
owner: Product Design, BaaS Product & Developer Platform
category: UX
parent: TOVARYN UX Documentation
last_updated: 2026-09-25
---

# TOVARYN Partner Portal UX

## 1. Purpose

This document defines the user experience for organizations consuming TOVARYN Banking-as-a-Service and partner-facing capabilities.

The Partner Portal provides authorized partner users with controlled access to:

- Partner profile
- applications
- environments
- API access
- credentials
- entitlements
- webhooks
- usage
- billing information where enabled
- documentation
- operational support

The portal is an operational and developer-facing product, not a substitute for the partner APIs themselves.

---

# 2. Core Principle

> The Partner Portal shall make application identity, environment, permissions, credential state, and integration health obvious before a user performs a consequential action.

---

# 3. Primary Personas

Potential Partner Portal users include:

```text id="partner1"
Partner Administrator
Partner Developer
Partner Operations User
Partner Finance User
Partner Security User
```

Actual roles and permissions are configurable.

---

# 4. Experience Goals

The portal should enable partners to:

1. Understand their TOVARYN relationship.
2. create/manage authorized applications.
3. integrate without unnecessary institutional support.
4. manage credentials safely.
5. configure webhooks.
6. troubleshoot delivery/API issues.
7. understand usage.
8. move safely between sandbox and production.

---

# 5. Portal Structure

Suggested information architecture:

```text id="partner2"
Overview
Applications
API Access
Webhooks
Usage
Billing
Documentation
Support
Organization Settings
```

Availability depends on enabled capabilities.

---

# 6. Partner Context

The portal shall clearly identify the active partner organization.

---

# 7. Application Context

Application-scoped pages shall clearly display the selected application.

Example:

```text id="partner3"
Acme Payments
Merchant Platform
PRODUCTION
```

---

# 8. Environment Context

Sandbox and production context shall remain prominent.

Users shall not need to infer environment from:

- URL
- credential prefix
- endpoint

alone.

---

# 9. Environment Switching

Switching environment shall:

- Reload environment-specific data.
- clear incompatible transient state.
- preserve application context where appropriate.
- never carry production credentials into sandbox or vice versa.

---

# 10. Production Actions

High-impact production actions may require stronger confirmation than equivalent sandbox actions.

Examples:

- Credential rotation
- credential revocation
- production webhook changes
- application suspension

---

# 11. Overview

Partner overview may contain:

- Applications
- integration status
- recent webhook failures
- usage summary
- outstanding actions
- support notices

---

# 12. Actionable Overview

The overview should prioritize:

```text id="partner4"
Requires Action
→ Integration Issues
→ Application Status
→ Usage
→ Informational Content
```

---

# 13. Partner Lifecycle

Where applicable, portal state may communicate:

```text id="partner5"
Onboarding
Under Review
Active
Suspended
Offboarding
```

Exact lifecycle comes from the BaaS domain.

---

# 14. Application Directory

Application list should expose:

- Name
- application reference
- environment availability
- lifecycle state
- credential state
- last meaningful activity where appropriate

---

# 15. Application Creation

Application creation should request only required metadata.

Potential fields:

- Application name
- description
- intended integration purpose

Requested capabilities/entitlements may be handled separately.

---

# 16. Application Status

Application status shall not be conflated with partner status.

A partner may have multiple applications with different lifecycle states.

---

# 17. Application Detail

Potential structure:

```text id="partner6"
Overview
Credentials
Entitlements
Webhooks
Usage
Activity
Settings
```

---

# 18. API Access

API Access should explain:

- Available APIs
- authorized scopes
- environment endpoints
- authentication model
- rate-limit information where applicable

---

# 19. Entitlements

Partner users should be able to understand which capabilities an application may use.

Example:

```text id="partner7"
Accounts: Read
Transfers: Create
Transfers: Status
Webhooks: Receive
```

Actual permissions derive from BaaS authorization configuration.

---

# 20. Scope Terminology

Portal labels should use the same stable permission/scope terminology as partner API documentation.

---

# 21. Credential Creation

Credential creation shall be a deliberate security flow.

Conceptual:

```text id="partner8"
Request/Create Credential
→ Confirm Environment
→ Credential Generated
→ Secret Displayed Once
→ Copy Securely
→ Acknowledge
```

---

# 22. One-Time Secret Display

Where a credential contains a secret that cannot be retrieved later, the portal shall explicitly state this before the user leaves the screen.

---

# 23. Secret Handling

The portal shall not:

- redisplay non-retrievable plaintext secrets
- include secrets in URLs
- expose secrets through analytics
- place full secrets in activity logs

---

# 24. Credential Metadata

After creation, the portal may show:

```text id="partner9"
Credential ID
Created At
Created By
Last Used
Status
Expiry where applicable
```

without showing the secret.

---

# 25. Credential Rotation

Rotation UX should explain:

- Whether old/new credentials overlap.
- activation timing.
- old credential expiry/revocation.
- expected migration steps.

Exact rotation semantics depend on the credential architecture.

---

# 26. Credential Revocation

Revocation confirmation shall state the impact.

Example:

```text id="partner10"
Revoke this production credential?

Applications using it will no longer be able to authenticate.
```

---

# 27. Compromised Credential

The portal should provide a clear path for authorized users to revoke/rotate a suspected compromised credential.

---

# 28. API Documentation

Partner documentation should be accessible from application context.

It should include:

- Authentication
- endpoints
- request/response examples
- errors
- idempotency
- pagination
- webhooks
- versioning

---

# 29. Documentation Environment

Examples shall clearly identify whether they use:

```text id="partner11"
SANDBOX
```

or:

```text id="partner12"
PRODUCTION
```

---

# 30. Code Samples

Code samples shall use synthetic values.

No real partner credentials shall appear in documentation.

---

# 31. API Explorer

If an interactive API explorer is introduced:

- It shall respect environment.
- authentication must be handled securely.
- production write operations require appropriate safeguards.

---

# 32. Webhook Management

Webhook UX shall follow the API Webhook specification.

Partner users may be able to:

- Create subscription
- select event types
- update endpoint
- rotate signing secret
- disable subscription
- inspect deliveries
- replay eligible delivery

---

# 33. Webhook Endpoint

The portal shall clearly display:

- Endpoint URL
- environment
- subscription status
- subscribed events

---

# 34. Endpoint Verification

If endpoint verification is required, the UI should show:

```text id="partner13"
Verification Pending
Verified
Verification Failed
```

with next steps.

---

# 35. Signing Secret

Webhook signing secrets should follow secure one-time or controlled reveal/rotation behavior according to architecture.

---

# 36. Webhook Delivery List

Delivery records may show:

```text id="partner14"
Event Type
Delivery ID
Event ID
Endpoint
Status
Attempt Count
Last Attempt
```

---

# 37. Webhook Failure

Failure detail should provide enough information to troubleshoot without exposing TOVARYN internal secrets.

Potential:

- HTTP status
- delivery time
- response classification
- next retry
- attempt history

---

# 38. Payload Inspection

Partners may inspect webhook payloads if:

- Authorized
- retention permits
- sensitive data controls permit

---

# 39. Webhook Replay

Replay UX shall communicate:

- Original event identity
- new delivery attempt
- endpoint
- environment

Replay does not create a new business event.

---

# 40. Duplicate Delivery

Documentation and UI shall remind partners that webhook consumers must tolerate duplicate deliveries.

---

# 41. Webhook Suspension

If deliveries are suspended automatically, the portal should explain:

- Current state
- reason
- remediation
- reactivation process

---

# 42. Usage

Usage views may show:

- API request volume
- error rate
- endpoint usage
- webhook delivery volume
- quota/rate-limit context

where enabled.

---

# 43. Usage Freshness

Usage analytics may be delayed.

The portal should communicate freshness where material.

---

# 44. Rate Limit Visibility

Where partner-specific rate limits exist, the portal may display:

- Limit
- current usage
- reset information

according to API gateway capability.

---

# 45. Billing

If TOVARYN Pricing & Billing is enabled, authorized partner finance users may view:

- Billing period
- usage charges
- invoices/statements
- payment status

according to product scope.

---

# 46. Billing Authority

Portal billing displays shall reflect the authoritative billing domain.

The UI shall not independently calculate contractual charges unless designed as an approved derived preview.

---

# 47. Support

Support workspace may include:

- Create support case
- open cases
- integration incidents
- documentation
- service notices

---

# 48. Support Context

When opening an integration case, the portal may prefill:

- Partner
- application
- environment
- correlation/reference IDs

without including secrets.

---

# 49. Operational Status

Partners may receive relevant service-health information.

Internal infrastructure detail shall not be exposed unnecessarily.

---

# 50. Error UX

Partner errors should use stable TOVARYN terminology and documented error codes.

---

# 51. Correlation IDs

Partner-facing failures should expose a safe correlation/reference identifier where useful for support.

---

# 52. Activity History

Authorized partner admins may view security/administrative activity such as:

- Credential created
- credential revoked
- webhook changed
- application updated

---

# 53. Actor Visibility

Activity should identify the partner user or system actor where appropriate.

---

# 54. Partner User Management

Where enabled, authorized administrators may manage partner organization users and roles.

---

# 55. User Invitation

Invitation UX should show:

- Email/identity
- intended role
- expiry/status where applicable

---

# 56. Role Assignment

Role descriptions should explain the capabilities they grant.

---

# 57. Least Privilege

The UI should encourage appropriately scoped roles rather than making the most privileged role the default.

---

# 58. Security Settings

Partner security settings may include:

- MFA policy where supported
- credential controls
- authorized users
- security notifications

depending on identity architecture.

---

# 59. Production Promotion

If applications require approval before production access:

```text id="partner15"
Sandbox
→ Integration Ready
→ Production Access Requested
→ Review
→ Production Enabled
```

Exact workflow remains configurable.

---

# 60. Promotion Checklist

Production readiness may include:

- Required organization information
- approved use case
- security requirements
- webhook verification
- contractual/compliance prerequisites

according to institution policy.

---

# 61. No False Production Readiness

The UI shall not imply production approval simply because sandbox testing succeeds.

---

# 62. Notifications

Partner notifications may include:

- Credential expiry
- production approval
- webhook suspension
- service incident
- billing event
- support case update

---

# 63. Notification Preferences

Partners may configure non-mandatory notification preferences where allowed.

Mandatory security/service notices shall not be silently disabled if policy requires them.

---

# 64. Responsive Design

Partner Portal should provide practical responsive support.

Complex developer operations may remain easier on desktop, but essential status/support information should remain accessible on smaller screens.

---

# 65. Accessibility

Partner Portal shall follow TOVARYN Accessibility Standards.

---

# 66. Tenant Isolation

Partner users shall only access data belonging to their authorized partner organization and applications.

---

# 67. Application Isolation

Access to one partner application shall not automatically grant access to another if the permission model distinguishes them.

---

# 68. Deep Links

Links to partner resources shall preserve:

- Organization
- application
- environment

context safely.

---

# 69. Session Context

Environment/application context should not leak across tabs in ways that could cause accidental production changes.

---

# 70. Audit

Material partner administration actions shall generate appropriate audit evidence.

---

# 71. Acceptance Criteria

Partner Portal UX is acceptable when:

1. Partner, application, and environment context are always understandable.
2. sandbox and production are clearly distinguishable.
3. credential creation, rotation, and revocation are secure and explicit.
4. plaintext secrets are not casually retrievable.
5. API entitlements are understandable.
6. webhook configuration and delivery troubleshooting are self-service where permitted.
7. production promotion does not imply approval before workflow completion.
8. usage/billing data communicates freshness and authority appropriately.
9. partner administration remains tenant/application isolated.
10. support workflows preserve useful integration context without exposing secrets.
