---
id: BOS-IMPL-CHANGELOG-001
title: Implementation Documentation Changelog
version: 1.25.0
status: Active
owner: Engineering Architecture
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-12-13
---

# TOVARYN Implementation Documentation Changelog

This changelog records material changes to:

```text id="implchange1"
docs/09-Implementation/
```

---

# Versioning

The Implementation documentation follows the TOVARYN documentation versioning model.

Conceptually:

```text id="implchange2"
MAJOR.MINOR.PATCH
```

Where:

- **MAJOR** — materially incompatible implementation-policy change.
- **MINOR** — new implementation guidance or capability.
- **PATCH** — clarification/correction without material semantic change.

Individual documents retain their own version metadata.

---

# 1.0.0 — 2026-09-25

## Status

Initial implementation specification baseline.

---

## Added

### Implementation Overview

Established the Implementation documentation layer connecting:

```text id="implchange3"
Product
→ Architecture
→ Engineering Standards
→ API / Database / UX
→ Implementation
→ Testing
→ Operations
```

---

### Environment Strategy

Defined environment principles covering:

- Development
- testing/integration
- staging
- production
- environment isolation
- production-data handling
- credentials
- configuration
- infrastructure boundaries

---

### Infrastructure Baseline

Added requirements covering:

- Compute
- network segmentation
- private data infrastructure
- containers/runtime
- databases
- caches
- brokers
- object storage
- secret management
- TLS
- health checks
- capacity
- backup
- recovery

Established that databases, caches, brokers, and management interfaces shall not be unnecessarily internet-exposed.

---

### Service Implementation Guide

Added implementation standards for:

- Service ownership
- domain boundaries
- API handling
- authorization
- tenant context
- state machines
- exact financial semantics
- transactions
- idempotency
- external calls
- retries
- unknown outcomes
- outbox/inbox
- cache
- queues
- telemetry
- graceful shutdown

---

### Frontend Implementation Guide

Added frontend implementation requirements covering:

- Feature architecture
- design-system adoption
- routing
- authentication
- API clients
- state management
- forms
- tables
- financial submission behavior
- accessibility
- responsive design
- security
- telemetry
- testing
- deployment

Established that TOVARYN frontends are not authorization or financial-authority boundaries.

---

### Database Implementation Guide

Added database implementation requirements covering:

- Domain ownership
- schemas
- identifiers
- money
- timestamps
- transactions
- concurrency
- idempotency persistence
- outbox/inbox
- migrations
- indexing
- tenancy
- encryption
- retention
- backup
- production access

---

### Integration Implementation Guide

Added integration requirements covering:

- Enterprise Integration Hub
- adapter pattern
- canonical models
- CBA adapters
- provider isolation
- authentication
- timeout
- retry
- circuit breaking
- status enquiry
- financial unknown outcomes
- queue durability
- webhook processing
- reconciliation
- integration simulation
- operational monitoring

Established:

> No blind retry of ambiguous financial operations.

---

### Security Implementation Guide

Added implementation requirements covering:

- Threat modeling
- authentication
- MFA
- authorization
- object-level access
- tenant isolation
- input validation
- secrets
- encryption
- secure logging
- administrative access
- API security
- dependency security
- CI/CD security
- network/data infrastructure
- AI security

---

### Observability Implementation Guide

Added requirements covering:

- Structured logs
- metrics
- distributed traces
- health
- correlation
- business operation IDs
- integration monitoring
- queue monitoring
- dashboards
- alerts
- SLI/SLO model
- security telemetry
- deployment correlation
- data freshness
- frontend observability

Established `UNKNOWN_OUTCOME` as an independently observable financial state.

---

### CI/CD Implementation Guide

Added delivery requirements covering:

- Protected source control
- reproducible builds
- immutable artifacts
- build-once/promote
- artifact registries
- security scanning
- API/event compatibility
- migration validation
- deployment promotion
- feature flags
- rollback
- emergency release
- supply-chain traceability

---

### Testing and Release Gates

Added risk-based testing and production gates covering:

- Unit
- component
- API
- contract
- integration
- E2E
- database migration
- security
- performance
- resilience
- accessibility
- observability
- operational readiness

Established explicit testing requirements for:

```text id="implchange4"
Duplicate Financial Request
Timeout Before Processing
Timeout After Processing
Unknown Outcome
Status Enquiry
Reconciliation
```

---

### Deployment and Rollback Guide

Added deployment guidance covering:

- Rolling
- blue/green
- canary
- frontend compatibility
- workers
- schedulers
- database migrations
- configuration
- secret rotation
- feature flags
- post-deployment verification
- rollback
- roll-forward
- financial correction
- emergency changes

Established that software rollback must not be treated as reversal of completed financial transactions.

---

### Implementation Checklists

Added implementation checklists for:

- Feature readiness
- service creation
- APIs
- financial operations
- CBA integrations
- external integrations
- events
- databases
- migrations
- tenancy
- IAM
- secrets
- frontend
- forms
- tables
- workflows
- accessibility
- security
- observability
- infrastructure
- CI
- production readiness
- deployment
- financial release
- rollback
- Definition of Done

---

# Implementation Documentation Structure

The baseline implementation layer now consists of:

```text id="implchange5"
docs/
└── 09-Implementation/
    ├── README.md
    ├── 01-Environment_Strategy.md
    ├── 02-Infrastructure_Baseline.md
    ├── 03-Service_Implementation_Guide.md
    ├── 04-Frontend_Implementation_Guide.md
    ├── 05-Database_Implementation_Guide.md
    ├── 06-Integration_Implementation_Guide.md
    ├── 07-Security_Implementation_Guide.md
    ├── 08-Observability_Implementation_Guide.md
    ├── 09-CI_CD_Implementation_Guide.md
    ├── 10-Testing_and_Release_Gates.md
    ├── 11-Deployment_and_Rollback.md
    ├── 12-Implementation_Checklists.md
    └── CHANGELOG.md
```

---

# Cross-Layer Relationships

The Implementation layer depends on:

```text id="implchange6"
01-Executive
02-Product
03-Modules
04-Architecture
05-Engineering
06-API
07-Database
08-UX
```

and provides the implementation baseline consumed by:

```text id="implchange7"
09-Implementation
        ↓
10-Operations
```

---

# Key Implementation Decisions Established

The initial baseline establishes:

1. TOVARYN does not replace the CBA as financial System of Record.
2. channels do not directly access the CBA.
3. provider-specific behavior is isolated through adapters.
4. domain ownership remains explicit even with shared physical infrastructure.
5. server-side authorization is mandatory.
6. tenant boundaries are security boundaries.
7. exact money and explicit time/business-date semantics are mandatory.
8. duplicate-sensitive operations require idempotency.
9. financial timeouts can result in `UNKNOWN_OUTCOME`.
10. ambiguous financial operations must not be blindly retried.
11. reconciliation is part of financial reliability.
12. caches are not authoritative business stores.
13. durable financial queues require explicit persistence guarantees.
14. schema changes use controlled migrations.
15. secrets are externalized.
16. production data infrastructure is private by default.
17. critical services are observable.
18. immutable artifacts are promoted through controlled pipelines.
19. testing depth is risk-based.
20. application rollback does not imply financial or database reversal.

---

# Deferred Decisions

The following remain governed by ADRs or later implementation decisions:

- Primary transactional database product.
- default multi-tenancy isolation model.
- initial production deployment topology.
- event broker technology.
- cache technology and topology.
- API gateway product.
- identity provider.
- secret-management implementation.
- document/object storage provider.
- search technology.
- observability technology stack.
- CI/CD platform.
- container orchestration platform.
- AI gateway/platform.

Their absence from this changelog is intentional and shall not be filled with assumed technology choices.

---

# Future Changelog Entries

Future entries should document:

```text id="implchange8"
Added
Changed
Deprecated
Removed
Fixed
Security
```

as applicable.

---

# Governance

Changes to implementation standards shall be reviewed by the relevant owners.

Material architectural changes shall reference an ADR.

Security-sensitive changes shall include Security Engineering review where required.

---

# Baseline Status

With Version `1.0.0`, the TOVARYN **Implementation Documentation Layer** has a complete initial specification baseline.

It is now ready to serve as the bridge between the architecture/engineering specifications and production operations documentation.

## 1.1.0 — 2026-09-28

Added B00–B38 engineering backlog and gates for the expanded reference release and post-release work.

## 1.2.0 — 2026-09-29

Added IDE build handoff with phase prompts, readiness matrix, security and quality gates.

## 1.3.0 — 2026-09-29

Added W0–W15 full platform build program, 32-module engineering catalog, required per-module contract pack and decision register.

## 1.4.0 — 2026-09-29

Added explicit issue-linked GitHub PR workflow and templates for feature/fix tracking and stage gates.

## 1.5.0 — 2026-10-21

Recorded ticket B27a in the CBA-independent build sequence: the notification core
is implemented as a sandbox (governed templates, tenant-scoped intent, dispatch,
bounded retries, append-only attempts and separate receipts). B27b is the next
slice for business-event triggers, known-vs-provisional timing and worker wiring.
Production channels, consent, provisional customer wording and provider selection
remain decision register D16.

## 1.6.0 — 2026-10-21

Recorded **B27b.1** in the CBA-independent build sequence: the notification
worker loop, strict configuration, graceful shutdown and one-shot smoke mode are
implemented and locally verified. **B27b.2** (business-event triggers and
known-vs-provisional timing) remains blocked because the request workflow emits
no command/outbox event, no operation lifecycle exists, and recipient/consent
policy is D16. The split prevents a worker loop from being mistaken for trigger
delivery.

## 1.7.0 — 2026-10-21

Recorded **B28a** in the CBA-independent build sequence: a read-only notification
worker backlog/failure snapshot with optional threshold exits. It is the
buildable B28 subset and does not claim dashboards, alert routing,
unknown-outcome, auth-denial or Fineract health metrics. Full B28 remains blocked
on B17/B26 and a CBA health source.

## 1.25.0 — 2026-12-13

Made the D15 retention proposal country-neutral (issue #159). TOVARYN defines
record categories, start events and safety rules; each institution's approved
country profile supplies the periods. Nigeria is now an unapproved worked example.
Recorded that the policy table cannot yet hold a profile and that no record
carries a country. D15 stays Open and B12.2b (#34) stays blocked.

## 1.24.0 — 2026-12-13

Added a draft retention proposal for decision D15 (issue #157) for the
institution's DPO, compliance and security owners. No period is approved, seeded
or enforced; D15 stays Open and B12.2b (#34) stays blocked. Recorded that the
`recorded_at` clock cannot see when a customer relationship ended, which blocks
deletion of customer-linked audit events.

## 1.23.0 — 2026-11-18

Implemented **#71**: read-only operation status route (`GET /api/v1/operations/{operationId}`).
Added `GET /api/v1/operations/{operationId}` protected by `operation.view` capability and
scoped to caller's tenant context. Validates UUID format (400 `BANKOS_VALIDATION_ERROR` with
`invalid_format`), enforces tenant isolation on PostgreSQL queries, and projects the wire
OpenAPI `Operation` schema (`id`, `status`, `created_at`, `updated_at`, `request_id`, and
optional `external_reference`). Added 9 route boundary unit tests, 1 OpenAPI contract test,
and 4 database integration tests.

## 1.22.0 — 2026-11-18

Implemented **B04a.5** (issue #69): idempotent phone-change request creation command route.
Added `POST /api/v1/customers/{customerId}/phone-change-requests` protected by
`request.create` permission, scoped to tenant and branch. Validates `new_phone`
(5–32 chars), non-blank `reason_code` and `evidence_reference`, rejecting extra body
properties (400 `BANKOS_INVALID_INPUT`). Requires `Idempotency-Key` header with operation
`request.create` via `withIdempotency` atomic claim. Persists new `operational_request` row
(`PENDING_APPROVAL`, `version: 0`, maker recorded), `request.created` audit event,
`workflow.instance.created` outbox event, and idempotency completion record in a single
transaction. Returns `201 Created` with `PhoneChangeRequestReceipt`. Side-effect-free replay
with identical key returns cached receipt; mismatched payload returns 409
`BANKOS_IDEMPOTENCY_KEY_REUSED`. Approval route remains unmounted; approval needs B15.

## 1.21.0 — 2026-11-18

Implemented **B04a.4** (issue #67): idempotent request rejection command route.
Added `POST /api/v1/phone-change-requests/{requestId}/reject` protected by
`workflow.approve` permission, scoped to tenant and branch. Enforces maker-checker
separation (maker self-rejection is denied with 409
`BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN`). Enforces `expected_version` (integer >= 0)
and non-blank `decision_note` (1–1000 characters), rejecting extra body properties
(400 `BANKOS_INVALID_INPUT`). Requires `Idempotency-Key` header with operation
`request.reject` via `withIdempotency` atomic claim. Persists state update
(`REJECTED`), `request.rejected` audit event, `workflow.instance.rejected` outbox
event, and idempotency completion record in a single transaction. Returns `200 OK`
with `PhoneChangeRejectionReceipt`. Side-effect-free replay with identical key
returns cached receipt; mismatched payload returns 409
`BANKOS_IDEMPOTENCY_KEY_REUSED`. Approval and request-creation routes remain
unmounted; approval needs B15.

## 1.20.0 — 2026-11-18

Completed concrete adapter injection and health observation for the CBA-agnostic
boundary (issue #6). Added `loadCbaAdapter` dynamic loader in `@tovaryn/contracts`
to load `@tovaryn/adapter-<id>` at runtime without static dependency. Added
concrete `createAdapter` factory in `packages/adapter-fineract` declaring
`FINERACT_DESCRIPTOR` (customer search/read, account list, phone change) and
observing dependency health via connection validation and lightweight probe.
Wired `cbaAdapter` injection into `createApp({ cbaAdapter })` in `apps/api`,
exposing adapter health via `/health/ready` (503 when down or unconfigured, 200
when ready) without leaking any vendor name into neutral contracts or API
surfaces. Added contract and integration tests covering adapter validation,
dynamic loading, and API readiness checks.

## 1.19.0 — 2026-11-14

Implemented **B04a.3** (issue #64): request assignment command route.
Added `POST /api/v1/phone-change-requests/{requestId}/assign` protected by
`request.assign` and scoped by tenant and branch. Enforces `expected_version`
and an `Idempotency-Key` header with operation `request.assign`. Persists the
state update, `request.assigned` audit event, `workflow.instance.assigned` outbox
event and idempotency completion record in one transaction. Status remains
`PENDING_APPROVAL`. Added OpenAPI schemas `PhoneChangeAssignment` and
`PhoneChangeAssignmentReceipt`. Approval, rejection and request-creation routes
remain unmounted; rejection still needs product review and approval needs B15.

## 1.18.0 — 2026-10-23

Corrected the B12.2a retention clock (B12.2a.1, issue #62). The read-only status
cutoff and time-scoped legal-hold predicate now use database-controlled
`recorded_at`, not the producer-supplied `occurred_at`; a backdated event can no
longer appear immediately due. Added
`0012_audit_recorded_time_index.sql` with `(tenant_id, recorded_at, id)`, changed
the pure `holdCovers` helper to take `recordedAt`, and added regression tests for
both backdated and late-ingested events. Updated the audit/retention docs,
runbook and ADR-0013 status notes without accepting the ADR. No deletion path,
role grant or duration is added.

## 1.17.0 — 2026-10-23

Added the B12.2b deletion/archival design package without implementing deletion.
The package comprises proposed ADR-0013 and
`23-Audit_Retention_Deletion_Design.md`. It compares row-level controlled
deletion with partition drop, defines the proposed retention/app/owner role
boundary, `retention_run` evidence, batch and hold semantics, failure and restore
behavior, and the disabled-by-default gates. It records that deletion must use
`recorded_at`, not the producer-supplied `occurred_at`, so B12.2a.1 is a required
correction before any deletion path. D15 remains open; no duration, migration,
function or job is added. Also recorded the B12.2a merge and refreshed the D15
note and ADR index.

## 1.16.0 — 2026-10-23

Implemented B12.2a, the non-destructive half of audit retention. Added
`retention_policy`, immutable `retention_policy_version` rows and
`retention_hold`, with required active/archive durations, no seeded values,
disabled-by-default policies, optimistic policy versions and audited policy/hold
changes. Added a read-only eligibility store and
`npm run retention:audit:status -- --tenant <uuid>` that opens a `READ ONLY`
transaction, reports due/held/eligible counts and active holds, and returns no
audit payload or actor identity. Added `ops/runbooks/audit-retention.md`. No
deletion or archival path exists; the append-only audit triggers are unchanged.
B12.2b remains blocked on the operator-role/partition design and **D15**. Also
recorded the B04a.2 merge and corrected the stale B13c/B27b.2 "HTTP command path
absent" wording.

## 1.15.0 — 2026-10-22

Implemented B04a.2, the reviewed maker withdrawal command. Added
`POST /api/v1/phone-change-requests/{requestId}/withdraw` with authentication but
no static permission, tenant/branch/maker enforcement in the domain, required
`expected_version` and `Idempotency-Key`, normalized body validation, and a
`200 CANCELLED` receipt. The state change, `request.withdrawn` audit event,
`workflow.instance.withdrawn` outbox event and completed idempotency record commit
in one transaction. Same-key replay returns the terminal state without a second
effect; a failed command rolls the claim back. Added API boundary and PostgreSQL
tests for denial, stale version, terminal state, replay, payload conflict, retry
and concurrent same-key submission. Approval, rejection and creation routes
remain unmounted. No CBA call, operation lifecycle or notification trigger was
added.

## 1.14.0 — 2026-10-22

Implemented B04a.1, the read-only half of the request/approval contract. Added
`GET /api/v1/operational-requests/{requestId}` and
`GET /api/v1/tenants/{tenantId}/operational-requests` with `request.view`,
tenant isolation, bounded oldest-first cursor pagination, status/request-type/
assignee filters and explicit response projections. The detail route adds the
latest operation's id and external reference; the queue excludes customer,
account, operation and evidence fields. Approval, rejection, withdrawal and
creation routes remain unmounted. The detail schema's missing `version` field is
recorded as an open contract note rather than invented in the response. No CBA
call, operation lifecycle or notification trigger was added.

## 1.13.0 — 2026-10-22

Restored the release-manifest governance artifact and created the missing
`docs/11-Build-Packs/` home. Added `npm run manifest:release`, which writes the
manifest from `git ls-files`, sorts paths, hashes each tracked file with SHA-256,
excludes the manifest itself and refuses secret-like filenames. Added a test that
fails on missing/extra paths, wrong checksums, duplicates or version drift.
Regenerated the manifest at version `0.14.0-draft` with 346 tracked files.
Created the build-pack index with the required layout and an explicit statement
that no module pack is approved. No release gate was claimed.

## 1.12.0 — 2026-10-22

Remediated issue #5 by upgrading the placeholder web app to Next.js 16.4.2 and
React 19.3.1 (with matching React types). `npm audit --audit-level=high` now
reports 0 vulnerabilities. Added `apps/web/next.config.ts` with
`agentRules: false` so Next 16 does not generate a second framework-specific
`AGENTS.md` inside the app. No TOVARYN product behaviour changed; the build and a
loopback smoke request both pass.

## 1.11.0 — 2026-10-22

Added the neutral `probe:cba` entry point for issue #6. The runner loads
`@tovaryn/adapter-<id>/probe`, validates the adapter id and metadata-only result
shape, and prints JSON. All Fineract probe configuration, paths, headers and
response handling moved into `packages/adapter-fineract/src/probe.ts`.
`npm run probe:fineract` remains a deprecated alias. No CBA was contacted and no
operation semantics were added.

## 1.10.0 — 2026-10-22

Recorded the first bounded slice of issue #6: a vendor-neutral `CbaAdapter`
seam and capability manifest in `@tovaryn/contracts`, removal of the business
app's direct adapter dependency, neutral OpenAPI wording, and a contract guard
against vendor-name leakage or direct adapter imports. The concrete adapter
runtime, neutral probe entry point and any operation method shapes remain
follow-ups; no CBA semantics were invented.

## 1.9.0 — 2026-10-22

Recorded **B04a** in the CBA-independent build sequence: the request contract now
contains rejection, a tenant-scoped request/approval queue, optimistic-lock
`expected_version`/`request_version`, and an explicit `request.assign`
capability. No request/approval/rejection/queue route is mounted. Product and
integration review of the contract remains required before implementation.

## 1.8.0 — 2026-10-21

Recorded **B13c** in the CBA-independent build sequence: the durable request
workflow now writes an append-only audit event and a transactional outbox event
in the same transaction as each `assign`, `approve`, `reject` or `withdraw`. A
failed evidence write rolls the transition back. The missing HTTP command path,
the operation lifecycle (B15) and **D16** recipient/consent policy still block
B27b.2; the producer gap no longer does.
