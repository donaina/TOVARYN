# Migrations

TOVARYN-owned schema only. No CBA ledger tables belong here: the core banking
application remains authoritative for ledger, balances, deposits, loans and GL
(`docs/04-Architecture/01-System_Context.md` §7.1). CBA-side values appear only as
non-authoritative external references, never as copied authoritative state.

## Rules

- Files are applied in filename order. Use a zero-padded numeric prefix:
  `0001_init.sql`, `0002_….sql`.
- A file that has been applied is **immutable**. Editing an applied migration
  fails the runner on a checksum mismatch (see
  `docs/07-Database/07-Migration_Strategy.md` §6). Add a new migration instead.
- Every migration is applied inside a single transaction, then recorded in
  `schema_migrations` (version, name, checksum, applied_at).
- Do not use PostgreSQL enum types; use constrained `text` (§17).
- A migration that changes a constrained vocabulary must **drop the old
  constraint before migrating rows**, then add the new one. Doing it in the other
  order works on an empty database and fails on a populated one — see the note
  under "Test database" below.
- Follow §13 (required columns) and §18 (constraints are introduced only once the
  existing data already satisfies them).

## Test database (disposable)

The test database is a loopback-only container with its data on `tmpfs`
(`infra/compose/docker-compose.test.yml`). Credentials are synthetic test values.

```bash
npm run db:up       # start the disposable test PostgreSQL
npm run db:migrate  # apply pending migrations
npm run db:reset    # drop the schema and re-apply everything
npm run db:verify   # reset, then assert the expected tables exist
npm run db:down     # stop and delete the container
```

`npm run db:verify` is the B06 acceptance check: it proves the schema rebuilds
from an empty database.

**It does not prove a migration is correct on a database that already has rows.**
`db:verify` resets and rebuilds from empty, so a data-migration statement runs
over zero rows and any ordering mistake is invisible. `0002` had exactly that
bug. Use `npm run test:db` to cover the real upgrade path:

```bash
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' npm run test:db
```

That applies `0001`, seeds legacy rows, then applies the remaining migrations and
asserts the result. It requires a real PostgreSQL (a compare-and-swap cannot be
faked) and creates its own scratch databases, so it is deliberately **not** part
of `npm test`. It exits non-zero when `DATABASE_URL` is unset rather than
reporting a vacuous pass.

### Using an existing PostgreSQL instead

Set `DATABASE_URL` to run the same migrations through a local `psql` — no
container required. This is also the path to use when the container engine is
unavailable:

```bash
DATABASE_URL="postgresql://user@127.0.0.1:5432/tovaryn_test" npm run db:verify
```

In this mode `db:up`/`db:down` do nothing, and `db:reset`/`db:verify` refuse to
drop the schema unless the target database name ends in `_test`. Override that
guard deliberately, and only against a disposable database, with
`TOVARYN_ALLOW_DESTRUCTIVE_DB=1`.

## Scope of this baseline

This baseline covers the **CBA-independent** tables only (ticket B05a/B06):
`tenant`, `staff_user`, `case_record`, `workflow_instance`, `workflow_task`,
`workflow_approval`, `operational_request`, `operation`, `idempotency_record`,
`outbox_event`, `processed_event`, `audit_event`, `profile_config`.

Migrations after the baseline:

- `0002_request_status_alignment.sql` — separates the request's approval status
  from its execution outcome and aligns both vocabularies (and `operation.status`)
  with the MVP OpenAPI contract. Fixes issue #19, where `0001` disagreed with the
  contract.
- `0003_request_workflow_locking.sql` — the durable request/approval workflow
  state: the `version` optimistic lock plus the fields the state machine needs
  (ticket B13b).
- `0004_idempotency_scope.sql` — completes the idempotency key scope to the
  documented four-part tuple `(tenant, scope, operation, key)`, and adds the
  record lifecycle `status` and retention `expires_at` (ticket B14a).
- `0005_outbox_envelope_and_inbox.sql` — completes the `outbox_event` envelope
  metadata the event standards require (`event_version`, `occurred_at`, `producer`,
  `correlation_id`, `causation_id`) plus the §33 failure metadata, adds the lease
  and failure partial indexes, and creates the `processed_event` consumer inbox
  (ticket B14b).
- `0006_audit_event.sql` — append-only audit evidence: tenant/platform scope,
  actor, action, outcome, primary resource, before/after state, metadata, the
  documented search indexes, and triggers that reject `UPDATE`, `DELETE` and
  `TRUNCATE` (ticket B12).
- `0007_case_lifecycle.sql` — completes the MVP case: the PRD lifecycle
  vocabulary (replacing `OPEN`/`PENDING`/`CLOSED` on existing rows), `priority`,
  `assignee_subject`, `customer_reference`, `resolution_note`, `sla_due_at`,
  `resolved_at`, `updated_at`, the `version` optimistic lock, and queue indexes
  (ticket B25a).
- `0008_idempotency_response_reference.sql` — adds the §10 generic
  `response_reference`, because B25a is the first keyed operation that produces a
  case rather than an operational request (which `request_id` is FK-bound to).
- `0009_case_annotations.sql` — internal case comments (`visibility = INTERNAL`
  in the MVP) and append-only evidence references to the Enterprise Document
  platform, with a per-case document uniqueness rule and `UPDATE`/`DELETE`/
  `TRUNCATE` guards on both tables (ticket B25b). TOVARYN stores no document
  bytes.
- `0010_notification_core.sql` — governed notification templates and versions,
  tenant-scoped notification requests with a pinned template version, immutable
  delivery attempts, and separate provider receipts so acceptance is not
  delivery (BANKOS-NOT-171). Seeds five reference templates for the email
  sandbox; D16 remains open, so the wording is not institution-approved. Template
  content is immutable and history rows reject `UPDATE`/`DELETE`/`TRUNCATE`
  (ticket B27a).
- `0011_retention_policy_and_hold.sql` — per-category retention policy with
  required active/archive durations, an explicit disabled-by-default `enabled`
  flag and optimistic versions; immutable `retention_policy_version` history; and
  `retention_hold` with optional resource and half-open record-time scope. Seeds
  nothing, adds no deletion path and leaves the `audit_event` append-only
  triggers unchanged (ticket B12.2a). B12.2b owns deletion/archival and still
  waits for the operator-role design and D15.

- `0019_document.sql` — document types, documents, versions and links, and an
  optional exact version on case evidence (W4.1). Holds no file contents. Seeds no
  types. The database refuses deletion, replacing a stored file, skipping a state,
  and an uploader checking their own file.

- `0020_document_scan.sql` — a document version cannot become available, quarantined or
  refused without its recorded scan result, and a result cannot be changed (W4.2).

- `0021_document_open.sql` — indexes for listing documents and for finding the evidence that
  uses one (W4.3).

- `0022_case_visibility.sql` — each institution's branches and case types, both created
  empty and never deleted from; branch, kind and restricted on a case; and why an internal
  comment was written (W5.1). Existing cases have no branch and are not restricted.

- `0023_case_teams.sql` — teams and their members, created empty and never deleted from; the
  team and latest escalation of a case; where each case type escalates to; and indexes for
  the case list, a team's list and deadline order (W5.2). Existing cases have no team.

- `0024_case_deadlines_tasks_links.sql` — each case type's deadline, warning and pause, with no
  period supplied; a case's first deadline, which cannot change; and tasks and linked records,
  which are finished or removed but never deleted (W5.3).

- `0025_case_complaints_closing.sql` — complaints, contact with the customer and the institution's
  code lists, all created empty; each case type's closing rules; and who resolved a case, when
  first, and how often it was reopened (W5.4). Existing cases gain no rule.

- `0026_crm_notes.sql` — TOVARYN's record of a customer, notes about them, and the institution's
  note categories, all created empty and never deleted from (W5, CRM step 1).
- `0027_crm_relationship_manager.sql` — who looks after a customer, who did before, and a dated copy
  of the customer's name (W5, CRM step 2).
- `0028_crm_contacts_timeline.sql` — contacts, planned contacts and the list of contact methods, all
  created empty and never deleted from; and an index on requests by customer (W5, CRM step 3).

`external_links` and CBA-owned field mapping are deliberately **absent** — they are
CBA-derived (B05b) and wait for the B03 contract probes. See
`docs/09-Implementation/22-CBA_Independent_Build_Sequence.md`.
