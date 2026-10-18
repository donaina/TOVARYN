---
id: BOS-API-WF-001
title: TOVARYN Request Approval Workflow State Machine
version: 0.1.0
status: Proposed
owner: API Platform & Architecture
category: API
parent: TOVARYN MVP Contract Baseline
last_updated: 2026-10-18
---

# Request Approval Workflow State Machine

> **Status: Proposed.** This document records a **pilot design decision**, not a
> settled contract. The MVP OpenAPI describes `OperationalRequest.status` as
> *"Workflow status; exact state machine remains a pilot design decision."*
> Ticket **B13a** has to make that decision; this document makes it explicit so
> that a human can review it rather than discover it in code. Nothing here is
> approved for production.

## 1. Contractual anchors

This design adds no vocabulary of its own where the contract already has some.

| Fact | Source |
|---|---|
| The initial workflow status is `PENDING_APPROVAL` | `PhoneChangeRequestReceipt.status` is `const "PENDING_APPROVAL"` |
| A decision requires a justification | `PhoneChangeApproval.decision_note`, `minLength: 1` |
| The workflow status is free-form pending this decision | `OperationalRequest.status` description |
| Approval authorizes execution; it does **not** assert the CBA write succeeded | `13-Phone_Change_Contract.md`, "Safety rules" |
| The execution outcome is a separate field | `OperationalRequest.outcome_status` = `NOT_ATTEMPTED / PENDING / SUCCEEDED / FAILED / UNKNOWN` |
| The rejection *endpoint* is not public | `13-Phone_Change_Contract.md`: *"a rejection path ... remain[s] to be specified"* |

Because of the last two rows, the workflow status and the outcome status are
**separate fields** and never advance together. This also matches the error
category split used by the platform: a workflow rule violation is
`business_rejection`, whereas an unresolved CBA write is `unknown_outcome`.

## 2. States

```text id="wfstates1"
PENDING_APPROVAL  ──approve──▶  APPROVED   (terminal)
                  ──reject───▶  REJECTED   (terminal)
                  ──assign───▶  PENDING_APPROVAL (unchanged status)
```

| State | Terminal | Meaning |
|---|---|---|
| `PENDING_APPROVAL` | no | Created by a maker; awaiting a decision by a different eligible person |
| `APPROVED` | yes | Authorised for execution by the adapter. Does not imply the write succeeded |
| `REJECTED` | yes | Declined by a checker, with a recorded justification |

Only three states exist. Execution progress is **not** modelled here: it belongs
to `outcome_status` and to the operation record (B15, which is CBA-gated).

## 3. Commands and rules

Commands: `assign`, `approve`, `reject`. Each carries `expectedVersion` and an
`at` timestamp (the module never reads a clock). Every successful command
increments `version` by exactly one — this is the optimistic lock.

Rules are applied in this fixed order, so a stale command always fails the same
way regardless of any other defect:

1. **Optimistic lock** — `expectedVersion !== version` ⇒ `version_conflict`.
2. **Terminal state** — a decided request rejects every command ⇒ `invalid_transition`.
3. **Maker ≠ checker** — `actor === makerSubject` ⇒ `self_approval_forbidden`.
4. **Justification** — a blank/whitespace `decisionNote` ⇒ `decision_note_required`.
5. **Apply** — set the new status, `version + 1`, `updatedAt`, and (for a
   decision) `decidedAt`, `decidedBy`, `decisionNote`. `outcomeStatus` is
   deliberately left untouched.

`assign` is allowed only while `PENDING_APPROVAL`; assigning never changes the
workflow status.

## 4. Error mapping

| Domain code | API code | Category | HTTP |
|---|---|---|---|
| `version_conflict` | `BANKOS_RESOURCE_VERSION_CONFLICT` | `conflict` | 409 |
| `invalid_transition` | `BANKOS_INVALID_STATE` | `business_rejection` | 409 |
| `self_approval_forbidden` | `BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN` | `business_rejection` | 409 |
| `decision_note_required` | `BANKOS_VALIDATION_ERROR` (`field: decision_note`) | `validation` | 400 |

All four codes are pre-existing in `03-Error_Model.md`; B13a invents none.

## 5. SLA

A request carries `slaDueAt`, computed as `createdAt + slaDurationMs`. The
duration is **supplied by the caller**: it is an institution policy, so this
decision does not default it. `isOverdue` is informational only in B13a; nothing
is auto-rejected or auto-escalated, because that would be an automatic outcome
decision that needs its own approved control design.

## 6. Deliberately out of scope

- The public rejection endpoint (the contract leaves it unspecified; the state
  exists so the governed workflow service can demonstrate rejection internally).
- Execution and outcome transitions (`outcome_status`, operation lifecycle) —
  B15, and blocked on CBA contract probes.
- Persistence, optimistic-lock storage, idempotency and the outbox — B13b/B14.
- Audit emission — B12.

## 7. Open questions for review

1. Are `APPROVED`/`REJECTED` the right workflow status names for
   `OperationalRequest.status`, or should the contract be extended instead?
2. Should a withdrawal/cancellation path exist, and who may withdraw?
3. Is SLA breach a hard blocker, an escalation trigger, or purely informational
   once real policy arrives?
4. Must the approver be a member of a specific checker group, or is any
   permitted non-maker sufficient?
