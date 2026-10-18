---
id: BOS-ENG-SEC-001
title: Security Engineering Standards
version: 1.0.0
status: Draft
owner: Engineering & Security
category: Engineering
parent: TOVARYN Security Architecture
last_updated: 2026-09-24
---

# TOVARYN Security Engineering Standards

## 1. Purpose

This document defines implementation standards for building secure TOVARYN services, APIs, user interfaces, integrations, and operational tooling.

It translates Security Architecture into engineering rules that can be enforced through:

- Code
- Configuration
- CI/CD
- Infrastructure
- Testing
- Review
- Operations

---

# 2. Security Engineering Principles

## SECENG-PRN-001 — Deny by Default

Protected capabilities shall require explicit authorization.

## SECENG-PRN-002 — Validate at Every Trust Boundary

External and cross-service input shall be treated as untrusted until validated.

## SECENG-PRN-003 — Never Trust the Client

Client-side checks are user-experience improvements, not authorization controls.

## SECENG-PRN-004 — Least Privilege

Users, services, pipelines, and databases shall receive only required access.

## SECENG-PRN-005 — Minimize Sensitive Data

Do not expose, store, transmit, or log sensitive information without purpose.

---

# 3. Authentication

Protected services shall use approved authentication mechanisms.

Authentication implementation shall not be reinvented independently inside every TOVARYN service.

---

# 4. Password Handling

If TOVARYN directly manages passwords for a supported identity population:

- Passwords shall never be stored in plaintext.
- Approved adaptive password hashing shall be used.
- Password values shall never be logged.
- Reset tokens shall be short-lived and protected.

Where an enterprise identity provider owns authentication, TOVARYN should avoid maintaining duplicate passwords.

---

# 5. MFA

Privileged administrative operations should require MFA through the approved identity layer.

Services shall not implement incompatible module-specific MFA systems without architectural approval.

---

# 6. Token Validation

Services accepting signed tokens shall validate at least applicable:

- Signature
- Issuer
- Audience
- Expiry
- Not-before
- Required claims

Expired or invalid tokens shall fail closed.

---

# 7. Authorization

Every protected state-changing action shall perform authorization server-side.

Authorization should evaluate required context such as:

- Permission
- Tenant
- Partner
- Resource
- Scope
- Branch
- Institution

---

# 8. Object-Level Authorization

Access to one object does not imply access to all objects of the same type.

Example:

```text id="sect1"
User may view Customer A
≠
User may view arbitrary Customer B
```

Object-level authorization shall be tested explicitly.

---

# 9. Tenant Enforcement

Tenant context shall be validated from trusted identity/routing context.

Do not trust arbitrary request-body tenant identifiers without matching them against authorized context.

---

# 10. Partner Enforcement

BaaS partner APIs shall validate:

- Partner
- Application
- Scope
- Product entitlement
- Environment

before performing protected operations.

---

# 11. Service Identity

Service-to-service calls shall use dedicated machine identities.

Avoid:

- Shared user credentials
- One global API key used by every service
- Hardcoded tokens

---

# 12. Secrets Management

Secrets shall use approved secret-management mechanisms.

Examples of secrets:

- API keys
- Private keys
- Client secrets
- Database passwords
- Signing keys

---

# 13. Secret Handling

Application code shall never intentionally:

- Log secrets
- Include secrets in exception messages
- Return secrets through APIs
- Store secrets in normal configuration tables
- Commit secrets into Git

---

# 14. Secret Rotation

Services shall tolerate planned credential rotation where possible.

Applications should avoid requiring full source-code changes to rotate credentials.

---

# 15. Environment Separation

Credentials shall be environment-specific.

Example:

```text id="sect2"
Sandbox credential
≠
Production credential
```

---

# 16. TLS

Production network communication carrying protected information shall use approved encrypted transport.

Certificate validation shall not be disabled to "fix" integration problems.

---

# 17. Certificate Validation

HTTP/TLS clients shall validate:

- Certificate trust
- Hostname

unless a narrowly scoped, approved test environment explicitly requires different behavior.

---

# 18. mTLS

Where mTLS is required:

- Client certificates shall use managed storage.
- Private keys shall be protected.
- Expiry shall be monitored.
- Rotation shall be documented.

---

# 19. Input Validation

External inputs shall be validated for:

- Type
- Length
- Range
- Format
- Allowed values
- Business constraints

---

# 20. Allowlisting

For constrained values, allowlists are preferred to blocklists.

Example:

```text id="sect3"
allowed_statuses = [
  "ACTIVE",
  "SUSPENDED",
  "CLOSED"
]
```

---

# 21. Injection Prevention

Database queries shall use parameterization or safe ORM/query mechanisms.

Never construct SQL by concatenating untrusted input.

Equivalent controls apply to:

- NoSQL
- shell commands
- LDAP
- template engines

---

# 22. Command Execution

TOVARYN services shall avoid arbitrary shell execution.

If process execution is genuinely required:

- Commands shall be fixed/allowlisted.
- User input shall not become executable command text.
- Execution shall use least privilege.

---

# 23. SSRF

Features capable of making server-side HTTP requests to configurable URLs shall protect against SSRF.

Potential controls include:

- Scheme allowlist
- hostname validation
- destination allowlisting
- private-network restrictions
- metadata endpoint blocking
- egress controls

---

# 24. Webhook URLs

User/partner webhook URLs shall be validated before activation.

Webhook infrastructure shall prevent obvious access to protected internal management endpoints.

---

# 25. File Uploads

File uploads shall validate:

- File size
- Accepted file type
- Declared versus actual content where practical
- Malware where required
- Filename/path safety

---

# 26. File Storage

Uploaded files shall not automatically become executable or directly accessible through arbitrary public paths.

---

# 27. XSS Prevention

Frontend applications shall safely encode untrusted output.

Unsafe raw HTML rendering shall require explicit review.

---

# 28. Content Security Policy

Web applications should use an appropriate Content Security Policy where technically feasible.

---

# 29. CSRF

Cookie-authenticated state-changing browser endpoints shall implement appropriate CSRF protection.

---

# 30. CORS

CORS shall use explicit trusted origins for sensitive authenticated APIs.

Do not use permissive wildcard origins with credentials.

---

# 31. Browser Storage

Sensitive tokens should not be stored in insecure browser storage without an explicit security design.

---

# 32. Session Cookies

Where cookies are used for authentication, appropriate flags should include applicable:

- Secure
- HttpOnly
- SameSite

settings.

---

# 33. Rate Limiting

High-risk endpoints shall implement abuse protection.

Examples:

- Login
- OTP
- Password reset
- Credential creation
- Public APIs
- Partner APIs

---

# 34. Brute-Force Protection

Repeated authentication failures should result in controlled protections such as:

- Rate limiting
- challenge
- temporary lock

according to identity policy.

---

# 35. Sensitive Data Exposure

APIs shall return only the fields required by the consumer.

Avoid sending full sensitive records and relying on the UI to hide fields.

---

# 36. Data Masking

Where users only require partial visibility, return masked values.

Example conceptual display:

```text id="sect4"
**** **** **** 1234
```

for eligible card references.

---

# 37. Logging

Security-sensitive fields shall be redacted before centralized logging.

---

# 38. Forbidden Log Content

Never intentionally log:

- Password
- PIN
- CVV
- Private key
- Full authentication token
- Secret key

---

# 39. Audit Events

Security audit shall capture applicable:

- Login
- Logout
- Failed login
- Permission change
- Credential creation
- Credential revocation
- Privileged configuration
- Sensitive export
- Emergency access

---

# 40. Audit Actor

Audit records shall distinguish between:

- Human user
- Partner application
- Service identity
- Scheduled process
- System process

---

# 41. Sensitive API Errors

Client-facing errors shall not reveal internal details useful to attackers.

Example:

Prefer:

```text id="sect5"
Authentication failed.
```

rather than:

```text id="sect6"
User exists but password hash mismatch in auth_db.users.
```

---

# 42. Security Headers

Web applications should configure applicable:

- HSTS
- CSP
- X-Content-Type-Options
- Frame restrictions
- Referrer Policy

---

# 43. Dependency Security

Repositories shall run automated dependency-vulnerability checks.

---

# 44. Dependency Review

New sensitive dependencies should be reviewed for:

- Maintenance
- Security history
- License
- necessity
- transitive dependencies

---

# 45. Secret Scanning

Git and CI shall use secret scanning where practical.

A detected committed credential shall be considered compromised and rotated rather than merely deleted from the current file.

---

# 46. Static Analysis

Supported repositories should use automated static analysis.

Security rules should prioritize:

- Injection
- unsafe deserialization
- secrets
- path traversal
- authentication mistakes

---

# 47. Dynamic Testing

Public/high-risk APIs should undergo dynamic security testing where practical.

---

# 48. Authorization Testing

Authorization tests shall include negative cases.

Examples:

```text id="sect7"
wrong tenant
wrong partner
missing permission
expired credential
wrong resource owner
```

---

# 49. Security Code Review

Security-sensitive code changes require reviewers with appropriate expertise.

Examples:

- Authentication
- Authorization
- cryptography
- secrets
- payment execution
- tenancy
- file upload

---

# 50. Cryptography

Do not implement custom cryptographic algorithms.

Use approved libraries and secure defaults.

---

# 51. Random Values

Security tokens shall use cryptographically secure randomness with sufficient entropy.

---

# 52. Encryption Keys

Keys shall not be stored alongside encrypted data where doing so defeats the security purpose.

---

# 53. Data Exports

Sensitive exports shall require authorization.

Where appropriate, exports may require:

- Reason
- approval
- expiry
- encryption

---

# 54. Production Access

Engineering access to production shall be restricted and attributable.

---

# 55. Break-Glass Access

Emergency access, if supported, shall be:

- Explicit
- Time-limited
- Highly audited
- Reviewed afterward

---

# 56. Administrative Endpoints

Debug/admin interfaces shall not be exposed publicly by default.

Examples include:

- Runtime profiler
- framework admin console
- database management UI
- message broker management UI

---

# 57. Default Credentials

TOVARYN deployments shall never retain vendor/default credentials in production.

---

# 58. Test Endpoints

Development/test endpoints shall not accidentally be enabled in production.

---

# 59. Feature Flags

Flags controlling security-sensitive behavior shall be restricted.

Example:

```text id="sect8"
DISABLE_AUTH=true
```

shall not exist as a casually configurable production flag.

---

# 60. Security Exceptions

Security-control exceptions shall:

- Be documented
- Have owner
- Have risk
- Have expiry
- Have approval

---

# 61. Incident Readiness

Services shall support emergency:

- Session revocation
- Credential revocation
- Partner suspension
- integration disablement

where applicable.

---

# 62. Security Acceptance Criteria

Security Engineering Standards are adopted when:

1. Protected operations enforce server-side authorization.
2. Object-level and tenant-level authorization tests exist.
3. Secrets are excluded from source and logs.
4. TLS validation remains enabled.
5. External input is validated.
6. File and URL handling are hardened.
7. Security scans run in CI.
8. Production administrative access is restricted.
9. Security audit events are generated.
10. Critical security exceptions are governed.
