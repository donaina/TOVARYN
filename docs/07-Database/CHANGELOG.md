# TOVARYN Database Changelog

## 0028_crm_contacts_timeline — 2027-01-02

Issue #225. Additive: `crm_contact` and `crm_planned_contact`, the list `CONTACT_METHOD`, and an index on
`operational_request` by customer and time. All start empty. What was said cannot change, a contact is
withdrawn once, and a planned contact that has ended is final. Nothing can be deleted.

Creating the index blocks new requests while it runs; on a large table, plan for that.

Going back a release is safe: the previous one does not show these records.

## 0027_crm_relationship_manager — 2027-01-01

Issue #223. Additive: `crm_assignment`, and on `crm_customer` the relationship manager and a dated
copy of the name. All start empty. A period of looking after a customer can only end, once.

Going back a release is safe: the previous one reads notes by `branch_code` as before, and only
stops letting relationship managers read restricted notes.

## 0026_crm_notes — 2027-01-01

Issue #221. Additive: `crm_customer`, `crm_note` and `crm_code`. All start empty; no category is
supplied. A note's words cannot change, and a withdrawal is set once. Nothing can be deleted.
`crm_customer.branch_code` stays empty until step 2 can set it.

Going back a release is safe: the previous one does not read these tables. What was recorded stays.

## 0025_case_complaints_closing — 2027-01-01

Issue #211. Additive: `case_code`, `case_complaint` and `case_contact`; closing rules and
`acknowledge_hours` on `case_type`; the same rules, `resolved_by`, `first_resolved_at`,
`first_closed_at` and `reopen_count` on `case_record`; and the comment purpose `NO_ANSWER`. All four
code lists start empty. A complaint type can be active only while each list has an active code.

`second_person_closes` is true unless the institution says otherwise, **also for types loaded
earlier**. Cases already open gain no rule.

The previous release runs on it but checks no closing rule, and cannot open a complaint. Once a
complaint exists, or a type asks for a closing rule, fix forward instead of rolling back.

## 0024_case_deadlines_tasks_links — 2027-01-01

Issue #209. Additive: `case_task` and `case_link`; `due_hours`, `warning_hours` and
`pause_allowed` on `case_type`; `warning_hours`, `pause_allowed`, `first_due_at` and `paused_at` on
`case_record`, with a `(tenant_id, id)` key; and the comment purpose `RESOLVED`. The present
deadline of each case becomes its first. No type gets a period. Building the key blocks changes to
cases for a moment.

The previous release runs on it, and ignores tasks, links and type deadlines. It cannot move on a
case whose deadline is paused. Once a type allows pausing, fix forward instead of rolling back.

## 0023_case_teams — 2027-01-01

Issue #207. Additive: `staff_team`, `staff_team_member`, `case_type.escalation_team_id`,
`case_record.team_id` and `escalated_at`, a `(tenant_id, id)` key on `staff_user`, and three
indexes on `case_record`. Both lists start empty and reject deletion: set `removed_at` when a
person leaves a team, and `status = 'RETIRED'` when a team ends. Building the indexes blocks
changes to cases for a moment.

The previous release ignores teams. It would hide a restricted case from the team it was given to.

## 0022_case_visibility — 2026-12-31

Issue #205. Additive: `branch`, `case_type`, `case_record.kind`, `restricted` and
`branch_code`, and `case_comment.purpose`. Both lists start empty and reject deletion.

**Loading the first branch starts the branch check for the whole institution.** Put branches
on every staff profile first, or staff will see no cases. Then move older cases to a branch.

**Do not roll back past this once a branch or a restricted case exists.** The previous
release would show every case to all staff who can see cases. Fix forward instead.

## 0018_request_reason_list — 2026-12-30

Issue #185. `request_reason`: each institution's reasons per request type. It is
created empty, and an institution without active rows keeps free text. The
contents need the institution's approval. Rows are retired
(`status = 'RETIRED'`), not deleted, so older requests keep their label. There is
no screen to maintain the list yet; an operator loads it:

```sql
INSERT INTO request_reason (tenant_id, request_type, code, label, position)
VALUES ('<tenant id>', 'PHONE_CHANGE', '<code>', '<label staff see>', 1);
```

## 0017_notification_list_index — 2026-12-30

Issue #183. `notification_request_recent_idx` for an institution's notifications,
newest first.

## 0016_request_reason — 2026-12-30

Issue #179.

- `operational_request.reason_code`: why the maker asked. Older rows take it from
  their own `request.created` audit event; rows without one stay NULL.
- `case_record_customer_idx` for a customer's cases, newest first.

## v1.8.1-draft — 2026-10-23

Corrected retention eligibility to use ingestion time (ticket B12.2a.1, issue
#62).

`0012_audit_recorded_time_index.sql`:

- Adds `audit_event_tenant_recorded_idx` on `(tenant_id, recorded_at, id)`.
- Supports the status cutoff and future deletion filter by tenant and ingestion
  time.

The status query and time-scoped hold predicate now use `recorded_at` rather than
the producer-supplied `occurred_at`. A backdated business event cannot become
immediately eligible. The append-only triggers, retention tables and seeded
state are unchanged; no row is deleted and no duration is added.

## v1.8.0-draft — 2026-10-23

Added retention configuration and legal hold (ticket B12.2a).

`0011_retention_policy_and_hold.sql`:

- `retention_policy` — one row per `(tenant, data_category)`, with required
  positive `active_retention_days` and `archive_retention_days`
  (archive >= active), an explicit `enabled` flag defaulting to `false`, and an
  optimistic `version`.
- `retention_policy_version` — immutable insert-only history for every material
  policy change, keyed by `(policy_id, version)`, with the creating actor and
  effective time. `UPDATE`, `DELETE` and `TRUNCATE` are rejected.
- `retention_hold` — category-wide by default, with an optional resource pair and
  optional half-open record-time range, authority, reason, effective/released
  timestamps and release actor/reason. A guard refuses scope changes, deletion
  and reopening; only the one-way release transition is mutable. Active holds
  are indexed for the status query.
- No policy, duration or hold is seeded. No deletion or archival path is added;
  the `audit_event` append-only triggers are unchanged.
- `scripts/db.sh` now expects the three retention tables; the test harness
  disables the policy-version trigger only while resetting a scratch database.
- B12.2b owns the disabled-by-default deletion/archival job, audited runs and
  metrics; it remains blocked on the append-only/operator-role design and **D15**.

No existing table or column is changed.

## v1.7.0-draft — 2026-10-21

Added the notification core (ticket B27a).

`0010_notification_core.sql`:

- `notification_template` — the governed key, channel, audience, outcome basis,
  locale, publication status and current version. Templates are platform-global
  reference content in B27a.
- `notification_template_version` — immutable subject, body and declared variable
  set. A published version's content cannot be updated; `DELETE` and `TRUNCATE`
  are rejected. A correction is a new version.
- `notification_request` — tenant-scoped intent with a pinned template version,
  explicit audience and outcome basis, priority, business reference, variables,
  expiry, lifecycle status and timestamps. `scheduled_at` is present but the API
  does not accept a value (BANKOS-NOT-240 deferred).
- `notification_delivery` — one immutable row per provider attempt, unique on
  `(notification_id, attempt_number)`, with separate accepted/failed evidence.
- `notification_receipt` — the provider's later delivery statement, unique on
  `(notification_id, provider_reference)`. Kept separate from the attempt so
  acceptance is not delivery (BANKOS-NOT-171).
- A shared `notification_history_reject_mutation()` trigger rejects `UPDATE`,
  `DELETE` and `TRUNCATE` on delivery and receipt history. The `TRUNCATE` guard is
  a statement trigger.
- Five reference templates and version 1 are seeded for the email sandbox:
  request approved, request rejected, operation succeeded, operation failed and a
  staff-only provisional operation outcome. The wording is not
  institution-approved; **D16** remains open.
- No retention period is introduced. **D15** owns notification, recipient and
  idempotency retention.
- `scripts/db.sh` now expects the five notification tables; the test harness
  disables the append-only triggers only while resetting a scratch database.

No existing table or column is changed.


## v1.6.0-draft — 2026-10-20

Added internal case comments and append-only evidence references (ticket B25b).

`0009_case_annotations.sql`:

- `case_comment` — tenant and case foreign keys, the author's `staff_user` row,
  `visibility` constrained to `INTERNAL` for the MVP (customer-facing is B27),
  a 1–4000 character body and a `(tenant, case, created_at, id)` thread index.
- `case_evidence` — a reference to the Enterprise Document platform
  (`document_reference`, 1–200 characters), a required title, an optional note,
  the adder's `staff_user` row and a `(tenant, case, added_at, id)` thread index.
  `(tenant_id, case_id, document_reference)` is unique, so the same document
  cannot be attached twice. TOVARYN stores no document bytes.
- A shared `case_annotation_reject_mutation()` trigger rejects `UPDATE`, `DELETE`
  and `TRUNCATE` on both tables (BANKOS-CASE-181). The `TRUNCATE` guard is a
  statement trigger because row triggers do not fire for it.
- No retention period is introduced. Retention is decision register D15; the
  future mechanism must use the audited retention path, not an ordinary delete.
- `scripts/db.sh` now expects `case_comment` and `case_evidence`.

No existing table or column is changed.

## v1.5.0-draft — 2026-10-19

Completed the MVP case record and generalised the idempotency response reference
(ticket B25a).

`0007_case_lifecycle.sql`:

- Replaces the 0001 three-state check with the PRD vocabulary
  `NEW`/`ASSIGNED`/`IN_PROGRESS`/`PENDING_EXTERNAL_INPUT`/`RESOLVED`/`CLOSED`,
  migrating `OPEN → NEW` and `PENDING → IN_PROGRESS`.
- Adds `priority` (`LOW`/`NORMAL`/`HIGH`), `assignee_subject` (identity-provider
  subject, no FK), `customer_reference` (CBA-side, not authoritative),
  `resolution_note`, `sla_due_at`, `resolved_at`, `updated_at` and the `version`
  optimistic lock.
- Backfills `resolved_at` and `closed_at` for pre-existing `CLOSED` rows from
  `opened_at`, so the new consistency check holds on populated databases.
- Adds invariants: `resolved_at` exactly for `RESOLVED`/`CLOSED`, `closed_at`
  exactly for `CLOSED`, and a non-negative `version`. The resolution-note
  requirement is enforced by the case command, not a column check, because it
  belongs to the transition rather than to the stored shape.
- Adds queue (`status`, `priority`, `opened_at`), type and assignee indexes.

`0008_idempotency_response_reference.sql`:

- Adds the `docs/06-API/05` §10 generic `response_reference`. 0004 reused
  `request_id` because the only keyed operation produced an operational request;
  B25a produces a case, and `request_id` is FK-bound to `operational_request`.
- Backfills existing rows from `request_id` (exact, not a guess) and requires a
  `COMPLETED` record to name what it produced.

No table is dropped and no existing column is removed. `scripts/db.sh`'s
expected-table list is unchanged.

## v1.4.1-draft — 2026-10-19

Documentation only; no schema change (ticket B12.1).

- `11-Audit_Data_Model.md` §57.5/§57.7 now record that audit retention is
  deliberately not invented (`09-Data_Retention_and_Archival.md` §65) and is
  owned by decision register **D15** (open; bank DPO/Security, gate R4), and that
  the query's effective window is echoed to the caller. The retention mechanism
  is tracked as B12.2 and must ship with no seeded durations.

## v1.4.0-draft — 2026-10-19

Added append-only audit evidence (ticket B12;
`docs/07-Database/11-Audit_Data_Model.md` §5–§57 and
`docs/03-Modules/Audit_and_Compliance_PRD.md` BANKOS-AUD-101/120/130).

Added `audit_event`:

- `scope` (`TENANT`/`PLATFORM`) with a check that a tenant event names a tenant
  and a platform event does not invent one (§16).
- `event_type` (PRD category), `action` (dotted verb), `outcome`, `actor_type`,
  `actor_id`, `effective_actor_id`, primary `resource_type`/`resource_id`,
  `correlation_id`, `request_id`, `source_module`, `channel`, `reason`,
  `workflow_instance_id`.
- `before_state`, `after_state` and `metadata` as `jsonb`; the writer redacts
  them before insert (§24), and bounds their depth and size.
- `occurred_at` (producer time) and `recorded_at` (database time), kept distinct
  (§7, §52).
- Five indexes for the documented search patterns: tenant+time, actor+time,
  resource+time, correlation and action+time (§45).

Append-only enforcement:

- `audit_event_no_update`, `audit_event_no_delete` and
  `audit_event_no_truncate` raise `integrity_constraint_violation`. Row triggers
  do not fire for TRUNCATE, so it has its own statement trigger (§38/§39).
- This is mutation resistance, not cryptographic integrity. Deployment must also
  withhold `UPDATE`/`DELETE`/`TRUNCATE` from the application role.

Deliberately not added: retention/legal hold (§47/§48), hash chains or signed
exports (§51), secondary resource references (§12), partitioning (§46) and
network context (§19). Reasons are recorded in §57.7.

`scripts/db.sh`'s expected-table check now includes `processed_event` (missing
since 0005) and `audit_event`.

## v1.3.0-draft — 2026-10-19

Added the outbox envelope metadata, the publisher's lease/failure indexes and the
consumer inbox (ticket B14b; `docs/05-Engineering/06-Event_Engineering_Standards.md`
§5, §6, §8, §19, §20, §23, §27, §33, and
`docs/07-Database/03-Logical_Data_Model.md` §65, §66).

Added to `outbox_event`:

- `event_version` (§6/§17, and listed by the LDM's `OutboxEvent`). 0001 was missing
  it. Pre-existing rows are recorded as the initial version `1.0`; the default is
  then dropped, so every new write must name a version.
- `occurred_at` (§8). Required, and deliberately not derived from a dispatch time.
  Pre-existing rows are backfilled from `created_at` — for a row written in the
  same transaction as the state change (§22), that is the closest available
  evidence of when the fact occurred.
- `producer` (§5/§6). Pre-existing rows take the sentinel `unknown`, which cannot
  be mistaken for a real producer name.
- `correlation_id` and `causation_id` (§10, §11). Nullable, because a legacy row
  has neither; the enqueue API requires the correlation id it can know.
- `last_error`, `first_failed_at`, `last_failed_at` (§33 DLQ metadata).

Added two partial indexes:

- `outbox_event_lease_idx` on `(claimed_at) WHERE status = 'CLAIMED'` — the
  crash-recovery query, which finds claims a dead worker abandoned.
- `outbox_event_failed_idx` on `(last_failed_at) WHERE status = 'FAILED'` — the
  operator-facing failure store.

0001's existing `outbox_event_dispatch_idx` already indexes the pending subset
(`(available_at) WHERE status = 'PENDING'`), so 0005 deliberately does **not** add a
second index over the same predicate.

Added `processed_event` (consumer inbox; LDM §66, standards §27) with primary key
`(consumer, event_id)`:

- Deduplication is **per consumer**, because two consumers must each process the
  same event.
- `event_id` is `text`, not `uuid`: an inbox also accepts events from partners and
  other producers, and §7 only requires an id unique enough to deduplicate.
- `tenant_id` records the trusted tenant context rather than letting it be inferred
  from payload data (§12).
- No foreign key to `outbox_event`: the event may not have originated in this
  database.

No table was dropped and no status vocabulary changed. `status = 'FAILED'` is
treated as §32's "DLQ or equivalent failure store"; no separate DLQ table was
created.

## v1.2.0-draft — 2026-10-19

Completed the idempotency key scope and record lifecycle (ticket B14a;
`docs/06-API/05-Idempotency.md` §7, §10, §12, §13, §16, §20, §21).

Changed:

- The `idempotency_record` uniqueness boundary is now the documented four-part
  tuple `(tenant_id, scope, operation, idempotency_key)` rather than
  `(tenant_id, scope, idempotency_key)`. The `operation` component was missing, so
  the same key used for two different operations against one client collided.
  `scope` carries the client/application component, as in 0001.

Added:

- `idempotency_record.operation` (required; a sentinel `unspecified` fills
  pre-existing rows and the default is then dropped, so every new write must name
  a real operation).
- `idempotency_record.status` (`IN_PROGRESS` / `COMPLETED` / `UNKNOWN`).
  Pre-existing rows with a `request_id` are inferred `COMPLETED`; those without
  stay `IN_PROGRESS` rather than being guessed at.
- `idempotency_record.expires_at` (§20 retention). Nullable because a pre-existing
  row has no known window; the store requires one for every row it writes.

No failure statuses were added. Because the claim and the business state are
written in one transaction (§32), a failed attempt rolls back and leaves no record
at all, so there is nothing to replay and a retry is a fresh claim (§15 permits
controlled retry). Only the genuinely ambiguous §16 case must survive a rollback.

## v1.1.0-draft — 2026-10-19

Corrected the operational status vocabularies and added durable workflow state
(ticket B13b; fixes issue #19).

Changed:

- `operational_request.status` now carries the **approval** status only
  (`PENDING_APPROVAL` / `APPROVED` / `REJECTED` / `CANCELLED`). It no longer
  conflates approval with execution.
- `operation.status` is now
  `PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED` / `CANCELLED` / `UNKNOWN`:
  it gains `RUNNING` and `CANCELLED` and drops the invented `EXECUTING`.

Added:

- `operational_request.outcome_status`
  (`NOT_ATTEMPTED` / `PENDING` / `SUCCEEDED` / `FAILED` / `UNKNOWN`), separate
  from the workflow status because approval "does not assert that the Fineract
  write has already succeeded".
- `operational_request.evidence_reference`, `resolved_at`.
- `operational_request.version` (optimistic lock), `branch_reference`,
  `assignee_subject`, `sla_due_at`, `decided_at`, `decided_by`, `decision_note`.

Not added, although issue #19 listed them: `operation_id` (derivable from
`operation.request_id`, and storing both ways would create a circular foreign key)
and `external_reference` on the request (`operation.external_reference` already
holds the CBA-side identifier; a second, differently-sourced column would be
ambiguous).

## v1.0.0-draft — 2026-09-25

Initial comprehensive TOVARYN database documentation layer established.

### Database Architecture

Added:

- Logical domain ownership
- physical deployment options
- Core Banking database boundary
- cross-domain write restrictions
- transactional database roles
- object storage
- search
- cache
- audit storage
- analytical storage
- backup and replication principles

### Data Ownership Model

Defined authoritative ownership for:

- Core Banking financial data
- CRM
- Workflow
- Case Management
- BaaS
- IAM
- Digital Identity
- ECM
- Notification
- Reconciliation
- Treasury
- Card Services
- Product Factory
- Pricing & Billing
- Platform Administration
- Audit
- Search
- Reporting
- Data Platform
- AI
- Command Center
- Scheduler

### Logical Data Model

Established conceptual entities for:

- Tenant
- User
- Service Identity
- Customer references
- Account references
- transaction references
- operational requests
- workflow
- case management
- CRM
- ECM
- BaaS
- integration
- notifications
- reconciliation
- treasury
- risk
- products
- pricing/billing
- configuration
- audit
- search
- reporting
- scheduler
- AI
- async operations
- idempotency
- outbox/inbox processing

### Naming Conventions

Defined conventions for:

- Tables
- columns
- identifiers
- timestamps
- money
- status
- constraints
- indexes
- migrations
- schemas
- audit/history structures

### Identifier Strategy

Defined separation between:

- Internal technical IDs
- external IDs
- business references
- partner references
- request IDs
- correlation IDs
- event IDs
- webhook delivery IDs
- idempotency keys

### Multi-Tenant Data Model

Added design for:

- Shared-row tenancy
- schema-per-tenant
- database-per-tenant
- dedicated deployment
- tenant routing
- tenant-aware uniqueness
- search/cache/event isolation
- tenant migration
- privileged cross-tenant administration

### Migration Strategy

Added:

- Versioned migrations
- immutable applied migrations
- expand-and-contract
- rolling-deployment compatibility
- backfill jobs
- destructive migration review
- rollback vs forward recovery
- tenant migration orchestration
- production migration evidence

### Indexing & Query Strategy

Added:

- Query-driven indexing
- tenant-aware indexes
- keyset pagination
- bounded queries
- N+1 prevention
- read-replica consistency considerations
- slow query observability
- high-volume query testing

### Retention & Archival

Added:

- Data-category retention
- archival
- holds
- deletion models
- derived-system deletion
- tenant offboarding
- backup retention distinction
- policy governance

### Backup & Recovery

Added:

- RPO/RTO model
- point-in-time recovery
- encrypted backup
- immutable backup considerations
- restore testing
- external-system reconciliation
- idempotency/outbox recovery
- disaster recovery runbooks

### Audit Data Model

Added:

- Audit events
- actors
- resources
- before/after state
- approval references
- privileged-access evidence
- append-oriented history
- audit indexing
- evidence packages
- integrity controls

### Reference Data Model

Added:

- Reference datasets
- stable codes
- versions
- localization
- hierarchy
- effective dating
- approval
- external/CBA mappings
- retirement instead of destructive deletion

### Data Classification

Established baseline:

```text
PUBLIC
INTERNAL
CONFIDENTIAL
RESTRICTED
```

Added classification guidance for:

- Personal data
- financial data
- card data
- authentication information
- logs
- audit
- search
- analytics
- AI
- backups
- documents
- exports

### Schema Governance

Added governance for:

- Ownership
- lifecycle
- table/column review
- data types
- constraints
- tenancy
- indexes
- JSON
- sensitive fields
- migrations
- ORM behavior
- schema review
- deprecation
- access permissions
- ADR requirements

---

## Key Database Decisions Established

1. The Core Banking Application remains authoritative for financial domains it owns.
2. TOVARYN does not use direct CBA table access as its normal integration model.
3. Physical database sharing does not imply shared domain ownership.
4. Cross-domain direct writes are prohibited.
5. Search, cache, analytics, and AI stores are not authoritative operational stores.
6. Every material data concept requires an authoritative owner.
7. Internal and external identifiers remain distinct.
8. Tenant ownership must be structurally represented.
9. Production schema changes are versioned.
10. High-volume operational APIs use bounded indexed queries.
11. Retention periods come from applicable policy rather than invented universal durations.
12. Replication is not a backup.
13. Restore testing is required to prove recovery capability.
14. Audit data is distinct from application logs.
15. Reference data has business lifecycle and governance.
16. Sensitive data classification affects storage, access, logging, export, and retention.
17. Production ORM auto-synchronization is not an approved schema-management strategy.
18. Significant database architecture decisions require ADRs.

---

## Database Layer Status

The `docs/07-Database/` layer is now structurally complete:

```text
docs/07-Database/
├── README.md
├── 01-Database_Architecture.md
├── 02-Data_Ownership_Model.md
├── 03-Logical_Data_Model.md
├── 04-Naming_Conventions.md
├── 05-Primary_Key_and_Identifier_Strategy.md
├── 06-Multi_Tenant_Data_Model.md
├── 07-Migration_Strategy.md
├── 08-Indexing_and_Query_Strategy.md
├── 09-Data_Retention_and_Archival.md
├── 10-Backup_and_Recovery.md
├── 11-Audit_Data_Model.md
├── 12-Reference_Data_Model.md
├── 13-Data_Classification.md
├── 14-Schema_Governance.md
└── CHANGELOG.md
```

---

## Next Documentation Layer

The next documentation section is:

```text
docs/
└── 08-UX/
    ├── README.md
    ├── 01-UX_Principles.md
    ├── 02-Information_Architecture.md
    ├── 03-Navigation_Standards.md
    ├── 04-Design_System.md
    ├── 05-Forms_and_Data_Entry.md
    ├── 06-Tables_and_Data_Grids.md
    ├── 07-Workflow_and_Approval_UX.md
    ├── 08-Error_and_Status_UX.md
    ├── 09-Accessibility.md
    ├── 10-Responsive_Design.md
    ├── 11-Staff_Portal_UX.md
    ├── 12-Partner_Portal_UX.md
    ├── 13-Digital_Channel_UX.md
    └── CHANGELOG.md
```
