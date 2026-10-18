---
id: BOS-MOD-IAM-001
title: Identity & Access Management Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: Identity & Access Management
last_updated: 2026-09-18
---

# Identity & Access Management Product Requirements Document

## 1. Purpose

The Identity & Access Management module provides the centralized authentication, authorization, session, role, permission, service-identity, and access-governance capabilities required across TOVARYN.

IAM shall provide consistent access enforcement across:

- Staff portal
- Partner portal
- Administrative interfaces
- APIs
- Internal services
- Machine identities
- Workflow approvals
- Sensitive configuration

---

# 2. Product Objectives

IAM shall:

1. Provide centralized identity integration.
2. Enforce least privilege.
3. Separate authentication from authorization.
4. Support human and machine identities.
5. Support configurable roles and permissions.
6. Support separation of duties.
7. Provide auditable privilege changes.
8. Support privileged access controls.
9. Support session security.
10. Provide a foundation for enterprise identity federation.

---

# 3. Parent Requirements

This module inherits:

- BANKOS-IAM-001
- BANKOS-IAM-002
- BANKOS-IAM-003
- BANKOS-IAM-004
- BANKOS-BR-AUTH-001
- BANKOS-BR-AUTH-002
- BANKOS-BR-AUTH-003
- BANKOS-BR-AUTH-004
- BANKOS-BR-AUTH-005
- BANKOS-NFR-SEC-001
- BANKOS-NFR-SEC-004
- BANKOS-AUD-001

---

# 4. Primary Personas

- Platform Administrator
- Security Administrator
- Operations User
- Partner Administrator
- Auditor
- Integration Engineer
- Support Engineer

---

# 5. Scope

## In Scope

- Authentication
- Identity-provider integration
- Users
- Machine identities
- Roles
- Permissions
- Role assignment
- API scopes
- Session management
- MFA integration
- Privileged access
- Service accounts
- Access reviews
- Account lifecycle
- Delegation context
- Audit
- Emergency revocation

## Out of Scope

- Enterprise HR master-data management
- Physical access control
- Password-vault product implementation
- Endpoint-device management
- General PKI implementation unless integrated

---

# 6. Identity Model

## BANKOS-IAM-101 — Identity Types

**Priority:** Critical

TOVARYN shall support at minimum:

- Human user
- Machine identity
- Partner user
- Service account

---

## BANKOS-IAM-102 — Stable Identity

Every identity shall have a stable TOVARYN identity reference independent of display name.

---

# 7. Authentication

## BANKOS-IAM-110 — Central Authentication

**Priority:** Critical

Protected human access shall require authentication using a supported institutional authentication mechanism.

---

## BANKOS-IAM-111 — Identity Provider Integration

TOVARYN should support standards-based identity integration where appropriate.

Supported protocols may include:

- OpenID Connect
- OAuth 2.0
- SAML 2.0

Actual support shall be defined by the Identity Architecture specification.

---

## BANKOS-IAM-112 — MFA

**Priority:** Critical

TOVARYN shall support multi-factor authentication for applicable user classes and sensitive environments.

Institution policy determines where MFA is mandatory.

---

# 8. User Lifecycle

## BANKOS-IAM-120 — User Creation

Authorized administrators shall be able to create or provision supported users.

---

## BANKOS-IAM-121 — User Status

A user shall have an explicit status such as:

```text
Pending
Active
Suspended
Disabled
Locked
```

---

## BANKOS-IAM-122 — Disable

Disabling a user shall prevent new authenticated activity after applicable token/session invalidation behavior.

---

## BANKOS-IAM-123 — Termination

Terminated or disabled users shall retain historical audit attribution.

---

# 9. Roles

## BANKOS-IAM-130 — Role

**Priority:** Critical

TOVARYN shall support reusable roles.

A role may include:

- Name
- Description
- Permission set
- Scope
- Status
- Owner

---

## BANKOS-IAM-131 — Custom Roles

Institutions shall be able to define custom roles where supported.

---

## BANKOS-IAM-132 — Role Versioning

Material changes to controlled roles should be versioned or otherwise historically traceable.

---

# 10. Permissions

## BANKOS-IAM-140 — Permission Model

Permissions shall represent explicit allowed actions.

Examples:

```text
customer.read
customer.update
workflow.approve
partner.credentials.rotate
configuration.publish
audit.export
```

Exact naming shall be governed by IAM standards.

---

## BANKOS-IAM-141 — Deny by Default

Protected actions shall be denied unless explicitly granted.

---

## BANKOS-IAM-142 — Server Enforcement

Permissions shall be enforced server-side.

---

# 11. Scope

## BANKOS-IAM-150 — Scoped Access

Permissions may include contextual scope such as:

- Institution
- Tenant
- Branch
- Department
- Team
- Partner
- Product

---

## BANKOS-IAM-151 — Scope Validation

The backend shall validate both permission and applicable scope.

---

# 12. Role Assignment

## BANKOS-IAM-160 — Assignment

Authorized administrators may assign roles to eligible identities.

---

## BANKOS-IAM-161 — Assignment Audit

Role assignment shall record:

- Identity
- Role
- Actor
- Timestamp
- Effective period where applicable

---

## BANKOS-IAM-162 — Sensitive Role Approval

Sensitive roles may require maker-checker approval.

---

# 13. Separation of Duties

## BANKOS-IAM-170 — Conflicting Roles

**Priority:** High

TOVARYN should support detection or prevention of configured conflicting role combinations.

Examples may include:

- Maker + checker
- Security administrator + unrestricted business approver
- Audit administrator + audit-record editor where editing exists

---

# 14. Session Management

## BANKOS-IAM-180 — Session

The platform shall manage authenticated sessions according to policy.

---

## BANKOS-IAM-181 — Session Expiry

Sessions shall support:

- Absolute expiry
- Idle timeout
- Logout
- Administrative termination

---

## BANKOS-IAM-182 — Concurrent Sessions

Concurrent-session policy shall be configurable where required.

---

## BANKOS-IAM-183 — Sensitive Session Revalidation

Selected sensitive operations may require re-authentication.

---

# 15. Machine Identities

## BANKOS-IAM-190 — Service Identity

**Priority:** Critical

Internal services shall authenticate using managed machine identities rather than shared human credentials.

---

## BANKOS-IAM-191 — Least Privilege for Services

Service identities shall only receive permissions required for their responsibilities.

---

## BANKOS-IAM-192 — Secret Rotation

Service credentials shall support rotation.

---

# 16. API Authorization

## BANKOS-IAM-200 — API Scope

Machine or partner API clients shall use explicit authorization scopes.

---

## BANKOS-IAM-201 — Token Validation

Protected APIs shall validate:

- Issuer
- Audience
- Expiry
- Signature
- Scope

where applicable to the selected mechanism.

---

# 17. Privileged Access

## BANKOS-IAM-210 — Privileged Roles

Privileged administrative roles shall be explicitly identified.

---

## BANKOS-IAM-211 — Privileged Audit

Privileged operations shall be strongly auditable.

---

## BANKOS-IAM-212 — Time-Bound Access

**Priority:** High

TOVARYN should support temporary privileged access where appropriate.

---

# 18. Emergency Revocation

## BANKOS-IAM-220 — Emergency Disable

Authorized security personnel shall be able to quickly disable:

- User
- Service account
- Partner client
- API credential

---

## BANKOS-IAM-221 — Session Revocation

Emergency disablement shall address active sessions or tokens according to the authentication architecture.

---

# 19. Access Reviews

## BANKOS-IAM-230 — Access Review

**Priority:** High

TOVARYN should support periodic review of:

- User roles
- Privileged access
- Machine identities
- Dormant accounts
- Partner access

---

# 20. Dormant Accounts

## BANKOS-IAM-240 — Dormancy

Institution policy may define inactivity thresholds.

Dormant accounts may:

- Be flagged
- Require review
- Be disabled

according to policy.

---

# 21. Passwords

If TOVARYN directly manages passwords, password requirements shall follow the approved Security Architecture.

Where an external identity provider owns authentication, TOVARYN shall not duplicate unnecessary password storage.

---

# 22. Partner Identity

## BANKOS-IAM-250 — Partner User

Partner identities shall be associated with their partner organization.

---

## BANKOS-IAM-251 — Partner Boundary

A partner identity shall not access another partner's protected resources unless explicitly authorized.

---

# 23. Delegation

## BANKOS-IAM-260 — Delegated Authority Context

When a user acts under approved delegation, the authorization and audit context shall retain:

- Acting user
- Delegating user or authority
- Delegation scope
- Validity period

---

# 24. Audit

IAM shall audit applicable:

- Authentication
- Failed authentication
- User creation
- User disablement
- Role creation
- Role change
- Permission change
- Role assignment
- Privilege escalation
- Service-account changes
- Session termination
- Credential revocation

---

# 25. Security Requirements

IAM shall:

- Apply deny-by-default.
- Enforce permissions server-side.
- Protect credential material.
- Minimize privilege.
- Avoid shared privileged credentials.
- Audit privileged actions.
- Support secure identity lifecycle.
- Prevent tenant or partner boundary bypass.

---

# 26. Observability

Metrics should include:

- Login success/failure
- MFA failure
- Locked accounts
- Active sessions
- Privileged users
- Role-assignment changes
- Token validation failures
- Disabled service identities

---

# 27. MVP Scope

IAM MVP shall include:

- Authentication
- IdP integration
- Users
- Roles
- Permissions
- Role assignment
- Server-side authorization
- Sessions
- Service identities
- Audit
- Emergency disablement

Deferred:

- Advanced access certification
- Just-in-time privileged access
- Complex SoD engine
- Identity governance campaigns

---

# 28. Success Metrics

Candidate metrics include:

- Unauthorized-access incidents
- Dormant privileged accounts
- Access-provisioning time
- Privilege-review exceptions
- Authentication success rate
- Emergency revocation time

---

# 29. Acceptance Criteria

IAM is production-ready when:

1. Protected operations enforce authorization server-side.
2. Role and permission changes are auditable.
3. Machine identities do not rely on shared human credentials.
4. Suspended users cannot continue normal access.
5. Sensitive credentials are protected.
6. Partner boundaries are enforced.
7. Emergency revocation is tested.
8. Session policies operate as configured.
9. Critical IAM flows have automated tests.
10. Security operational runbooks exist.
