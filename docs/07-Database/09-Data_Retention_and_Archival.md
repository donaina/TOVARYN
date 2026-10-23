---
id: BOS-DB-RET-001
title: Data Retention and Archival
version: 1.1.1
status: Draft
owner: Data Governance, Security & Engineering
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-10-23
---

# TOVARYN Data Retention and Archival

## 1. Purpose

This document defines the TOVARYN framework for retaining, archiving, and deleting data.

It does not prescribe jurisdiction-specific legal retention periods.

Retention values shall be configured from applicable:

- Law
- regulation
- contractual obligation
- institutional policy
- operational need

The objective is to prevent both premature deletion and indefinite uncontrolled retention.

---

# 2. Core Principles

## DB-RET-PRN-001 — Retention Is Data-Specific

Different data categories require different retention periods.

## DB-RET-PRN-002 — Keep Data Only With a Defined Purpose

Indefinite storage shall not be the default merely because deletion is inconvenient.

## DB-RET-PRN-003 — Deletion Must Respect Holds

Legal, regulatory, fraud, investigation, or audit holds may suspend normal deletion.

## DB-RET-PRN-004 — Archived Does Not Mean Uncontrolled

Archived data remains subject to:

- Security
- access control
- encryption
- retention
- audit

---

# 3. Retention Policy Model

Each governed data category should define:

```text id="dbret1"
Data Category
Owner
Classification
Active Retention
Archive Retention
Deletion Rule
Hold Rules
Recovery Requirement
```

---

# 4. Retention Categories

Potential TOVARYN categories include:

- Customer operational data
- Workflow history
- Case/complaint data
- Documents
- Partner/BaaS records
- Webhook delivery history
- Notification metadata
- Reconciliation records
- Audit evidence
- Security logs
- AI interaction records
- Analytical data

---

# 5. Authoritative vs Derived Retention

Authoritative data and derived copies may have different retention periods.

Deleting a search index copy does not necessarily delete the authoritative source.

---

# 6. Core Banking Data

TOVARYN shall not define deletion of authoritative CBA records it does not own.

TOVARYN may delete or archive its own operational copies according to policy.

---

# 7. Active Retention

Active retention means data remains in the primary operational store.

---

# 8. Archive Retention

After active use declines, eligible data may move to an archive tier.

The archive shall preserve:

- Required fields
- relationship context
- retrieval capability
- integrity

---

# 9. Archive Triggers

Archival may be based on:

- Age
- business status
- case closure
- workflow completion
- partner offboarding
- report completion

---

# 10. Archive Storage

Archive storage may use:

- Lower-cost relational storage
- object storage
- analytical cold storage

depending on retrieval requirements.

---

# 11. Archive Metadata

Operational systems should retain enough metadata to locate archived records when needed.

---

# 12. Archived Record Access

Archived records shall not be broadly accessible merely because they are no longer active.

Authorization continues to apply.

---

# 13. Immutable Evidence

Audit or evidence archives may require append-only/immutable storage characteristics.

The selected implementation requires architecture/security review.

---

# 14. Deletion

Deletion shall distinguish:

```text id="dbret2"
Logical deletion
Physical deletion
Cryptographic deletion
Anonymization
```

These are not interchangeable.

---

# 15. Soft Delete

Soft delete may support:

- Recovery
- workflow
- operational history

but shall not be used as a permanent substitute for required physical deletion.

---

# 16. Physical Delete

Physical deletion removes the applicable record from the active data store.

Related copies shall also be considered.

---

# 17. Cryptographic Deletion

Where encrypted data uses isolated keys, destroying an eligible key may render data inaccessible.

This technique shall only be used where legally and operationally appropriate.

---

# 18. Anonymization

Analytical datasets may retain anonymized information after source retention expires where policy permits.

Anonymization shall be designed to prevent reasonable re-identification.

---

# 19. Pseudonymization

Pseudonymized data is still linkable and shall not be treated as fully anonymous.

---

# 20. Legal / Regulatory Hold

A hold may prevent normal deletion.

Conceptual record:

```text id="dbret3"
RetentionHold
- id
- scope
- reason
- authority
- effective_from
- released_at
```

---

# 21. Hold Scope

A hold may apply to:

- Customer
- Case
- Transaction reference
- Document
- Partner
- date range
- dataset

---

# 22. Hold Precedence

Deletion jobs shall check active holds before removing governed records.

---

# 23. Hold Audit

Creating or releasing a hold shall be audited.

---

# 24. Customer Data

Customer-related TOVARYN records may include:

- CRM notes
- cases
- documents
- channel metadata
- identity-verification evidence

Each category may have different retention obligations.

---

# 25. Case and Complaint Data

Case retention should consider:

- Closure date
- complaint category
- dispute/investigation
- linked documents
- legal holds

---

# 26. Workflow History

Completed workflows may require long-lived history for:

- Approval evidence
- dispute investigation
- audit

The duration shall be governed by policy, not arbitrary deletion.

---

# 27. Document Retention

Document retention may depend on:

- Document type
- customer/product lifecycle
- legal requirements
- investigation status

---

# 28. Document Version Retention

Deleting a current document shall not automatically delete historically required prior versions.

---

# 29. BaaS Partner Data

Partner offboarding shall not imply immediate destruction of all:

- Billing
- API usage
- webhook
- transaction references
- audit evidence

Retention policy shall apply independently.

---

# 30. Credential Metadata

Revoked/expired credential metadata may need to remain for audit even after secret material is destroyed.

---

# 31. Webhook Delivery History

Webhook delivery records should have bounded retention appropriate for:

- Partner support
- dispute investigation
- operational analysis

Payload retention may be shorter than delivery metadata retention.

---

# 32. Notification Data

Full message content may have shorter retention than:

- Notification type
- status
- provider reference
- delivery timestamp

where policy allows.

---

# 33. Reconciliation Data

Reconciliation evidence may require retention long enough to support:

- Financial investigation
- settlement disputes
- audit

Exact duration is institution-specific.

---

# 34. Audit Data

Audit evidence may have stricter minimum retention than ordinary operational logs.

Audit retention shall follow compliance and legal policy.

---

# 35. Observability Logs

Logs shall have retention appropriate to:

- Troubleshooting
- security investigation
- cost
- sensitivity

They are not automatically permanent audit records.

---

# 36. Security Logs

Security event retention may differ from general application logs.

---

# 37. AI Interaction Data

AI prompt/response retention shall be separately governed.

Potential risks include:

- Sensitive customer data
- employee data
- confidential documents

Default retention should be minimized where business value does not require long-term storage.

---

# 38. Search Index Retention

Search indexes should remove records after the corresponding authoritative data is deleted or access is revoked, subject to synchronization delay.

---

# 39. Cache Retention

Caches shall generally have short TTL or explicit eviction.

Caches are not archive systems.

---

# 40. Analytics Retention

Analytical data may have different retention if:

- Aggregated
- anonymized
- legally permitted

Source lineage shall remain understandable.

---

# 41. Backup Retention

Backups have their own retention lifecycle.

Deletion from the active database may not immediately remove historical copies from immutable backups.

---

# 42. Backup Expiry

Policies shall define when expired backups containing deleted data are destroyed through normal backup rotation.

---

# 43. Deletion From Derived Systems

A governed deletion workflow should consider:

```text id="dbret4"
Operational DB
Search
Cache
Analytics
AI Index
Object Storage
Archive
```

according to ownership and legal requirements.

---

# 44. Deletion Workflow

Conceptually:

```text id="dbret5"
Retention Due
   ↓
Check Hold
   ↓
Check Dependencies
   ↓
Archive if required
   ↓
Delete / Anonymize
   ↓
Propagate Derived Deletion
   ↓
Record Evidence
```

---

# 45. Deletion Evidence

Retention jobs should record:

- Policy
- data category
- batch
- execution time
- result
- count

without retaining the sensitive data that was intentionally deleted.

---

# 46. Bulk Deletion

Large deletion should use controlled batching to avoid:

- Long locks
- transaction log spikes
- replication lag
- performance degradation

---

# 47. Partition-Based Retention

Large time-based datasets may use partition lifecycle management.

Example candidates:

- Audit
- event history
- webhook deliveries
- telemetry-derived operational history

---

# 48. Archive Integrity

Archived files/data may use:

- Checksums
- integrity metadata
- immutable versioning

where required.

---

# 49. Archive Retrieval

Archive retrieval shall have documented expected retrieval time.

Cold storage may not support interactive API latency.

---

# 50. Archive Rehydration

Where archived data must return to operational use, rehydration shall use a controlled process rather than direct manual copying.

---

# 51. Data Residency

Archive location shall respect any applicable tenant data-residency policy.

---

# 52. Encryption

Archived sensitive data shall remain encrypted according to security architecture.

---

# 53. Key Lifecycle

Encryption keys shall not expire or be destroyed before the associated retained data may legally need to be retrieved.

---

# 54. Tenant Offboarding

Tenant offboarding shall create a data disposition plan covering:

- Retention
- export
- hold
- deletion
- backups
- archive

---

# 55. Partner Data Export

Where contracts require data export before termination, export shall occur before final destruction and use controlled authorization.

---

# 56. Data Subject Requests

Where privacy law creates deletion/access obligations, TOVARYN shall support workflows needed by the institution to locate and act on relevant TOVARYN-owned data.

This document does not assert one universal jurisdictional process.

---

# 57. Retention Configuration

Retention periods should be centrally configurable by data category where appropriate.

High-impact retention changes may require approval.

---

# 58. Retention Versioning

Historical retention policy versions should be identifiable when policy changes materially.

---

# 59. Scheduled Jobs

Retention/archival shall use controlled scheduled jobs with:

- Job ownership
- observability
- retries
- bounded batch size
- failure alerts

---

# 60. Failed Deletion

Failed deletion shall remain visible for remediation.

It shall not be silently ignored.

---

# 61. Retention Metrics

Potential metrics include:

- Records due for archival
- archive backlog
- deletion backlog
- hold-protected records
- failed jobs

---

# 62. Retention Testing

Tests should cover:

- Retention eligibility
- active hold prevention
- archive transition
- deletion
- derived-system propagation
- tenant isolation

---

# 63. Restoration Risk

Restoring an old backup may reintroduce data that had already been deleted from active systems.

Recovery procedures shall include post-restore retention reconciliation where required.

---

# 64. Policy Governance

Retention rules shall have:

- Business owner
- compliance/legal approval where required
- technical implementation owner

---

# 65. No Invented Retention Periods

TOVARYN product documentation shall not invent universal values such as:

```text id="dbret6"
"All financial data must be retained for exactly seven years."
```

unless a deployment's applicable legal or institutional policy explicitly establishes such a requirement.

---

# 66. Acceptance Criteria

Data Retention and Archival are acceptable when:

1. Retention is defined by data category.
2. Regulatory/legal holds override scheduled deletion.
3. Active and archive retention are distinguishable.
4. Search, cache, analytics, AI, and object-storage copies are included in deletion design.
5. Backup retention is governed separately.
6. Deletion jobs are observable and auditable.
7. Tenant offboarding includes explicit data disposition.
8. Sensitive archives remain protected.
9. Policy durations are sourced from applicable requirements rather than invented globally.
10. Restore procedures account for previously deleted data.

---

# 67. Implementation Status (B12.2a / B12.2a.1)

This section records what the reference build actually provides. It is not an
institution's retention schedule.

- Per-category policy configuration exists in `retention_policy`, with required
  active and archive durations, an explicit `enabled` flag and an optimistic
  version.
- Every material policy change writes an immutable `retention_policy_version`
  row and an administrative audit event in one transaction. No duration is
  seeded, and zero is rejected rather than treated as "unset".
- Legal holds exist in `retention_hold`. A hold is category-wide unless it names
  a resource and/or a half-open record-time range. Creation and release are
  audited; release requires an actor and a reason. A trigger refuses scope
  changes, deletion and reopening, so only the one-way release transition is
  mutable.
- `npm run retention:audit:status -- --tenant <uuid>` is a read-only eligibility
  snapshot. It opens a `READ ONLY` transaction, returns counts only and reports
  due, held and eligible records plus active holds. It cannot delete or archive.
- No deletion/archival job exists. The audit table's append-only triggers are
  unchanged, and no production retention policy is shipped. B12.2b must design
  the controlled deletion or partition lifecycle, keep enforcement disabled by
  default, record an audited run per batch, and preserve deletion evidence. The
  proposed boundary is [ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md)
  and the [B12.2b design](../09-Implementation/23-Audit_Retention_Deletion_Design.md);
  both are proposed/draft, not accepted.
- B12.2a.1 corrected retention eligibility to use database-controlled
  `recorded_at`, not the producer-supplied `occurred_at`. The archive cutoff and
  time-scoped legal holds now use ingestion time, and
  `0012_audit_recorded_time_index.sql` indexes `(tenant_id, recorded_at, id)`.
  Deletion is still absent; this correction only makes the read-only status
  safe to build on.
- D15 remains open. D12 (document legal hold/retention) is a separate decision
  and is not implemented here.
