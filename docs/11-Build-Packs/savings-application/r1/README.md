---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1
title: Savings application module release contract pack — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application release contract pack — r1

## Scope and trace

**Release goal.** TOVARYN-owned savings product catalogue and savings account application contract (J3), covering product read/list, office/product eligibility, product eligibility per client, activation policy disclosure, and the savings application create/approve/reject/assign/withdraw journey. This is the CBA-independent half of ticket B21; the CBA-derived write (`createSavingsApplication` adapter method, external link, read-back, UNKNOWN resolution) is the B03-gated half and is complete because B03 probes are verified.

**Personas.** Maker (creates the savings application request), checker (separate approver/rejecter, different staff member), operator (reviews unresolved UNKNOWN outcomes), institution policy owner (supplies durations/keys; none invented here).

**PRD IDs.** `docs/03-Modules/Product_Factory_PRD.md` (referenced by B21 backlog row). Product intent is taken from the Expanded Reference MVP journey J3 (`docs/02-Product/08-Expanded_Reference_MVP.md`): "Maker requests a savings account for a client against a catalogue product; a separate checker approves or rejects; approved requests execute through the CBA adapter; no automatic activation."

**User journeys.** J3 (savings account application). Product catalogue browse (read-only) is part of this slice.

**Exclusions.**
- Funds movement, ledger posting, KYC approval, AML conclusion, compliance conclusion — explicitly not introduced.
- Automatic activation: accounts enter `submitted.and.pending.approval` (approved: false, active: false) and remain pending until a separate approval/activation step.
- Durable external link registry — B05b/B19.
- Real identity data; synthetic data only.
- CBA-owned product settings (interest rate, term, fees) remain in Fineract; TOVARYN owns workflow/approval/request records only.

**Dependencies.** B03 (deployed-version contract probes complete), B04 (savings application OpenAPI contract, `savings.application.create` capability, this ticket), B05a (data model), B13 (request/approval state machine).

**Owner.** Engineering Lead.

**Measurable acceptance.** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass; release manifest regenerates without drift; contract pack sections complete with named reviewers; unresolved bank/vendor facts recorded as blockers; OpenAPI contract updated and linted; adapter `createSavingsApplication` write method with injection tests covering happy path, timeout-before-send, timeout-after-write (UNKNOWN), duplicate application, contradictory read-back.

## Authority and trust

**System of record per field.**
- CBA-owned (authoritative in Fineract per B03 probes): clientId, productId, dateFormat, locale, submittedOnDate — marked `x-cba-owned: true` in the OpenAPI contract; TOVARYN stores them as request input only, never authoritative.
- TOVARYN-owned: request id, request version, workflow status, maker subject, evidence_reference, reason_code, expected_version, decision_note, correlation id, audit and outbox events, source attribution.

**Tenant/institution/branch identity origin.** Tenant derived from trusted server-side identity (B08a authorization model); branch/product scope enforced server-side; never accepted from caller parameters alone.

**Trust boundary.** The savings application endpoints validate input at the API boundary, delegate CBA writes through the neutral `CbaAdapter` seam, and never call Fineract directly from business apps. `packages/contracts` defines the boundary; `packages/adapter-fineract` is the concrete vendor implementation behind it.

[Diagram not drawn: the existing CBA adapter seam and neutral loader in `packages/contracts` remain the boundary; no new trust boundary is introduced.]

## Permissions

Actor-action-resource-tenant-branch matrix for the savings application slice:

| Actor | Action | Resource | Tenant | Branch | Notes |
|---|---|---|---|---|---|
| maker (staff) | request.create | savings application request | scoped | scoped | Creates PENDING_APPROVAL request; must differ from checker |
| checker (staff) | workflow.approve | savings application request | scoped | scoped | Approve/reject; must differ from maker (self-approval/self-rejection forbidden) |
| any staff | request.assign | savings application request | scoped | scoped | Assign/reassign checker while PENDING_APPROVAL |
| any staff | request.view | savings application request/queue | scoped | scoped | Read-only queue and detail |
| any staff | operation.view | operation | scoped | scoped | Read operation status for UNKNOWN enquiry |
| any staff | request.read (read-only) | savings product catalogue | scoped | scoped | Read-only product/list/eligibility enquiries; no write |

**Maker/checker conflict.** Approve and reject require `workflow.approve` and are denied when the actor is the request's maker (self-approval forbidden, 409). Self-rejection is forbidden (409). A stale `expected_version` is a 409, not an overwrite.

**Service identity.** No service identity used in this slice.

**Delegated access.** None.

**Denial behavior.** Validation failures return the standard TOVARYN error envelope (400/409/422) without leaking whether a referenced object exists. Denials are audited where the durable request path writes audit (B13c).

## State machines

This slice reuses the durable request/approval lifecycle (B13):

`PENDING_APPROVAL` --approve (checker != maker)--> `APPROVED` (authorizes downstream CBA execution; does not assert success)
`PENDING_APPROVAL` --reject (checker != maker)--> `REJECTED` (terminal; no downstream operation)
`PENDING_APPROVAL` --withdraw (maker)--> `CANCELLED` (terminal; no downstream operation)
`PENDING_APPROVAL` --assign/reassign--> `PENDING_APPROVAL` (status unchanged)

**Preconditions.** Non-blank `decision_note` for approve/reject (1–1000 chars); `expected_version` optimistic locking (stale = 409, not overwrite); Idempotency-Key required; maker/checker separation.

**Concurrency/version check.** One durable compare-and-swap per transition; one eligible checker wins; concurrent decisions produce one evidence pair (B13c).

**Expiry/cancellation/terminality.** Withdrawal only while PENDING_APPROVAL. APPROVED/REJECTED/CANCELLED are terminal for the request lifecycle. Approval authorizes execution but is separate from execution outcome.

**Unknown path.** `createSavingsApplication` returns `UNKNOWN` when read-back cannot confirm after a write; the write is never blindly replayed. Resolution is by operator enquiry using a trustworthy key (B15/B17). Contradictory read-back remains unresolved and is audited.

## HTTP contracts

The savings application contract lives in `schemas/openapi/mvp-read-and-status.openapi.json`, version 0.9.0-draft, tags `Savings Applications` and `Savings Products`:

- `GET /api/v1/savings-products` — listSavingsProducts (read-only catalogue, optional officeId filter, pagination)
- `GET /api/v1/savings-products/{productId}` — getSavingsProduct (single product incl. activationPolicy)
- `GET /api/v1/savings-products/{productId}/eligibility` — checkSavingsProductEligibility (pre-application enquiry only; no create/reserve)
- `GET /api/v1/offices/{officeId}/savings-products` — listOfficeSavingsProducts (office/product eligibility)
- `POST /api/v1/savings-applications` — createSavingsApplication (request.create), body `SavingsApplicationCreate`
- `POST /api/v1/savings-applications/{requestId}/approve` — approveSavingsApplication (workflow.approve), body `SavingsApplicationApproval`
- `POST /api/v1/savings-applications/{requestId}/reject` — rejectSavingsApplication (workflow.approve), body `SavingsApplicationRejection`
- `POST /api/v1/savings-applications/{requestId}/assign` — assignSavingsApplication (request.assign), body `SavingsApplicationAssignment`
- `POST /api/v1/savings-applications/{requestId}/withdraw` — withdrawSavingsApplication (request.withdraw), body `SavingsApplicationWithdrawal`

Shared: CorrelationId, Idempotency-Key (8–255 chars), standard `ErrorEnvelope`, `x-required-permission` on each operation. `SavingsApplicationCreate` requires clientId, productId, dateFormat, locale, submittedOnDate, evidence_reference, reason_code; CBA-owned fields carry `x-cba-owned: true`; `additionalProperties: false`. OpenAPI lint passes; contract tests pass.

## Events and jobs

No new events or jobs in this slice. Reuses:
- `request.created` / `request.assigned` / `request.approved` / `request.rejected` / `request.withdrawn` audit events (B13c)
- `workflow.instance.*` outbox events (B14b)
- Idempotency records (B14a)

Delivery: at-least-once outbox with consumer-inbox deduplication; poison handling per B14b. No in-memory queue for durable operations.

## Data design

**Entities reused (TOVARYN-owned):**
- `operational_request` / request rows (B05a/B13): request id, version, status, maker subject, requested_by, tenant_id, branch_id, request_type.
- `idempotency` (B14a): `(institution, actor, operation, key)` + payload fingerprint.
- `outbox_event` / `consumer_inbox` (B14b).
- `audit_event` (B12): append-only, write-time redaction.

**New entities.** None introduced by this slice; product catalogue reads are sourced from Fineract (GET /api/v1/savingsproducts) and not persisted as TOVARYN-owned product definitions.

**CBA-owned fields.** Marked `x-cba-owned: true`; TOVARYN stores them as request input only, never as authoritative core-banking copies. Field mapping and durable external links deferred to B05b/B19.

**Migrations.** No new migration in this slice. Existing migrations through `0014_operation_resolution.sql` cover the reused tables.

**Classification/encryption/retention.** No secrets, full identity numbers or unnecessary PII in logs/events. Retention per B12 (audit) and B12.2a (policy categories); no duration seeded here; no deletion path.

## External adapters

**Provider.** Apache Fineract `1.17.0-SNAPSHOT` (commit `bfdc70c`, closest tag `1.16.1`), verified via B03 deployed-version contract probes on the VPS. Sanitized fixtures at `b02/fixtures/probe-results.md`.

**Auth.** Basic `mifos`/`password` (synthetic default), tenant header `Fineract-Platform-TenantId: default`, base path over HTTPS.

**Capability.** `savings.application.create` declared in `CBA_CAPABILITIES` (@tovaryn/contracts) and in `FINERACT_DESCRIPTOR` (@tovaryn/adapter-fineract). Concrete adapter lives in `packages/adapter-fineract`; business apps depend only on the neutral `CbaAdapter` seam.

**Method.** `createSavingsApplication` (packages/adapter-fineract/src/write.ts):
1. Validates clientId, productId, dateFormat, locale, submittedOnDate.
2. Expected-state check: GET /api/v1/savingsproducts — confirms the product exists before applying (B03 probe evidence).
3. Create: POST /api/v1/savingsaccounts with mandatory fields clientId, productId, dateFormat, locale, submittedOnDate.
4. Read-back: GET /api/v1/savingsaccounts/{id} — confirms the account exists with the right client and product. Fineract creates accounts in `submitted.and.pending.approval` (approved: false, active: false); read-back confirms record existence only, not usability.
5. Outcome: SUCCEEDED when read-back matches; UNKNOWN when read-back fails or contradicts; never blindly replayed.

**Rate limits/timeouts/idempotency/finality.** TOVARYN idempotency key does not imply downstream provider idempotency. Timeout after write is UNKNOWN until resolved by enquiry or operator evidence.

**Status enquiry/reconciliation.** B15/B17 (operation read, enquire, resolve). Operator path for UNKNOWN outcomes.

## UX and accessibility

No UI in this slice. When J3 screens are built (later slice), they must show: masked identifiers, evidence reference, source attribution, request reference/receipt, decision note, expected_version, operation_id and outcome_status; keyboard-navigable; empty/loading/error/unknown states.

## Threat and failure model

**Assets.** Savings application request metadata, evidence reference, decision notes, audit/outbox events, product catalogue data.

**Attackers.** Unauthorized staff, cross-tenant callers, maker attempting self-approval, replay attackers, actors probing for product/client existence.

**Trust boundaries.** API boundary (validate untrusted input), CBA adapter seam (no bypass), product catalogue boundary (read-only enquiry, no write).

**Threat mitigations.**
- Deny-by-default authorization (B08a); tenant and branch scoping; object-level re-check before execution.
- Maker/checker separation; self-approval forbidden.
- Idempotency + optimistic locking defeat duplicate submissions and lost updates.
- `additionalProperties: false` and strict field validation reject unknown fields.
- No funds movement, no ledger posting, no automatic activation in this slice.

**Dependency outages.** Fineract outage: expected-state product lookup fails → error, no write sent (timeout-before-send). Write succeeds but read-back times out → UNKNOWN, operator resolution. Product not found → not_found error, no write sent.

**Partial success.** Write accepted by Fineract but read-back contradictory → UNKNOWN, audited, no blind retry.

**Operator path.** B17 operator enquiry/resolution for UNKNOWN operations; B15 operation read.

## Nonfunctional

**Expected peak volume.** Not measured for this slice (contract-only; no mounted routes yet).

**p95/p99 target.** N/A (no mounted runtime path).

**Availability.** N/A.

**RPO/RTO.** N/A (no persistent state introduced beyond reused tables).

**Audit/retention.** Audit events from the durable request path (B13c/B12); retention per B12.2a; no duration seeded here.

**Accessibility.** N/A (no UI).

**Resource budget.** Minimal; pure validation plus adapter write calls.

## Observability/operations

**Logs/metrics/traces.** Validation outcomes logged at the API boundary through the standard redacted access log; adapter outcomes logged with correlation id and source attribution; no secrets or full sensitive fields.

**Alert thresholds.** None introduced.

**Dashboards.** None introduced.

**Runbooks.** None introduced (operator runbook for UNKNOWN resolution is B17/B28).

**Release/rollback.** Code + OpenAPI contract change; rollback = redeploy previous version. No migration, no data change.

**Feature flag.** None.

**Support owner.** Engineering Lead.

**Drill.** Not applicable to this slice (no live path).

## Acceptance

| Test type | Inventory | Evidence link |
|---|---|---|
| Positive | Valid savings application create; read-back confirms SUCCEEDED; product exists check passes | packages/adapter-fineract/tests/write-injection.test.mjs |
| Negative | Invalid clientId/productId rejected validation; product not found → not_found; missing mandatory fields rejected | packages/adapter-fineract/tests/write-injection.test.mjs |
| Contract | OpenAPI savings application + product catalogue contracts valid; lint passes | schemas/openapi/mvp-read-and-status.openapi.json |
| Integration | Adapter wiring (descriptor + createAdapter) compiles; typecheck passes | packages/adapter-fineract/src/index.ts, packages/adapter-fineract/src/write.ts |
| E2E | None (routes unmounted; J3 screens later slice) | n/a |
| Security | Maker/checker separation; self-approval forbidden; idempotency; no CBA vendor name leaks into neutral surface | tests/contract/cba-boundary.test.mjs |
| Recovery | UNKNOWN read-back failure → operator enquiry path; never blind replay | packages/adapter-fineract/tests/write-injection.test.mjs |

**Reviewer scope and evidence.**
- Product: signs J3 requirement subset (savings application journey, catalogue, no automatic activation).
- Domain architecture: confirms ownership, dependencies, contract consistency (this pack).
- Security: IAM, privacy, threat model, no real identity data, maker/checker separation.
- Integration owner: verifies provider contract against deployed B03 version (Fineract 1.17.0-SNAPSHOT); CBA write half verified via probe evidence.
- Data owner: approves schema (no new table), retention, migration (none), restore (n/a).
- Operations: accepts unknown-outcome path (B17, not this slice).
- Institution: none (synthetic only; named institution approval required before real-data use).

**Unresolved bank/vendor facts (blockers, not inventions).**
- No institution has authorized real customer data; synthetic placeholders only.
- Product catalogue read from Fineract is not persisted; eligibility checks are pre-application enquiries only until institution confirms persistence rules.
- B22/B23 (mounted savings application routes, worker execution) remain later slices.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
