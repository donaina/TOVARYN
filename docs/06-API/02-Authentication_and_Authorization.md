---
id: BOS-API-AUTH-001
title: API Authentication and Authorization
version: 1.0.0
status: Draft
owner: API Platform & Identity
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Authentication and Authorization

## 1. Purpose

This document defines authentication and authorization requirements for TOVARYN APIs.

It applies to:

- Staff APIs
- Customer-channel APIs
- Internal service APIs
- Partner APIs
- Administrative APIs
- Provider callback APIs

The objective is to ensure that every protected API request has:

- A trusted identity
- An explicit execution context
- Appropriate permission
- Appropriate tenant/partner scope
- Traceable authorization evidence

---

# 2. Core Principles

## API-AUTH-PRN-001 — Authentication and Authorization Are Distinct

Authentication establishes identity.

Authorization determines whether that identity may perform a specific action.

Successful authentication shall not automatically grant access to resources.

---

## API-AUTH-PRN-002 — Deny by Default

A protected endpoint shall deny access unless permission is explicitly established.

---

## API-AUTH-PRN-003 — Server-Side Enforcement

Authorization shall be enforced by backend services.

Frontend visibility, disabled buttons, or hidden routes are not authorization controls.

---

## API-AUTH-PRN-004 — Context Matters

Authorization decisions may depend on:

- Identity
- Role
- Permission
- Tenant
- Partner
- Resource
- Branch
- Product
- Environment
- Workflow state

---

# 3. Identity Categories

TOVARYN APIs may receive requests from:

## Human Staff Identity

Examples:

- Operations Officer
- Relationship Manager
- Compliance Officer
- Platform Administrator

## Customer Identity

Used by customer-facing digital channels.

## Partner Application Identity

Used by BaaS clients.

## Service Identity

Used for TOVARYN service-to-service communication.

## External Provider Identity

Used for controlled callbacks/webhooks from integrated providers.

---

# 4. Authentication Standards

TOVARYN should use established identity standards where appropriate.

Potential mechanisms include:

- OAuth 2.0
- OpenID Connect
- SAML for enterprise staff federation
- mTLS
- workload identity
- short-lived service credentials

Exact deployment choice belongs to IAM and architecture decisions.

---

# 5. Staff APIs

Staff APIs should normally use federated or centralized enterprise identity.

Expected security flow:

```text id="authapi1"
Staff User
   ↓
Identity Provider
   ↓
Authenticated Session / Access Token
   ↓
TOVARYN API
   ↓
Authorization Evaluation
```

---

# 6. Customer APIs

Customer APIs shall use the Digital Identity capability and shall remain logically distinct from staff IAM.

Customer authentication may use approved:

- Password + MFA
- OTP
- biometrics through trusted device mechanisms
- passkeys/WebAuthn
- other institution-approved factors

---

# 7. Partner APIs

Partner APIs shall authenticate an application, not just an employee behind the partner.

Preferred mechanisms may include:

- OAuth client credentials
- mTLS
- signed credentials
- API keys only where explicitly governed

---

# 8. Partner Application Identity

Every partner application shall have a unique identity.

Conceptual context:

```text id="authapi2"
tenant_id
partner_id
application_id
environment
scopes
```

---

# 9. Sandbox and Production Separation

Partner sandbox and production credentials shall be separate.

A sandbox credential shall not authorize production access.

---

# 10. Internal Service Authentication

Internal services shall authenticate to each other using machine identities.

Shared static credentials across many services should be avoided.

---

# 11. Service Identity Context

A service request may include:

- Calling service identity
- End-user identity where delegated
- Tenant context
- Correlation ID

---

# 12. Delegated User Context

When one service calls another on behalf of a user, the downstream service shall know whether it is operating:

- As the service itself
- On behalf of the original user
- With a formally delegated authority

This distinction shall not be hidden.

---

# 13. Token Validation

Services receiving bearer-style tokens shall validate applicable:

- Signature
- Issuer
- Audience
- Expiry
- Not-before
- Token type
- Required claims

---

# 14. Token Audience

Tokens intended for one API shall not automatically be accepted by unrelated APIs.

---

# 15. Token Expiry

Access tokens should be short-lived relative to long-term credentials.

Long-lived refresh or service credentials require stronger protection.

---

# 16. Token Revocation

High-risk identity systems shall support applicable:

- Session revocation
- credential revocation
- partner suspension
- service credential rotation

---

# 17. Authorization Model

TOVARYN authorization may combine:

```text id="authapi3"
RBAC
+
Scope
+
Tenant Context
+
Resource Context
+
Attributes
```

---

# 18. Permission-Based Authorization

Permissions should map to business capabilities.

Examples:

```text id="authapi4"
case.view
case.assign
case.comment
case.evidence
case.close
workflow.approve
request.view
request.create
request.assign
partner.suspend
document.verify
```

---

# 19. Roles

Roles group permissions.

Example:

```text id="authapi5"
Operations Manager
├── case.view
├── case.assign
├── workflow.approve
├── request.view
├── request.assign
└── customer.service_request.view
```

Roles shall not replace fine-grained permission design where it is needed.

---

# 20. Scope

Permissions may be limited by scope.

Examples:

- Own branch
- assigned cases
- tenant
- business unit
- partner
- all institutions for platform-level administration

---

# 21. Object-Level Authorization

Every protected object retrieval or mutation shall validate whether the caller may access that specific object.

Example:

```text id="authapi6"
GET /cases/{case_id}
```

must not authorize solely because the caller has general `case.view`.

The case's tenant/resource scope must also be considered.

---

# 22. Tenant Isolation

Tenant-aware APIs shall validate tenant context against the authenticated principal.

A caller must not be able to switch tenant simply by changing:

```text id="authapi7"
tenant_id
```

in a body, path, or header.

---

# 23. Cross-Tenant Administration

Cross-tenant operations shall require explicitly privileged platform capabilities.

Such access shall be heavily audited.

---

# 24. Partner Isolation

Partner applications shall not access another partner's:

- Data
- Application
- Credentials
- Webhook history
- Usage
- Configuration

unless an explicitly authorized platform-level function requires it.

---

# 25. Environment Isolation

API authorization shall preserve environment context.

Example:

```text id="authapi8"
Sandbox Partner Application
→ Sandbox Resources Only
```

---

# 26. Administrative APIs

Administrative APIs shall require stronger authorization than ordinary business APIs.

Examples:

- Credential rotation
- feature flag change
- tenant suspension
- production connector modification
- permission assignment

---

# 27. Sensitive Operations

Sensitive operations may require:

- Step-up authentication
- maker-checker approval
- privileged role
- explicit reason

depending on policy.

---

# 28. Authorization Failure

If authentication succeeds but authorization fails, the API should generally return:

```text id="authapi9"
403 Forbidden
```

subject to resource-existence concealment policy.

---

# 29. Authentication Failure

Invalid or missing authentication should generally return:

```text id="authapi10"
401 Unauthorized
```

using standard HTTP semantics.

---

# 30. Resource Existence Concealment

For selected sensitive resources, APIs may return `404` instead of `403` to avoid confirming resource existence.

This behavior shall be consistent and documented.

---

# 31. Authentication Error Contract

Example:

```json id="authapi11"
{
  "error": {
    "code": "BANKOS_AUTH_INVALID_TOKEN",
    "category": "authentication",
    "message": "Authentication is required.",
    "correlation_id": "..."
  }
}
```

---

# 32. Authorization Error Contract

Example:

```json id="authapi12"
{
  "error": {
    "code": "BANKOS_AUTH_PERMISSION_DENIED",
    "category": "authorization",
    "message": "You are not authorized to perform this action.",
    "correlation_id": "..."
  }
}
```

---

# 33. Authentication Headers

Bearer-style token example:

```text id="authapi13"
Authorization: Bearer <token>
```

Exact security schemes shall be defined in OpenAPI.

---

# 34. API Keys

If API keys are supported:

- They shall identify a specific application.
- They shall have lifecycle/rotation.
- They shall be scoped.
- They shall be revocable.
- They shall not be treated as equivalent to unrestricted user credentials.

---

# 35. API Key Transmission

API keys shall use secure transport and shall not appear in query strings.

---

# 36. mTLS

Where mTLS is required, certificate identity shall map to an approved machine/application identity.

Certificate possession alone does not necessarily define full business authorization.

---

# 37. Callback Authentication

Provider callback APIs shall validate sender authenticity through one or more approved mechanisms such as:

- Signature
- mTLS
- trusted OAuth identity
- provider-specific verification

IP allowlisting may be an additional control but should not be the sole control where stronger authentication is available.

---

# 38. Webhook Signature Verification

Signed callbacks shall validate applicable:

- Signature
- signing key
- timestamp
- payload
- replay window

---

# 39. Replay Protection

Authentication schemes for signed requests should include replay protection where relevant.

---

# 40. Authorization Policy Ownership

Authorization rules shall have identifiable owners.

Examples:

- IAM owns roles and permission mechanics.
- Domain owns business permission meaning.
- Workflow owns approval sequencing.
- Security owns platform-wide security policy.

---

# 41. Maker-Checker

Maker-checker is a business control layered on top of authorization.

A user may have permission to approve requests generally but still be prevented from approving their own request.

---

# 42. Separation of Duties

APIs supporting privileged business actions shall preserve separation-of-duties rules defined by domain policy.

---

# 43. Permission Changes

Changes to:

- Role
- Permission
- scope
- tenant assignment
- partner entitlement

shall be audited.

---

# 44. Access Reviews

IAM may periodically review privileged API access.

The API layer shall provide sufficient metadata to support review.

---

# 45. Correlation

Authentication and authorization failures shall include correlation IDs for support investigation.

---

# 46. Audit

Material authorization-sensitive actions shall record:

- Actor
- identity type
- action
- resource
- tenant
- partner where applicable
- outcome

---

# 47. Security Logging

Authentication logs shall avoid recording:

- Full access tokens
- passwords
- client secrets
- private keys

---

# 48. OpenAPI Security Schemes

Each protected endpoint shall declare its security scheme in OpenAPI.

Example conceptual definition:

```yaml id="authapi14"
security:
  - oauth2:
      - case.read
```

Actual scopes and permission mapping may differ.

---

# 49. Public Endpoints

Endpoints intentionally unauthenticated shall be explicitly identified.

Public status does not mean unlimited or unvalidated.

Public endpoints still require applicable:

- Validation
- rate limiting
- abuse controls
- observability

---

# 50. Authorization Testing

Every critical API shall test:

- No credentials
- invalid credentials
- expired credentials
- correct permission
- missing permission
- wrong tenant
- wrong partner
- wrong resource scope

---

# 51. Token Leakage Testing

Security testing should verify tokens are not exposed through:

- Logs
- error payloads
- redirects
- analytics

---

# 52. Acceptance Criteria

API Authentication and Authorization are acceptable when:

1. Every protected API declares authentication requirements.
2. Authentication is distinct from authorization.
3. Object-level authorization is enforced.
4. Tenant context is trusted and verified.
5. Partner context is application-bound.
6. Sandbox and production credentials are isolated.
7. Service identities are explicit.
8. Privileged administrative APIs use stronger controls.
9. Authentication/authorization failures use standard error contracts.
10. Authorization behavior has automated negative tests.
