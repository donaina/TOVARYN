---
id: BOS-IMPL-BUILD-PACK-ONBOARDING-R1
title: Onboarding module release contract pack — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Onboarding release contract pack — r1

## Scope and trace

**Release goal.** TOVARYN-owned policy configuration governing the J2 new-customer onboarding journey (CBA-independent half of ticket B18). The policy config defines minimum client fields, office, duplicate-screening keys, the evidence reference, and consent/KYC placeholders explicitly marked `unverified`. No real identity data. No core-banking write path in this slice (that half is B19, gated on B03 per docs/09-Implementation/22-CBA_Independent_Build_Sequence.md).

**Personas.** Maker (creates the onboarding request), checker (separate approver/rejecter), operator (reviews unresolved outcomes), institution policy owner (supplies durations/keys; none are invented here).

**PRD IDs.** No dedicated onboarding PRD exists under `docs/03-Modules/`. Product intent is taken from the Expanded Reference MVP journey J2 (`docs/02-Product/08-Expanded_Reference_MVP.md`): "Maker enters minimum synthetic client information and evidence reference; checker reviews; approved request creates or resolves client in Fineract," with duplicate screening, four-eyes, field-level audit and unknown-outcome enquiry. The absence of an onboarding PRD is recorded as a scope gap, not invented.

**User journeys.** J2 (new customer onboarding). J3 (savings application) is out of scope for this slice.

**Exclusions.**
- CBA write path / client-create adapter execution — B19, behind B03.
- Durable external link registry — B05b / B19.
- KYC approval, AML conclusion, consent verification, activation — explicitly not introduced; placeholders are marked `unverified` and real policy must come from a named institution.
- Real identity data; synthetic data only.
- Mounted HTTP routes for onboarding (require B08b identity provider and database); this slice is the domain policy config only.

**Dependencies.** B03 (deployed-version contract probes complete), B04 (onboarding OpenAPI contract and `client.create` capability, merged PR #82), B05a (data model), B13 (request/approval state machine).

**Owner.** Engineering Lead.

**Measurable acceptance.** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass; release manifest regenerates without drift; contract pack sections complete with named reviewers; unresolved bank/vendor facts recorded as blockers.

## Authority and trust

**System of record per field.**
- CBA-owned (authoritative in Fineract per B03 probes): firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale — marked `x-cba-owned: true` in the OpenAPI contract; TOVARYN never treats them as authoritative.
- TOVARYN-owned: request id, request version, workflow status, maker subject, evidence_reference, reason_code, expected_version, decision_note, correlation id, audit and outbox events.

**Tenant/institution/branch identity origin.** Tenant derived from trusted server-side identity (B08a authorization model); branch/product scope enforced server-side; never accepted from caller parameters alone.

**Trust boundary.** The policy config is pure in-memory domain logic with no database, no CBA adapter, and no network. It does not cross the CBA boundary; it only validates and classifies onboarding policy inputs.

[Diagram not drawn: no new trust boundary is introduced in this slice; the existing CBA adapter seam and neutral loader in packages/contracts remain the boundary.]

## Permissions

Actor-action-resource-tenant-branch matrix for the onboarding policy slice:

| Actor | Action | Resource | Tenant | Branch | Notes |
|---|---|---|---|---|---|
| maker (staff) | request.create | onboarding client request | scoped | scoped | Creates PENDING_APPROVAL request; must differ from checker |
| checker (staff) | workflow.approve | onboarding client request | scoped | scoped | Approve/reject; must differ from maker (self-approval/self-rejection forbidden) |
| any staff | request.assign | onboarding client request | scoped | scoped | Assign/reassign checker while PENDING_APPROVAL |
| any staff | request.view | onboarding client request/queue | scoped | scoped | Read-only queue and detail |
| any staff | operation.view | operation | scoped | scoped | Read operation status for UNKNOWN enquiry |

**Maker/checker conflict.** Approve and reject require `workflow.approve` and are denied when the actor is the request's maker (self-approval forbidden, 409). The policy config itself is read-only and enforces no actor rule; enforcement lives in the durable workflow store and HTTP boundary (B13/B04a).

**Service identity.** No service identity used in this slice.

**Delegated access.** None.

**Denial behavior.** Validation failures return the standard TOVARYN error envelope (400/409/422) without leaking whether a referenced object exists. Denials are audited where the durable request path writes audit (B13c).

## State machines

This slice introduces no new state machine. It reuses the durable request/approval lifecycle (B13):

`PENDING_APPROVAL` --approve (checker != maker)--> `APPROVED` (authorizes downstream CBA execution; does not assert success)
`PENDING_APPROVAL` --reject (checker != maker)--> `REJECTED` (terminal; no downstream operation)
`PENDING_APPROVAL` --withdraw (maker)--> `CANCELLED` (terminal; no downstream operation)
`PENDING_APPROVAL` --assign/reassign--> `PENDING_APPROVAL` (status unchanged)

**Preconditions.** Non-blank `decision_note` for approve/reject (1–1000 chars); `expected_version` optimistic locking (stale = 409, not overwrite); Idempotency-Key required; maker/checker separation.

**Concurrency/version check.** One durable compare-and-swap per transition; one eligible checker wins; concurrent decisions produce one evidence pair (B13c).

**Expiry/cancellation/terminality.** Withdrawal only while PENDING_APPROVAL. APPROVED/REJECTED/CANCELLED are terminal for the request lifecycle. Approval authorizes execution but is separate from execution outcome.

**Unknown path.** This slice does not execute CBA writes; unknown outcomes are handled by B15/B17 (operation enquiry/resolution).

## HTTP contracts

The onboarding HTTP contract already exists in B04 (OpenAPI `mvp-read-and-status.openapi.json`, version 0.9.0-draft, tag `Onboarding`):

- `POST /api/v1/onboarding/clients` — createOnboardingClient (request.create), body `ClientOnboardingCreate`
- `POST /api/v1/onboarding/clients/{requestId}/approve` — approveOnboardingClient (workflow.approve), body `OnboardingApproval`
- `POST /api/v1/onboarding/clients/{requestId}/reject` — rejectOnboardingClient (workflow.approve), body `OnboardingRejection`
- `POST /api/v1/onboarding/clients/{requestId}/assign` — assignOnboardingClient (request.assign), body `OnboardingAssignment`
- `POST /api/v1/onboarding/clients/{requestId}/withdraw` — withdrawOnboardingClient (request.withdraw), body `OnboardingWithdrawal`

Shared: CorrelationId, Idempotency-Key (8–255 chars), standard `ErrorEnvelope`, `x-required-permission` on each operation. `ClientOnboardingCreate` requires firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale, evidence_reference, reason_code; CBA-owned fields carry `x-cba-owned: true`; `additionalProperties: false`.

This slice adds no new endpoints. It adds the domain policy config (`apps/api/src/domain/onboarding-policy.ts`) that validates onboarding policy inputs against the contract's minimum fields and marks consent/KYC placeholders `unverified`.

OpenAPI lint passes; contract tests pass. Routes are not mounted in this slice (require B08b + database); mounting is a later slice.

## Events and jobs

No new events or jobs in this slice. Reuses:
- `request.created` / `request.assigned` / `request.rejected` / `request.withdrawn` audit events (B13c)
- `workflow.instance.*` outbox events (B14b)
- Idempotency records (B14a)

Delivery: at-least-once outbox with consumer-inbox deduplication; poison handling per B14b. No in-memory queue for durable operations.

**This slice's policy config emits no events.** It is a pure validation/config domain module.

## Data design

**Entities reused (TOVARYN-owned):**
- `operational_request` / request rows (B05a/B13): request id, version, status, maker subject, requested_by, tenant_id, branch_id.
- `idempotency` (B14a): `(institution, actor, operation, key)` + payload fingerprint.
- `outbox_event` / `consumer_inbox` (B14b).
- `audit_event` (B12): append-only, write-time redaction.

**Onboarding policy config (this slice, in-code only):** no new table. Config values:
- `minimumFields` — required create fields (firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale, evidence_reference, reason_code).
- `officeRequired` — true; officeId validated as positive integer.
- `duplicateScreeningKeys` — field set for duplicate-client screening (firstname + lastname + officeId by policy; actual screening is B19/B20 behind B03).
- `evidenceReferenceRequired` — true.
- `consentKyc` — `{ present: true, verified: false }`; explicitly `unverified`, not a compliance conclusion.

**CBA-owned fields.** Marked `x-cba-owned: true`; TOVARYN stores them as request input only, never as authoritative core-banking copies. Field mapping and durable external links deferred to B05b/B19.

**Migrations.** No new migration in this slice. Existing migrations through `0014_operation_resolution.sql` cover the reused tables. If a persisted policy table is added later, it requires its own migration and data-owner review.

**Classification/encryption/retention.** No secrets, full identity numbers or unnecessary PII in logs/events/policy config. Retention per B12 (audit) and B12.2a (policy categories); no duration seeded here; no deletion path.

## External adapters

**Provider.** Apache Fineract `1.17.0-SNAPSHOT` (commit `bfdc70c`, closest tag `1.16.1`), verified via B03 deployed-version contract probes on the VPS. Sanitized fixtures at `b02/fixtures/probe-results.md`.

**Auth.** Basic `mifos`/`password` (synthetic default), tenant header `Fineract-Platform-TenantId: default`, base path `/fineract-provider/api/v1` over HTTPS `:8443`.

**Capability.** `client.create` declared in `CBA_CAPABILITIES` (@tovaryn/contracts). Concrete adapter lives in `packages/adapter-fineract`; business apps depend only on the neutral `CbaAdapter` seam.

**This slice.** Zero direct adapter dependency. The policy config never calls Fineract. All CBA-derived behavior (client-create execution, external link, read-back, UNKNOWN resolution) is B19 and stays behind B03. No vendor names leak into neutral surfaces (guard tested by contract tests).

**Rate limits/timeouts/idempotency/finality.** Deferred to B19; governed by B03 probe evidence. TOVARYN idempotency key does not imply downstream provider idempotency.

**Status enquiry/reconciliation.** B15/B17 (operation read, enquire, resolve). Not part of this slice.

## UX and accessibility

No UI in this slice. The J2 onboarding maker/checker screens are B20 (behind B11 web + B19 write). When built, screens must show: masked identifiers, evidence reference, source attribution, request reference/receipt, decision note, expected_version, operation_id and outcome_status; keyboard-navigable; empty/loading/error/unknown states.

## Threat and failure model

**Assets.** Onboarding request metadata, evidence reference, decision notes, audit/outbox events.

**Attackers.** Unauthorized staff, cross-tenant callers, maker attempting self-approval, replay attackers.

**Trust boundaries.** API boundary (validate untrusted input), CBA adapter seam (no bypass), policy config boundary (pure, no side effects).

**Threat mitigations.**
- Deny-by-default authorization (B08a); tenant and branch scoping; object-level re-check before execution.
- Maker/checker separation; self-approval forbidden.
- Idempotency + optimistic locking defeat duplicate submissions and lost updates.
- `additionalProperties: false` and strict field validation reject unknown fields.
- No CBA write, no funds movement, no automatic activation in this slice.

**Dependency outages.** No dependency in this slice (pure config). CBA outage handling is B15/B17 (UNKNOWN, operator resolution, never blind retry).

**Partial success.** N/A (no write in this slice).

**Operator path.** B17 operator enquiry/resolution for UNKNOWN operations.

## Nonfunctional

**Expected peak volume.** Not measured for this slice (no runtime path).

**p95/p99 target.** N/A (pure in-memory validation).

**Availability.** N/A.

**RPO/RTO.** N/A (no persistent state introduced).

**Audit/retention.** Audit events from the durable request path (B13c/B12); retention per B12.2a; no duration seeded here.

**Accessibility.** N/A (no UI).

**Resource budget.** Minimal; pure functions.

## Observability/operations

**Logs/metrics/traces.** Validation outcomes logged at the API boundary through the standard redacted access log; no secrets or full sensitive fields.

**Alert thresholds.** None introduced.

**Dashboards.** None introduced.

**Runbooks.** None introduced (operator runbook for UNKNOWN resolution is B17/B28).

**Release/rollback.** Code-only change; rollback = redeploy previous version. No migration, no data change.

**Feature flag.** None.

**Support owner.** Engineering Lead.

**Drill.** Not applicable to this slice (no live path).

## Acceptance

| Test type | Inventory | Evidence link |
|---|---|---|
| Positive | Valid onboarding policy config normalizes; minimum fields required; officeId positive integer; evidence_reference required; consent/KYC `verified: false` | tests/api/onboarding-policy.test.mjs |
| Negative | Missing minimum fields rejected; bad officeId rejected; missing evidence_reference rejected; unknown fields rejected | tests/api/onboarding-policy.test.mjs |
| Contract | OpenAPI onboarding contract unchanged; CBA-owned fields keep `x-cba-owned: true` | schemas/openapi/mvp-read-and-status.openapi.json |
| Integration | None (pure config; no DB, no CBA) | n/a |
| E2E | None (routes unmounted) | n/a |
| Security | Maker/checker separation enforced at durable workflow layer (B13c), not re-derived here | tests/api/request-workflow.test.mjs |
| Recovery | None (no persistent state) | n/a |

**Reviewer scope and evidence.**
- Product: signs J2 requirement subset (onboarding journey, minimum fields, no KYC conclusion).
- Domain architecture: confirms ownership, dependencies, contract consistency (this pack).
- Security: IAM, privacy, threat model, no real identity data, consent/KYC unverified.
- Integration owner: verifies provider contract against deployed B03 version (Fineract 1.17.0-SNAPSHOT); CBA write half deferred to B19.
- Data owner: approves schema (no new table), retention, migration (none), restore (n/a).
- Operations: accepts unknown-outcome path (B17, not this slice).
- Institution: none (synthetic only; named institution approval required before real-data use).

A model-generated approval string is not a signature. Missing bank/vendor facts block the affected feature; unrelated read-only work may continue.

**Unresolved bank/vendor facts (blockers, not inventions):**
- No onboarding PRD under `docs/03-Modules/`; product intent sourced from Expanded Reference MVP J2 only.
- No institution has authorized real identity data; synthetic placeholders only.
- Duplicate-screening key set and office validation rules are policy defaults pending institution confirmation.
- B19 CBA write (client-create adapter, external link, read-back, UNKNOWN) remains behind B03.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
