---
id: BOS-API-WF-001
title: TOVARYN Request Approval Workflow State Machine
version: 1.4.0
status: Accepted
owner: API Platform & Architecture
category: API
parent: TOVARYN MVP Contract Baseline
last_updated: 2026-10-22
---

# Request Approval Workflow State Machine

> **Status: Accepted — reviewed pilot decision (2026-10-18).**
> The MVP OpenAPI describes `OperationalRequest.status` as *"Workflow status;
> exact state machine remains a pilot design decision."* Ticket **B13** has to
> make that decision. The questions raised in the first draft of this document
> were reviewed and answered on 2026-10-18; §7 records each answer. This remains
> a **pilot** decision: it is implemented and contractual, but it is not a
> statement of production banking policy, and the approver role matrix it depends
> on is still provisional.

## 1. Contractual anchors

This design adds no vocabulary of its own where the contract already has some.

| Fact | Source |
|---|---|
| The initial workflow status is `PENDING_APPROVAL` | `PhoneChangeRequestReceipt.status` is `const "PENDING_APPROVAL"` |
| A decision requires a justification | `PhoneChangeApproval.decision_note`, `minLength: 1` |
| Approval authorizes execution; it does **not** assert the CBA write succeeded | `13-Phone_Change_Contract.md`, "Safety rules" |
| The execution outcome is a separate field | `OperationalRequest.outcome_status` = `NOT_ATTEMPTED / PENDING / SUCCEEDED / FAILED / UNKNOWN` |
| The rejection *endpoint* is not public | `13-Phone_Change_Contract.md`: *"a rejection path ... remain[s] to be specified"* |

Because of the last two rows, the workflow status and the outcome status are
**separate fields** and never advance together. This also matches the error
category split used by the platform: a workflow rule violation is
`business_rejection`, whereas an unresolved CBA write is `unknown_outcome`.

## 2. States

```text id="wfstates1"
PENDING_APPROVAL ──approve───▶ APPROVED   (terminal)
                 ──reject────▶ REJECTED   (terminal)
                 ──withdraw──▶ CANCELLED  (terminal, maker only)
                 ──assign────▶ PENDING_APPROVAL (status unchanged)
```

| State | Terminal | Meaning |
|---|---|---|
| `PENDING_APPROVAL` | no | Created by a maker; awaiting a decision by a different eligible person |
| `APPROVED` | yes | Authorised for execution by the adapter. Does not imply the write succeeded |
| `REJECTED` | yes | Declined by a checker, with a recorded justification |
| `CANCELLED` | yes | Withdrawn by the maker before any decision. Not a rejection; no operation is created |

Only four states exist. Execution progress is **not** modelled here: it belongs
to `outcome_status` and to the operation record (B15, which is CBA-gated).

`OPERATIONALREQUEST.STATUS` is now a closed enum in the OpenAPI. Narrowing a
previously free-form string is a breaking change under
`09-OpenAPI_Governance.md` §35, which is acceptable here only because the
contract is `-draft` and no endpoint is implemented; the spec version was
therefore bumped.

## 3. Commands and rules

Commands: `assign`, `approve`, `reject`, `withdraw`. Each carries
`expectedVersion` and an `at` timestamp (the module never reads a clock). Every
successful command increments `version` by exactly one — this is the optimistic
lock.

Two layers, one entry point (`handleWorkflowCommand`):

1. **Authorization** — `authorizeWorkflowAction`, evaluated first.
2. **State rules** — `apply`, only reached once authorization passes.

State rules are then applied in this fixed order, so a stale command always fails
the same way regardless of any other defect:

1. **Optimistic lock** — `expectedVersion !== version` ⇒ `version_conflict`.
2. **Terminal state** — a decided request rejects every command ⇒ `invalid_transition`.
3. **Maker/checker rules**:
   - `withdraw` requires `actor === makerSubject`, else `not_the_maker`;
   - `approve`/`reject` require `actor !== makerSubject`, else `self_approval_forbidden`,
     and a non-blank `decisionNote`, else `decision_note_required`.
4. **Apply** — set the new status, `version + 1`, `updatedAt`, and (for a decision
   or withdrawal) `decidedAt`, `decidedBy`, `decisionNote`. `outcomeStatus` is
   deliberately left untouched.

`assign` is allowed only while `PENDING_APPROVAL`; assigning never changes the
workflow status.

Authorization ordering is deliberate: an unauthorized caller is told only that
they are unauthorized, and learns nothing about the request's version or state.

## 4. Authorization

| Action | Capability | Additional requirement |
|---|---|---|
| `approve`, `reject` | `workflow.approve` | tenant + branch scope; actor ≠ maker |
| `assign` | `request.assign` | tenant + branch scope |
| `withdraw` | *(none)* | tenant + branch scope; actor = maker |

Scope rules are the B08a rules, reused rather than re-implemented:
`tenantAllowed` (§22) and `branchAllowed` (§20, empty scope = unrestricted;
a tenant-less platform principal needs `platform.cross_tenant`).

B04a added `request.assign` to the permission catalog. Assignment no longer
borrows `case.assign`: authority over a case is not automatically authority over
an operational request. The provisional `staff.operations_manager` role receives
both capabilities because it is the reviewed example role for both queues.

## 5. Error mapping

| Domain code | API code | Category | HTTP |
|---|---|---|---|
| `missing_permission` | `BANKOS_AUTH_PERMISSION_DENIED` | `authorization` | 403 |
| `tenant_mismatch` | `BANKOS_AUTH_TENANT_MISMATCH` | `authorization` | 403 |
| `out_of_scope_branch` | `BANKOS_AUTH_PERMISSION_DENIED` (detail `out_of_scope_branch`) | `authorization` | 403 |
| `not_the_maker` | `BANKOS_AUTH_PERMISSION_DENIED` (detail `not_the_maker`) | `authorization` | 403 |
| `version_conflict` | `BANKOS_RESOURCE_VERSION_CONFLICT` | `conflict` | 409 |
| `invalid_transition` | `BANKOS_INVALID_STATE` | `business_rejection` | 409 |
| `self_approval_forbidden` | `BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN` | `business_rejection` | 409 |
| `decision_note_required` | `BANKOS_VALIDATION_ERROR` (`field: decision_note`) | `validation` | 400 |

Every API code is pre-existing in `03-Error_Model.md`; no new `BANKOS_*` code is
introduced. The two scope-related denials share the documented
`BANKOS_AUTH_PERMISSION_DENIED` code and are distinguished by an error detail.

## 6. SLA

A request carries `slaDueAt`, computed as `createdAt + slaDurationMs`. The
duration is **supplied by the caller**: it is an institution policy, so this
design does not default it. `isOverdue` is **informational only** — nothing is
auto-rejected, auto-escalated or auto-assigned. An automatic adverse outcome
about a customer would need its own approved control design, which does not exist
yet.

## 7. Reviewed decisions (2026-10-18)

The first draft asked five questions. Each was reviewed and answered:

| # | Question | Decision |
|---|---|---|
| Q1 | Are `APPROVED`/`REJECTED` the right status names? | **Keep the names, and make the enum contractual.** `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CANCELLED` are now a closed enum on `OperationalRequest.status`, and `outcome_status` is returned alongside so approval cannot be misread as execution. |
| Q2 | Should a maker be able to withdraw? | **Yes, while `PENDING_APPROVAL` and only as the maker.** Withdrawal ⇒ `CANCELLED`, a terminal state that creates no operation. Added to the contract as `withdrawPhoneChangeRequest`. At the time of this review the public *rejection* endpoint stayed unexposed; B04a later specified it for design review without implementing it (§11). |
| Q3 | What happens on SLA breach? | **Informational only.** Flag and report; no automatic action. Escalation, if wanted, becomes its own ticket with a control design. |
| Q4 | What makes a checker "eligible"? | **Capability + tenant and branch scope + not the maker.** Enforced in one pure function reused by the worker. A per-request-type named checker *group* is real policy but is not modelled yet, so it is not invented here. |
| Q5 | Is maker ≠ checker a subject comparison? | **Yes, for now.** Comparing the authenticated subject blocks the normal case. One human holding two identities would still defeat it; that needs identity linkage we do not have, so it is recorded as a known control gap, not implied to be covered. |

### Still open after this review

1. ~~Should `assign` use a dedicated `request.assign` capability?~~ **Answered by
   B04a:** yes. The catalog and the provisional manager role now contain it.
2. ~~Should the public rejection endpoint exist?~~ **Specified by B04a for design
   review.** B04a.1 implements the read-only detail and queue routes and B04a.2
   implements the reviewed maker withdrawal command. The rejection mutation route
   remains unimplemented and still requires product/integration review.
3. Which identity-linkage capability closes the Q5 gap, and is it a B08b/Keycloak
   concern?
4. SLA escalation policy and its control design, if it is wanted at all.
5. The provisional role matrix is still not an approved institutional matrix.

## 8. Durability and the optimistic lock (B13b)

The rules in this document are pure, so they cannot enforce concurrency: two
`apply()` calls over the same snapshot both succeed. Exclusivity is supplied by
the store, which writes every transition as a compare-and-swap:

```sql
UPDATE operational_request
   SET ..., version = version + 1
 WHERE id = $1 AND tenant_id = $2 AND version = $3
```

Zero rows updated means another writer won, and the caller reports
`BANKOS_RESOURCE_VERSION_CONFLICT` rather than overwriting a decision someone
else made. `command.expectedVersion` expresses the caller's view (rejecting a
stale client); the `WHERE version` guard closes the window between the load and
the write. Both are needed and neither replaces the other.

The store also refuses to write a decision or assignment whose actor has no
`staff_user` row, rather than silently persisting `decided_by = NULL` and losing
the audit trail of who acted (`unknown_actor`).

## 9. Deliberately out of scope

- HTTP approval, rejection and request-creation command handlers. B04a specifies
  the rejection contract; B04a.1 implements the read-only detail and queue routes,
  and B04a.2 implements maker withdrawal. Approval, rejection and creation remain
  unmounted.
- Execution and outcome transitions (`outcome_status`, operation lifecycle) —
  B15, and blocked on CBA contract probes.
- Notification triggers, recipient selection and consent — B27b.2 and **D16**.
- Retention of audit or outbox evidence — **D15**.

The original B13 scope also excluded audit and outbox emission. **B13c** adds
them to the existing durable transitions; it does not add the missing HTTP
command path.

## 10. Audit and event emission (B13c)

`createRequestWorkflowRepository().commit()` now writes the compare-and-swap
update, one append-only audit event and one transactional outbox event in **one
database transaction**. If either evidence write fails, the decision rolls back.
The outbox row is intent only; publication is the existing B14b publisher's job.

| Command | Audit action | Outbox event type |
|---|---|---|
| `assign` | `request.assigned` | `workflow.instance.assigned` |
| `approve` | `request.approved` | `workflow.instance.approved` |
| `reject` | `request.rejected` | `workflow.instance.rejected` |
| `withdraw` | `request.withdrawn` | `workflow.instance.withdrawn` |

The names follow the documented `<domain>.<entity>.<past-tense-action>` pattern
and the documented `request.approved` audit example. They are a **pilot
contract**, not a statement of production banking policy.

Audit details:

- tenant scope, `BUSINESS_CONTROL`, outcome `SUCCEEDED`;
- actor is the authenticated command actor, stored as a subject;
- resource type `OPERATIONAL_REQUEST`, resource id = request id;
- before/after state is limited to status, version, assignee and outcome status;
- `reason` carries the decision note for a decision or withdrawal;
- `request_id` is the request id; correlation falls back to it when the command
  supplies none;
- `workflow_instance_id` is null because this pilot model has no
  `workflow_instance` row for an `operational_request`.

Outbox details:

- aggregate type `OPERATIONAL_REQUEST`, aggregate id = request id;
- event version `1.0`, producer `tovaryn-api`;
- payload is limited to `request_id`, `status`, `version` and `outcome_status`;
- the decision note, phone values and recipient data are not in the payload.

Assignment is audited because it is a material workflow change even though the
workflow status stays `PENDING_APPROVAL`. A concurrent approval race writes
exactly one state transition, one audit event and one outbox event; the loser
writes none.

## 11. HTTP contract (B04a)

B04a adds the design-first request/approval contract to
`schemas/openapi/mvp-read-and-status.openapi.json`. B04a.1 implements the
read-only detail and queue half; B04a.2 implements maker withdrawal. Approval,
rejection and request creation remain unimplemented.

### Commands

| Operation | Method and path | Permission | Result | Status |
|---|---|---|---|---|
| `approvePhoneChangeRequest` | `POST /api/v1/phone-change-requests/{requestId}/approve` | `workflow.approve` | `202`, operation id, request version | Contract only; blocked on B15 |
| `rejectPhoneChangeRequest` | `POST /api/v1/phone-change-requests/{requestId}/reject` | `workflow.approve` | `200`, `REJECTED`, request version, no operation | Contract only; review required |
| `withdrawPhoneChangeRequest` | `POST /api/v1/phone-change-requests/{requestId}/withdraw` | maker/object controlled | `200`, `CANCELLED`, request version, no operation | Implemented (B04a.2) |

All three bodies require `expected_version`, matching the optimistic lock the
store already enforces. A stale version is a `409`; the route must not silently
substitute the current version. Rejection and withdrawal are synchronous because
they create no downstream operation; approval is `202` because it authorizes
execution.

### Withdrawal (B04a.2)

Withdrawal is implemented in `apps/api/src/http/request-command-routes.ts` and
`apps/api/src/persistence/request-command-service.ts`.

- It is authenticated but deliberately has no static permission middleware: the
  reviewed rule is object-controlled. The domain re-checks tenant scope, branch
  scope and that the actor is the maker. A checker or any other subject receives
  `BANKOS_AUTH_PERMISSION_DENIED` with `not_the_maker`, not a generic permission
  error.
- `expected_version` is required. A stale value is `409`
  `BANKOS_RESOURCE_VERSION_CONFLICT`; a terminal request is `409`
  `BANKOS_INVALID_STATE`. Only `PENDING_APPROVAL` may move to `CANCELLED`.
- `Idempotency-Key` is required (8–255 characters). The fingerprint covers the
  tenant, request id, `expected_version` and the normalized optional reason.
  Reusing a key with a different body is `409`; a same-key replay returns the
  original terminal state without a second state change, audit event or outbox
  event.
- The state change, `request.withdrawn` audit event, `workflow.instance.withdrawn`
  outbox event and `COMPLETED` idempotency record commit in one transaction. A
  failed command rolls the claim back, so a retry is a fresh attempt, not a
  false replay.
- The receipt is `request_id`, `status: CANCELLED`, `request_version` and
  `correlation_id`. No operation row is created and `outcome_status` stays
  `NOT_ATTEMPTED`. The outbox payload is the minimal
  `{request_id,status,version,outcome_status}` envelope and never carries the
  maker's reason.
- Idempotency retention remains **D11/D15**; the record is retained with no
  invented expiry. A duplicate while the original is still running is refused as
  `409 BANKOS_INVALID_STATE` because the endpoint contract defines no `202`
  response. That differs from §12's optional 202 form and is an open contract
  note, not a settled policy.

### Read routes (B04a.1)

The read-only half is implemented in
`apps/api/src/http/request-routes.ts` against the
`RequestReadStore` seam. Neither route mutates a request or starts an operation.

| Operation | Method and path | Permission | Result |
|---|---|---|---|
| `getOperationalRequest` | `GET /api/v1/operational-requests/{requestId}` | `request.view` | `200`, request state and optional latest operation reference, plus the request type, version and maker. The customer reference and masked command also need `customer.read` |
| `listOperationalRequests` | `GET /api/v1/tenants/{tenantId}/operational-requests` | `request.view` | `200`, bounded queue page |

Detail:

- Branch scope applies: a request outside the caller's branches is refused.
- The approve, reject, assign and withdraw routes each serve one request type and
  answer `404` for any other type, before any idempotency replay.
- The tenant is the authenticated principal's tenant; the path has no tenant
  parameter. A tenant-less platform principal receives a tenant-scope refusal
  because the contract gives it no way to name the owner. The queue path remains
  available to a cross-tenant principal with `platform.cross_tenant`.
- The response is exactly the merged `OperationalRequest` projection: id,
  workflow status, outcome status, timestamps, optional `resolved_at`,
  `evidence_reference`, and the latest operation's `operation_id` /
  `external_reference`. Customer/account references, decision notes and evidence
  text are not selected.
- A malformed id is a `400`; a missing or other-tenant request is a `404` (the
  store is tenant-scoped, so existence is not disclosed).
- The merged detail schema has no `version` field. This document does not invent
  one; command clients obtain `expected_version` from the queue item. See the
  B04a.1 issue for this contract gap.

Queue:

- The URL tenant must match the authenticated tenant unless the caller has the
  explicit `platform.cross_tenant` capability.
- Filters are workflow status, outcome status, request type, assignee and
  customer reference. Unknown query parameters and out-of-contract values are
  `400`. Filtering by customer also needs `customer.read` (`403` without it) and
  returns only requests in the caller's branches or in no branch.
- The page is bounded to 1–100 items, default 25. Ordering is `created_at` then
  `id`, oldest first. The cursor is opaque base64url over the last sort key and
  carries no tenant id.
- The response exposes only TOVARYN-owned queue metadata: id, request type,
  workflow status, outcome status, version, assignee, maker, timestamps and SLA
  due date. `customer_reference` and `applicant_name` are added for a caller with
  `customer.read`, and left out for a request in a branch they cannot open. It
  never includes account references, operation references, evidence or raw CBA
  data. It starts no operation and never presents an
  `UNKNOWN` outcome as final.

### Deliberate omissions

- No CBA product/account fields, customer queue or onboarding/savings specifics
  (B04b stays behind B03).
- No operation creation or lifecycle; B15/B17 own that.
- No notification trigger or recipient selection; **D16** owns consent.
- No approval, rejection or request-creation route. Withdrawal is implemented in
  B04a.2; the rejection contract still requires product/integration review before
  its mutation route is implemented, and approval additionally needs B15.
