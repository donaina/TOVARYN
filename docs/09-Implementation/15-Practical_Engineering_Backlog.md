---
id: BOS-IMPL-BACKLOG-001
title: TOVARYN Practical Engineering Backlog
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-28
---

# Practical Engineering Backlog

This is the build order from the current **documentation-only** repository to an expanded synthetic-data reference MVP on the Oracle VPS. Ticket IDs are stable planning handles. Estimates are relative effort (`S` up to 2 engineering days, `M` 3–5, `L` 1–2 weeks for one experienced engineer), **not calendar commitments**. Dependencies are gates, and acceptance evidence is required before a ticket is done. Scope follows [expanded reference MVP](../02-Product/08-Expanded_Reference_MVP.md); the full platform [roadmap](../02-Product/04-Product_Roadmap.md) continues afterward.

## Build constraints

- One institution-neutral TOVARYN TypeScript API and worker, Next.js staff web, PostgreSQL outbox, Keycloak OIDC, Caddy and Fineract adapter; test-only Compose on Oracle A1 Ubuntu per [deployment plan](14-Oracle_VPS_Deployment_Plan.md). No ledger or TOVARYN-owned balances.
- Use a monorepo with `apps/api`, `apps/worker`, `apps/web`, `packages/contracts`, `packages/domain`, `packages/adapter-fineract`, `infra/compose`, `infra/caddy`, `infra/keycloak`, `db/migrations`, `tests/contract`, `tests/e2e`, `ops/runbooks`. Exact package tooling can be chosen in B01 and pinned.
- Each change includes relevant contract, migration, permission, audit, failure and observability work. Never expose Fineract, Keycloak admin or database ports publicly on the VPS.
- Tickets B00–B33 below constitute the reference release. B34–B38 describe the next platform work; they are not prerequisites for the synthetic test release.

## Gate 0 — establish evidence and repository (S0)

| ID | Size | Depends | Deliverable and completion evidence |
|---|---:|---|---|
| B00 | M | — | Inventory actual VPS architecture, cores, RAM, storage, ports, DNS, existing workloads, SSH restrictions and off-host backup target. Record results and capacity budget; do not disturb existing containers. |
| B01 | M | — | Monorepo scaffold, pinned Node/package manager, lint/typecheck/test scripts, config examples, CI workflow and contribution instructions. Clean checkout passes checks. |
| B02 | M | B00 | Disposable local Fineract + supported DB with pinned version, seeded synthetic tenant/office/product/client data and reset script. Verify image architecture and startup memory on target shape. |
| B03 | L | B02 | Contract probes for client search/read/create/update, client-account overview, savings product read, savings application create/read, and relevant approval/activation states. Save sanitized request/response/error fixtures and actual Fineract version. No write implementation until passing probes. |
| B04 | M | B03 | Versioned TOVARYN OpenAPI for onboarding, savings application, cases, approvals/rejection and list queues; extend existing read/phone contracts. Specify schemas, pagination, permissions, idempotency, error/unknown states and operation IDs. Contract lint passes; review by product/integration. |
| B05 | M | B03–B04 | Data model and state diagrams for `requests`, `approvals`, `operations`, `cases`, `audit`, `outbox`, `idempotency`, `external_links`, `profile_config`; mark CBA-owned fields and retention. Migration plan reviewed. |

**Gate G0:** B00–B05 complete; exact deployed Fineract behavior supports client creation and savings application creation, or a documented product decision adjusts the reference build. Actual VPS capacity can host the stack with measured headroom, or topology is revised before deployment.

## Gate 1 — secure read-only operating slice (S1)

| ID | Size | Depends | Deliverable and completion evidence |
|---|---:|---|---|
| B06 | M | B01,B05 | PostgreSQL baseline, roles, migrations, seed profiles and migration smoke/rollback notes; unique tenant-scoped keys. Rebuild from empty DB works. |
| B07 | M | B01,B04 | API skeleton with request IDs, schema validation, standard errors, health/readiness, structured redacted logs and generated contract check. |
| B08 | L | B06–B07 | Keycloak test realm, OIDC session integration, staff roles, branch/product scopes and server-side authorization middleware. Wrong tenant/branch and expired token rejected in API tests; separate maker/checker identities. |
| B09 | M | B03,B07–B08 | Fineract adapter read methods, tenant routing, timeouts, mapping and error classification; fixture-based contract tests plus live synthetic integration tests. |
| B10 | L | B08–B09 | Customer search/profile, linked account/status and available transaction read endpoints with source timestamp and masking; scoped pagination. No direct CBA calls from browser. |
| B11 | L | B08,B10 | Next.js login, navigation, customer search and 360/account screens, loading/empty/error states and accessible keyboard flow. Authorized E2E path works. |
| B12 | M | B06,B08–B10 | Append-only business audit writer, access logs and authorized audit query. Verify sensitive values are redacted and actor/tenant/object/correlation are reconstructable. |

**Gate G1:** Staff can log in, find a synthetic customer and inspect authorized accounts; unauthorized reads fail at the API. CBA outage shows a clear degraded state; no stale balance is presented as current.

## Gate 2 — requests, approvals and first write (S2)

| ID | Size | Depends | Deliverable and completion evidence |
|---|---:|---|---|
| B13 | L | B06,B08,B12 | Durable request/approval state machine with maker-checker separation, rejection, assignment, optimistic locking and SLA timestamps. Illegal transitions and concurrent approvals rejected. |
| B14 | M | B13 | Idempotency table and request fingerprint, unique operation scope, persisted outbox, worker lease/claim and recovery after crash. Duplicate submissions return same request; event dispatch is at least once with deduplication. |
| B15 | L | B03,B13–B14 | Phone-change adapter write, expected-state check, approved-field update, read-back, Fineract pending-state handling and `UNKNOWN` investigation path. Timeout is never blind retried. |
| B16 | L | B11,B13–B15 | Maker request, checker queue/detail, approve/reject, operation status and unknown-outcome UX. Mask phone; display evidence reference and source. Distinct users complete E2E. |
| B17 | M | B13–B16 | Worker alerts and operator enquiry/resolution action with evidence and dual-control policy; recovery after restart. Injection tests cover timeout-before-send, timeout-after-write, duplicate approval and contradictory read-back. |

**Gate G2:** Phone flow works, including reject and `UNKNOWN`; audit, request and CBA data agree. No second write is attempted on ambiguous outcome.

## Gate 3 — expanded customer lifecycle (S3–S4)

| ID | Size | Depends | Deliverable and completion evidence |
|---|---:|---|---|
| B18 | M | B03–B05,B13 | Onboarding contract and policy config: minimum fields, office, duplicate-screening keys, evidence reference, consent/KYC placeholders explicitly marked unverified. No real identity data. |
| B19 | L | B14,B18 | Approved client-create adapter execution, durable external link, enquiry/read-back and `UNKNOWN` resolution. Duplicate request, timeout and partial success cannot silently create a second client. |
| B20 | L | B11,B18–B19 | Onboarding maker/checker screens, validation, duplicate candidate review, request history and confirmed client link. Rejected request creates no client. |
| B21 | M | B03–B05,B19 | Savings product catalog and application contract; product/office eligibility, status and explicit activation policy. Product settings remain in Fineract. |
| B22 | L | B14,B21 | Approved savings application creation through adapter, external link and read-back; separately governed approval/activation only if confirmed in B03 and approved in profile. No funds movement. |
| B23 | L | B20–B22 | Account application screens and status history from confirmed customer, maker/checker views, no duplicate action on browser refresh. Confirmed Fineract application appears in Customer 360. |
| B24 | M | B19,B22 | Fault and concurrency tests for both writes: duplicate maker submission, concurrent checkers, lost response after downstream success, worker restart, wrong tenant, missing product and partial onboarding success. Record expected operator actions. |

**Gate G3:** Synthetic client onboarding and savings application creation each work against the pinned Fineract instance with independent checkers, confirmed external references and read-back. Activation is withheld unless separately validated and approved. B03 failure blocks these writes rather than being hidden by mocks.

## Gate 4 — operations, release and deployment (S5)

| ID | Size | Depends | Deliverable and completion evidence |
|---|---:|---|---|
| B25 | L | B06,B08,B12–B13 | Minimal case model/API: create, assign, comment, status, evidence reference and SLA age; link request/customer. Case closure cannot change a CBA operation's `UNKNOWN`. |
| B26 | M | B16,B20,B23,B25 | Operations queues, case screens and dashboard counts by status/age, scoped to authorized staff. Counts agree with underlying rows under test. |
| B27 | M | B14,B25 | Notification templates/outbox and one sandbox email or SMS provider with delivery status; no unapproved customer contact. Test notification timing for known vs provisional outcome. |
| B28 | M | B07,B14,B17,B26 | Metrics, logs and alerts for worker backlog, unknown outcomes, failures, auth denials and Fineract health; trace from UI request to adapter and operator runbook. |
| B29 | L | B00,B02,B08,B28 | ARM64-tested images, Compose, Caddy TLS, Keycloak, DB and Fineract service wiring, private networks, secret provisioning and controlled startup. No public data/admin ports. |
| B30 | M | B06,B29 | Off-host encrypted backup of all owned persistent data, restore into clean test stack, recorded recovery time and retention. Verify DB and external-link consistency after restore. |
| B31 | M | B01,B24,B29 | CI build/test/scan, immutable image tags/digests, migration dry run, release manifest, deploy/rollback and smoke scripts. A failed migration stops promotion; prior app version can be redeployed where schema-compatible. |
| B32 | L | B24–B31 | Full E2E J1–J6 with synthetic fixtures, permissions, accessibility, restart/failure injection and measured concurrent load. Capture pass/fail evidence and VPS CPU/memory/disk headroom. |
| B33 | M | B30–B32 | Release review: operator runbooks, unresolved defects, contracts, audit and restore evidence, capacity, test results and a recorded go/no-go for **synthetic reference use only**. |

**Gate G4:** J1–J6 pass on the VPS and a clean restore works. If the stack cannot fit, resize or split it before release. A green local test is not evidence of a live deployment.

## Beyond the reference release

| ID | Depends | Follow-on outcome |
|---|---|---|
| B34 | B33 | Engage a named pilot institution; collect CBA interface and policies, production identity federation, KYC/AML, data residency, privacy, retention and support ownership. |
| B35 | B34 | Revalidate ADRs for production topology, HA, backup objectives, secrets and monitoring; perform threat model and institution security review. |
| B36 | B34–B35 | Implement a second CBA adapter against the same canonical contract and run the journey contract suite to prove neutrality. |
| B37 | B34–B36 | Add further controlled banking operations only with per-operation idempotency, posting/financial controls, enquiry and reconciliation. Prioritize by bank value. |
| B38 | B34–B37 | Sequence remaining roadmap modules: richer case management/CRM, notifications and reporting, integration breadth, reconciliation, then channels, BaaS, cards, treasury, data/AI and marketplace as individually funded releases. |

## Ticket handoff and acceptance

Every ticket is ready only when its API/event/data contract and policy owner are known. Done means merged code or versioned document, meaningful tests, migration when needed, authorization and audit review, observability, runbook update, and a link to observed evidence. Track ticket status `not started / blocked / in progress / verified` with the actual assignee, date and evidence URL in the implementation tracker; none of B00–B38 is claimed completed here. The first practical sprint is B00–B03 plus B01; B04–B05 follow the Fineract probe results. An engineer can work on B01 while the VPS inventory is being gathered.
