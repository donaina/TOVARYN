---
id: BOS-DB-AUDIT-001
title: Audit Data Model
version: 1.0.0
status: Draft
owner: Audit Platform, Security & Data Architecture
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Audit Data Model

## 1. Purpose

This document defines the logical data model for durable TOVARYN audit evidence.

Audit data exists to answer questions such as:

- Who performed an action?
- What action occurred?
- Which resource was affected?
- When did it happen?
- From which tenant/application/channel?
- What was the outcome?
- Was approval involved?
- Can the activity be reconstructed later?

Audit records are distinct from ordinary application logs.

---

# 2. Core Principle

> An audit record is evidence of a material action or decision, not simply a debugging message.

---

# 3. Audit vs Logging

Application log:

```text
"Updating partner"
```

Audit event:

```text
Actor X changed Partner Y status from ACTIVE to SUSPENDED at time Z.
```

Logs optimize troubleshooting.

Audit records optimize accountability and reconstruction.

---

# 4. Audit Requirements

Audit data should be:

- Structured
- durable
- attributable
- searchable
- time-ordered
- tamper-resistant
- access-controlled
- tenant-aware where applicable

---

# 5. Core Audit Entity

Conceptual:

```text
AuditEvent
- id
- tenant_id
- event_type
- action
- outcome
- actor_type
- actor_id
- resource_type
- resource_id
- correlation_id
- occurred_at
- recorded_at
```

---

# 6. Audit ID

Every audit event shall have an immutable unique identifier.

---

# 7. Occurred vs Recorded Time

Audit should distinguish:

```text
occurred_at
```

from:

```text
recorded_at
```

where asynchronous ingestion means they may differ.

---

# 8. Actor Type

Recommended conceptual actor types:

```text
USER
CUSTOMER
PARTNER_APPLICATION
SERVICE
SCHEDULED_JOB
SYSTEM
EXTERNAL_PROVIDER
```

The final enumeration shall be governed centrally.

---

# 9. Actor Identifier

`actor_id` references the TOVARYN identity or registered external identity when available.

Anonymous/public actions may use an explicit anonymous/system actor model rather than invented user IDs.

---

# 10. Effective Actor

Delegated operations may need both:

```text
authenticated_actor
effective_actor
```

Example:

A service executes an operation on behalf of a staff user.

---

# 11. Resource

Audit records should identify the primary affected resource.

Examples:

```text
CUSTOMER
CASE
WORKFLOW
PARTNER
CONFIGURATION
DOCUMENT
```

---

# 12. Secondary Resources

An event may involve several resources.

Use a separate association model rather than uncontrolled denormalized arrays if querying these relationships is important.

Conceptual:

```text
AuditResourceReference
- audit_event_id
- resource_type
- resource_id
- relationship
```

---

# 13. Action

Action shall be machine-readable.

Examples:

```text
case.created
case.assigned
workflow.approved
partner.suspended
configuration.changed
credential.revoked
```

---

# 14. Outcome

Recommended generic outcomes:

```text
SUCCEEDED
FAILED
DENIED
PARTIAL
```

Domain-specific details may supplement this.

---

# 15. Failed Attempts

Security-sensitive denied actions should be auditable where useful.

Examples:

- Unauthorized permission change
- failed break-glass access
- credential administration denial

---

# 16. Tenant Context

Tenant-owned audit events shall include trusted `tenant_id`.

Platform-wide actions shall use explicitly modeled platform scope rather than a fake tenant.

---

# 17. Partner Context

Partner-related events may additionally include:

```text
partner_id
application_id
```

for efficient investigation.

---

# 18. Channel Context

Where useful:

```text
channel
```

may identify:

- Staff Portal
- Partner API
- Mobile
- Scheduler
- Internal Service

---

# 19. Network Context

Audit may store applicable:

- Source IP
- user agent
- device/session reference

subject to privacy and retention policy.

---

# 20. Correlation

`correlation_id` connects audit events across one end-to-end business journey.

---

# 21. Request ID

A separate `request_id` may identify the exact technical request.

---

# 22. Business Reference

Audit may store a stable business reference where important for support.

Example:

```text
transfer_reference
case_reference
```

Avoid duplicating sensitive values unnecessarily.

---

# 23. Before / After State

Selected configuration and administrative actions should preserve changes.

Conceptual:

```json
{
  "before": {
    "status": "ACTIVE"
  },
  "after": {
    "status": "SUSPENDED"
  }
}
```

---

# 24. Sensitive State

Before/after values shall be filtered.

Never store audit copies of:

- Passwords
- PINs
- CVV
- private keys
- full tokens

---

# 25. Change Set Model

A structured change-set may store:

```text
field
old_value
new_value
```

for selected governed fields.

---

# 26. Audit Metadata

Flexible metadata may contain contextual information.

It shall remain:

- bounded
- schema-aware where practical
- sensitive-data reviewed

---

# 27. Reason

High-risk actions may record:

```text
reason
```

Examples:

- Manual override
- account suspension
- configuration emergency change

---

# 28. Approval Reference

Actions executed through maker-checker should record:

```text
workflow_instance_id
approval_id
```

or equivalent references.

---

# 29. Break-Glass Context

Emergency access events should capture:

- Actor
- reason
- authorization
- start/end
- actions performed

---

# 30. Authentication Audit

Security audit categories may include:

```text
auth.login_succeeded
auth.login_failed
auth.logout
auth.mfa_challenged
auth.session_revoked
```

Identity provider logs may remain an additional authoritative source for authentication internals.

---

# 31. Authorization Audit

Material permission changes:

```text
role.created
role.permission_added
user.role_assigned
access.revoked
```

should be auditable.

---

# 32. Credential Audit

Audit:

- Credential created
- rotated
- revoked
- suspended

Do not audit the secret itself.

---

# 33. Configuration Audit

Configuration audit should preserve:

- Key
- scope
- prior effective value where safe
- new value
- actor
- approval

---

# 34. Workflow Audit

Workflow evidence should cover:

- Started
- assigned
- approved
- rejected
- escalated
- cancelled

---

# 35. Document Audit

Document audit may include:

- Uploaded
- viewed where required
- downloaded where required
- verified
- reclassified
- archived
- deleted

---

# 36. Export Audit

Sensitive data export should record:

- Actor
- dataset/report
- purpose where required
- format
- result

---

# 37. AI Audit

AI-related audit should distinguish:

- User request
- model execution
- retrieved source context
- tool invocation
- human approval
- executed action

Sensitive prompt content need not always be copied into the audit record.

---

# 38. Audit Immutability

Normal application services shall not have broad permission to update or delete historical audit events.

---

# 39. Append-Oriented Design

The primary audit model should be append-oriented.

Corrections should normally add:

- correction event
- annotation
- superseding evidence

rather than rewriting historical evidence.

---

# 40. Audit Ingestion

Services may submit audit events through:

- Audit API
- event stream
- library/agent

The ingestion mechanism shall not give arbitrary services direct unrestricted access to the audit database.

---

# 41. Delivery Reliability

For high-value audit actions, audit generation should be coupled reliably with the business action.

Potential patterns include:

- Transactional outbox
- durable event publishing

---

# 42. Audit Failure

Critical administrative actions may require stronger behavior if audit persistence is unavailable.

The policy shall be defined by action risk.

Not every ordinary business request should necessarily fail because the centralized audit pipeline is temporarily delayed.

---

# 43. Search

Audit search may support:

- Actor
- action
- resource
- date/time
- tenant
- outcome
- correlation ID

---

# 44. Pagination

Audit search shall use scalable pagination and bounded date ranges.

---

# 45. Indexing

Potential indexes include:

```text
(tenant_id, occurred_at)
(actor_id, occurred_at)
(resource_type, resource_id, occurred_at)
(correlation_id)
(action, occurred_at)
```

Actual indexes shall follow measured query patterns.

---

# 46. Partitioning

Large audit datasets may use time-based partitioning.

---

# 47. Retention

Audit retention shall follow applicable institutional/legal/compliance policy.

No universal duration is defined here.

---

# 48. Hold

Audit records under investigation or legal hold shall not be deleted through ordinary retention jobs.

---

# 49. Audit Export

Authorized auditors may export evidence packages.

Exports shall be:

- traceable
- protected
- access-controlled

---

# 50. Evidence Package

Conceptual:

```text
AuditEvidencePackage
- id
- requested_by
- query_definition
- generated_at
- object_reference
- checksum
```

---

# 51. Integrity

Audit evidence may use:

- Hash chains
- checksums
- immutable storage
- signed exports

where security/compliance requirements justify them.

The exact mechanism requires architecture review.

---

# 52. Time Integrity

Production audit infrastructure shall use synchronized system clocks.

---

# 53. Audit Access

Audit access should be restricted to authorized roles such as:

- Internal Audit
- Compliance
- Security
- selected administrators

according to policy.

---

# 54. Self-Audit

Access to sensitive audit records may itself generate an audit event.

---

# 55. Audit Data Classification

Audit records can contain sensitive metadata and shall not automatically be classified as low sensitivity.

---

# 56. Audit Acceptance Criteria

The Audit Data Model is acceptable when:

1. Audit records identify actor, action, resource, outcome, and time.
2. Tenant and correlation context are preserved.
3. Logs and audit records remain distinct.
4. Sensitive secrets are excluded.
5. Before/after state is supported where appropriate.
6. Historical events are append-oriented.
7. Audit ingestion is reliable for material actions.
8. Search supports investigations without unbounded scans.
9. Audit access is restricted and itself auditable where appropriate.
10. Retention and integrity controls can be configured to applicable requirements.
