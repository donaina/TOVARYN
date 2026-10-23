---
id: BOS-DB-AUDIT-001
title: Audit Data Model
version: 1.1.3-draft
status: Draft
owner: Audit Platform, Security & Data Architecture
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-10-23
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

---

# 57. Implementation Notes (B12)

This section records what `0006_audit_event.sql`, `apps/api/src/domain/audit.ts`,
`apps/api/src/persistence/audit-store.ts` and
`docs/06-API/15-Audit_Event_Query.md` actually implement, so the gaps are visible
rather than implied.

## 57.1 Physical mapping

| Model | Column / decision |
|---|---|
| §5 `id` | `id uuid PRIMARY KEY`, minted once per append. |
| §7 times | `occurred_at` supplied by the producer; `recorded_at` is the database's `now()`. They are never conflated. |
| §8 actor type | `actor_type` constrained to the documented seven values. |
| §9 actor id | `actor_id text`, the authenticated subject or registered external identity. Text because `SERVICE`, `SYSTEM` and `EXTERNAL_PROVIDER` actors do not have a `staff_user` row. |
| §10 effective actor | `effective_actor_id text NULL`. |
| §11 primary resource | `resource_type text` + `resource_id text`. Text because a resource may be identified by a reference, not only a UUID. |
| §12 secondary resources | **Not modelled.** One primary resource per event. |
| §13 action | `action text`, shape-checked (`case.created`), open vocabulary. |
| §14 outcome | `outcome` constrained to `SUCCEEDED`/`FAILED`/`DENIED`/`PARTIAL`. |
| §16 tenant | `scope` (`TENANT`/`PLATFORM`) plus `tenant_id`. A `CHECK` ties them together: a tenant event must name a tenant, a platform event must not invent one. |
| §20 correlation | `correlation_id text NULL`. |
| §21 request id | `request_id text NULL`, carrying the HTTP request id where one exists. |
| §23 before/after | `before_state jsonb`, `after_state jsonb`, redacted before write. |
| §26 metadata | `metadata jsonb NOT NULL DEFAULT '{}'`, redacted and bounded. |
| §27 reason | `reason text NULL`, bounded to 2000 characters. |
| §28 approval reference | `workflow_instance_id uuid NULL REFERENCES workflow_instance`. |
| §43–§45 search | Five indexes: tenant+time, actor+time, resource+time, correlation, action+time. |

`event_type` carries the PRD category (`SECURITY`, `ADMINISTRATIVE`,
`BUSINESS_CONTROL`, `DATA_ACCESS`); `action` carries the verb. §5 lists both
without separating them, so this mapping is recorded explicitly.

## 57.2 Writing

- `appendAuditEvent(client, input)` takes the caller's open `PoolClient`. This is
  the §41 guarantee: evidence and the material action commit or roll back
  together. A rollback removes the evidence, which is correct — evidence of an
  action that never happened would be false.
- `recordAuditEvent(pool, input)` is the explicit weaker form for events with no
  enclosing business transaction, such as audit access itself (§54).
- Both pass through `buildAuditEvent`, so validation and redaction cannot be
  skipped by calling the store directly.

## 57.3 Redaction and bounds

- Values under sensitive keys are replaced with `[REDACTED]` at any depth. The
  list covers passwords, PINs, CVV/CVC, secrets, tokens, authorization headers,
  API keys, private keys, PAN and card number.
- Matching normalises case and punctuation.
- Values are copied, never mutated.
- Depth is bounded to 8; serialized size to 16 KiB per structured field; cycles,
  non-finite numbers, dates and non-JSON values are refused rather than
  stringified. Refusal is a validation error, not a silent truncation.
- Two different values can therefore never be flattened into the same evidence.

## 57.4 Append-only enforcement

`audit_event` has `BEFORE UPDATE`, `BEFORE DELETE` and `BEFORE TRUNCATE` triggers
that raise. The TRUNCATE trigger is separate because row triggers do not fire for
it.

This is **mutation resistance**, not cryptographic integrity:

- The table owner can disable a trigger. Deployment must withhold `UPDATE`,
  `DELETE` and `TRUNCATE` from the application role, and keep trigger-disabling
  capability in a controlled operator role.
- No hash chain or signed export is implemented (§51 requires an architecture
  review).

Test fixtures reset the table by temporarily disabling the trigger as the owner;
production has no equivalent path in the application.

## 57.5 Querying

- Every query is tenant-scoped and half-open on time: `[occurred_from, occurred_to)`.
- Ordering is `(occurred_at DESC, id DESC)`; the id is the stable tiebreaker.
- Keyset pagination, never offset. Page size is 1–200, default 50.
- The API bounds the range to 90 days (default 30). These are reviewed operational
  values, not a retention policy (see 57.7).
- The effective window, page size and applied filters are echoed in the response
  so a bounded result is never mistaken for absent evidence
  (`docs/06-API/15-Audit_Event_Query.md` §5.1).
- Reading evidence writes `audit.queried` before the response; a failure to write
  it fails the request.

## 57.6 §56 acceptance status

| §56 criterion | Status |
|---|---|
| 1. Actor, action, resource, outcome, time | Met. |
| 2. Tenant and correlation | Met, including explicit platform scope. |
| 3. Logs distinct from audit | Met: separate table, contract and lifecycle. |
| 4. Secrets excluded | Met at write time, with tests reading raw columns. |
| 5. Before/after state | Met, redacted. |
| 6. Append-oriented history | Met by database triggers. |
| 7. Reliable ingestion for material actions | Available via the same-transaction writer; producers must use it. |
| 8. Bounded search | Met, and the applied bound is now echoed. |
| 9. Restricted, self-audited access | Met. |
| 10. Retention and integrity configurable | **Not met.** Configuration, legal hold and a read-only eligibility status exist (57.8); deletion/archival remains B12.2b (57.7). |

## 57.7 Deferred, with reasons

1. **Retention and legal hold** (§47/§48). **No duration is invented.**
   `docs/07-Database/09-Data_Retention_and_Archival.md` §65 forbids inventing
   universal periods (it prohibits even "seven years"), §34 defers to
   compliance/legal policy, and decision register **D15** owns retention (bank
   DPO/Security, gate R4) and remains open. Nothing is currently deleted, so
   evidence is retained indefinitely — the only non-invented behaviour. B12.2a
   now provides per-category configuration, append-only policy versions, legal
   holds and a read-only eligibility status (57.8). The deletion/archival job,
   audited deletion and its metrics remain **B12.2b**; they must not bypass the
   append-only guard until the operator-role and archive design is reviewed.
   [ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) and the
   [B12.2b design](../09-Implementation/23-Audit_Retention_Deletion_Design.md)
   are **Proposed/Draft**, not accepted. B12.2a.1 has corrected the status query
   and time-scoped holds to use `recorded_at`, not the producer-supplied
   `occurred_at`; deletion must use the same clock.
2. **Cryptographic integrity** (§51). Mechanism requires architecture review.
3. **Secondary resource references** (§12).
4. **Export and evidence packages** (§49/§50).
5. **Platform-scope query**. Platform events are stored but no API returns them.
6. **Network context** (§19). Needs a privacy and retention decision.
7. **Partitioning** (§46). Indexes follow the current query patterns.
8. **Sensitive customer-read auditing** (AUD-113). The writer is ready; B10 will
   call it when a customer read endpoint exists.

## 57.8 Retention configuration and legal hold (B12.2a / B12.2a.1)

`0011_retention_policy_and_hold.sql`, `apps/api/src/domain/retention.ts` and
`apps/api/src/persistence/retention-store.ts` implement the non-destructive half
of B12.2. They seed nothing and delete nothing.

- **Policy.** `retention_policy` is unique per `(tenant_id, data_category)`.
  `active_retention_days` and `archive_retention_days` are required positive
  integers; archive must be at least active. There is no default duration and
  zero is rejected, so "unset" cannot be mistaken for a policy. `enabled`
  defaults to `false`.
- **Version history.** `retention_policy_version` is insert-only and protected by
  UPDATE/DELETE/TRUNCATE triggers. Every create or update writes a version row
  and an `ADMINISTRATIVE` audit event (`retention.policy_created` or
  `retention.policy_updated`) in the same transaction. Updates use an optimistic
  `version`; a stale expected version changes nothing. The category is the policy
  identity and cannot be changed by an update.
- **Legal hold.** `retention_hold` is category-wide by default and may optionally
  name a resource pair (`resource_type` + `resource_id`) and/or a half-open
  record-time range (`scope_from` inclusive, `scope_to` exclusive). The time
  range is applied to `recorded_at` (the database ingestion time), not the
  producer-supplied `occurred_at`. Creation and release are audited
  (`retention.hold_created`, `retention.hold_released`); release requires an
  actor and a reason and can happen once. A hold only protects while
  `effective_from <= as_of` and `released_at IS NULL`. A trigger refuses scope
  changes, deletion and reopening; the only permitted update is the one-way
  release transition.
- **Read-only status.** `readRetentionStatus` and
  `npm run retention:audit:status -- --tenant <uuid>` compute the archive cutoff
  from the supplied policy and count due, held and eligible `audit_event` rows at
  a caller-supplied evaluation time. Due and time-scoped hold matching use
  `recorded_at`, so a backdated event cannot appear immediately eligible. The
  CLI opens `BEGIN READ ONLY`, returns counts only, and prints no audit payload,
  actor id or hold reason. A policy for any category other than `audit_event` is
  reported as configured but unsupported rather than guessed.
- **Deletion is absent.** The append-only triggers on `audit_event` are
  unchanged. No job, API route or migration deletes an audit row. B12.2b must
  design a controlled exception or partition lifecycle, keep it disabled by
  default, record one audited run per batch, and preserve retention evidence
  from its own deletion. Deployment role separation is part of that review, not
  an assumption of this slice. The proposed boundary is in
  [ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) and the
  [B12.2b design](../09-Implementation/23-Audit_Retention_Deletion_Design.md).
  Neither is accepted, and neither authorizes deletion.
- **No durations.** D15 remains open. The read-only status may report a cutoff
  for a synthetic test policy, but no production policy, hold or duration is
  shipped in this repository.
