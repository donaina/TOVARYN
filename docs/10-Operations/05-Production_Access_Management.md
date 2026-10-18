---
id: BOS-OPS-ACCESS-001
title: Production Access Management
version: 1.0.0
status: Draft
owner: Security Engineering, Platform Operations & IAM
category: Operations
parent: TOVARYN Operations Documentation
last_updated: 2026-09-25
---

# TOVARYN Production Access Management

## 1. Purpose

This document defines how human and machine access to TOVARYN production environments shall be granted, authenticated, authorized, used, monitored, reviewed, and revoked.

It applies to:

- Production applications
- infrastructure
- databases
- caches
- brokers
- servers
- container platforms
- observability platforms
- CI/CD
- cloud consoles
- administrative portals
- secret-management systems

---

# 2. Core Principle

> Production access shall be explicitly authorized, least-privileged, attributable, time-appropriate, and auditable.

---

# 3. Access Principles

Production access shall follow:

1. Least privilege.
2. deny by default.
3. individual identity.
4. separation of duties where required.
5. strong authentication.
6. auditable actions.
7. timely revocation.
8. emergency access control.

---

# 4. Human vs Machine Identity

TOVARYN shall distinguish:

```text id="access1"
Human Identity
Machine / Service Identity
```

Machine credentials shall not be casually shared with humans.

---

# 5. Individual Identity

Production access should use identifiable individual accounts.

---

# 6. Shared Accounts

Shared privileged human accounts should be avoided.

---

# 7. Authentication

Production administrative access shall use the approved enterprise identity mechanism where supported.

---

# 8. MFA

Privileged production access should require strong multi-factor authentication according to security policy.

---

# 9. Authorization

Authentication does not imply unrestricted production access.

---

# 10. Role-Based Access

Access should map to approved operational roles.

Potential examples:

```text id="access2"
Production Viewer
Application Operator
Platform Operator
Database Operator
Security Administrator
Deployment Operator
Auditor
```

Exact roles shall be defined by the IAM model.

---

# 11. Least Privilege

Users receive only the permissions necessary for assigned responsibilities.

---

# 12. Read vs Write

Read-only access should be preferred where operational duties do not require modification.

---

# 13. Environment Separation

Production access shall be distinct from non-production access.

---

# 14. Production Elevation

Having Development/QA administrator rights shall not automatically grant Production administrator rights.

---

# 15. Access Request

Production access requests should identify:

```text id="access3"
Requester
Role / Team
Requested Permission
Environment
Business / Operational Need
Duration where applicable
Approver
```

---

# 16. Approval

Access approval shall follow institutional security policy.

---

# 17. Sensitive Access

Higher-risk access may require multiple approvals or stronger governance.

---

# 18. Time-Bounded Access

Temporary elevated access should expire automatically where tooling supports it.

---

# 19. Just-in-Time Access

Just-in-time privilege elevation should be preferred for infrequently required high-risk permissions where supported.

---

# 20. Standing Privilege

Permanent standing administrator access should be minimized.

---

# 21. Privileged Access Management

A PAM mechanism may be used for controlled privileged access.

Specific technology is implementation-dependent.

---

# 22. Break-Glass Access

Emergency access shall exist where normal IAM failure could otherwise prevent critical recovery.

---

# 23. Break-Glass Characteristics

Break-glass access shall be:

- Highly restricted
- protected
- monitored
- auditable
- tested
- reviewed after use

---

# 24. Break-Glass Trigger

Emergency access should be used only when normal controlled access cannot support the required emergency action.

---

# 25. Break-Glass Notification

Use should generate security/operational notification where supported.

---

# 26. Break-Glass Review

After use, review:

- Why it was needed.
- who used it.
- what was done.
- whether credentials require rotation.
- whether normal access procedures require improvement.

---

# 27. Production Shell Access

Direct shell access to production hosts should be minimized.

---

# 28. Preferred Operations

Where practical, use:

- Deployment pipelines
- orchestration interfaces
- controlled admin tooling
- operational APIs

instead of manual shell commands.

---

# 29. SSH

If SSH is required:

- Individual identity/key should be used.
- access should be restricted.
- keys should be rotated/revoked.
- privileged actions should remain attributable.

---

# 30. Root Access

Direct unrestricted root access should be exceptional.

---

# 31. Database Access

Direct production database access is high risk.

---

# 32. Database Read Access

Read access shall still respect:

- Data classification
- tenant isolation
- privacy
- operational need

---

# 33. Database Write Access

Direct production write access should be exceptional and tightly controlled.

---

# 34. Financial Data

Direct database modification shall not be used as an ordinary mechanism for altering CBA-owned financial truth.

---

# 35. Data Repair

Approved data repair should include:

```text id="access4"
Incident / Change Reference
Evidence
Reviewed Procedure
Authorization
Backup / Recovery Consideration
Validation
Audit
```

---

# 36. Database Query Safety

Operational tooling should help prevent accidental:

- Unbounded updates
- unbounded deletes
- full-table destructive operations

where possible.

---

# 37. Cache Access

Direct production cache access shall be restricted.

---

# 38. Cache Flush

A cache flush is an operational change and may have significant consequences.

---

# 39. Durable Queue Risk

Where Redis or another cache technology also stores durable queue data, destructive cache operations can cause business-data loss.

---

# 40. Broker Access

Message-broker administrative permissions shall be restricted.

---

# 41. Queue Purge

Queue purge shall be treated as a high-risk operation.

Before purge, determine:

- Queue purpose
- pending work
- financial impact
- replay/recovery options

---

# 42. Message Replay

Replay shall be controlled because duplicate consumption may create side effects.

---

# 43. Cloud Access

Cloud-console permissions shall use role-based least privilege.

---

# 44. Infrastructure Changes

Infrastructure changes should normally occur through Infrastructure-as-Code and controlled pipelines.

---

# 45. Manual Cloud Change

Emergency manual cloud changes shall be recorded and reconciled into managed configuration.

---

# 46. Kubernetes / Container Platform

If a Kubernetes or other container orchestration platform is used, administrative cluster access shall be restricted.

---

# 47. Container Exec

Executing shells inside production containers should be exceptional and attributable where supported.

---

# 48. Secret Manager Access

Secret read/manage permissions shall be separated according to role where practical.

---

# 49. Secret Values

Secret values shall not be pasted into:

- Tickets
- chat
- documentation
- incident reports
- source code

---

# 50. Secret Rotation

Privileged access to secret rotation should be restricted and audited.

---

# 51. CI/CD Access

CI/CD production deployment permissions shall be separated from ordinary repository access.

---

# 52. Pipeline Identity

Production pipelines shall use dedicated machine identities.

---

# 53. Manual Deployment

Manual production deployment outside the approved pipeline should be exceptional.

---

# 54. Observability Access

Logs and traces may contain sensitive operational information.

Access shall be role-controlled.

---

# 55. Audit Access

Audit data should have stronger integrity and access controls than ordinary application logs where appropriate.

---

# 56. Security Monitoring Access

Security telemetry access should be limited to authorized operational/security roles.

---

# 57. Customer Support Access

Customer support personnel should not receive infrastructure/database access merely because they investigate customer cases.

---

# 58. Staff Portal

Operational tasks should be performed through controlled Staff Portal capabilities where such functions exist.

---

# 59. Administrative Actions

Sensitive administrative actions should capture:

```text id="access5"
Actor
Action
Target
Timestamp
Reason where required
Outcome
```

---

# 60. Maker-Checker

High-risk administrative operations may require maker-checker.

Examples may include:

- Critical configuration changes
- high-risk access grants
- credential operations
- sensitive data repair

depending on policy.

---

# 61. Session Security

Privileged sessions should follow stronger security requirements.

---

# 62. Session Expiry

Administrative sessions should expire according to security policy.

---

# 63. Reauthentication

Sensitive actions may require reauthentication/step-up authentication.

---

# 64. Device / Network Controls

Organizations may require approved:

- Device posture
- VPN/private access
- trusted network
- bastion

for production administration.

TOVARYN does not prescribe a single implementation.

---

# 65. Public Management Interfaces

Production management interfaces should not be unnecessarily exposed to the public internet.

---

# 66. Network Restrictions

Administrative endpoints should use appropriate network restrictions and authentication.

---

# 67. Service Accounts

Service accounts shall have:

- Owner
- purpose
- environment
- permissions
- credential lifecycle

---

# 68. No Human Service Account Use

Humans should not use application service identities for routine administration.

---

# 69. Service Credential Rotation

Machine credentials shall support rotation without uncontrolled downtime where possible.

---

# 70. Dormant Accounts

Unused production access should be removed.

---

# 71. Joiner/Mover/Leaver

Access lifecycle shall address:

```text id="access6"
Joiner
Mover
Leaver
```

---

# 72. Leaver Revocation

Production access shall be revoked promptly when no longer authorized.

---

# 73. Role Change

Changing teams/roles should trigger access review.

---

# 74. Periodic Review

Privileged production access should undergo periodic recertification according to security policy.

---

# 75. Access Review Questions

Review:

1. Does the user still need access?
2. Is the privilege level appropriate?
3. Is standing access necessary?
4. Is the account still active?
5. Are there unused service credentials?

---

# 76. Audit Logging

Privileged access and sensitive actions shall generate appropriate audit/security telemetry.

---

# 77. Command Recording

Organizations may use privileged-session/command recording where required and technically supported.

---

# 78. Sensitive Output

Session recording shall still consider exposure of sensitive values.

---

# 79. Alerting

Alert on suspicious privileged activity where appropriate.

---

# 80. Examples

Potential indicators:

- Unusual privilege elevation
- repeated failed admin login
- break-glass use
- unexpected secret access
- unusual production database access

---

# 81. Incident Access

During incidents, urgency does not remove accountability requirements.

---

# 82. Emergency Elevation

Emergency elevation should still identify:

- Requester
- approver where feasible
- reason
- duration
- actions

---

# 83. Security Incident

If privileged credentials are suspected compromised:

1. contain access.
2. revoke/disable credential.
3. preserve evidence.
4. rotate affected secrets.
5. assess activity.
6. follow security incident process.

---

# 84. Tenant Administration

Cross-tenant administrative access shall be explicitly authorized.

---

# 85. Tenant Context

Privileged tools should clearly display the active tenant when actions are tenant-scoped.

---

# 86. Impersonation

User impersonation is not assumed as a TOVARYN capability.

If introduced, it requires a dedicated security, authorization, consent, visibility, and audit design.

---

# 87. AI and Production Access

AI assistants shall not independently receive unrestricted production credentials.

---

# 88. AI-Generated Commands

AI-generated operational commands shall be reviewed by an authorized human before high-risk execution unless a separately governed automation has been explicitly approved.

---

# 89. Production Data in AI

Production-sensitive data shall not be sent to AI systems without approved data-governance and security controls.

---

# 90. Access Failure

Loss of the normal administrative access mechanism should have a documented recovery path.

---

# 91. IAM Dependency Failure

Emergency access design shall consider failure of the primary identity provider.

---

# 92. Evidence Retention

Production access records shall be retained according to approved security, audit, and data-retention requirements.

---

# 93. Access Exceptions

Any exception to production-access policy shall be:

- documented,
- risk-assessed,
- approved,
- time-bounded where possible.

---

# 94. Acceptance Criteria

Production Access Management is acceptable when:

1. production access uses identifiable human or machine identities.
2. least privilege and environment separation are enforced.
3. privileged standing access is minimized.
4. break-glass access is controlled and reviewed.
5. direct database, queue, cache, and host access is exceptional.
6. destructive queue/cache operations require impact assessment.
7. production changes remain attributable.
8. access is revoked when no longer required.
9. privileged access undergoes periodic review.
10. AI tooling cannot bypass normal production-access controls.
