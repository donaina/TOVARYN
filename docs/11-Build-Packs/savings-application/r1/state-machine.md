---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1-STATEMACHINE
title: Savings application state machine — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application state machine — r1

## Request/approval lifecycle (reused from B13)

This slice reuses the durable request/approval lifecycle (B13) unchanged:

```
PENDING_APPROVAL --approve (checker != maker)--> APPROVED
PENDING_APPROVAL --reject (checker != maker)--> REJECTED  [terminal]
PENDING_APPROVAL --withdraw (maker)--> CANCELLED          [terminal]
PENDING_APPROVAL --assign/reassign--> PENDING_APPROVAL    [status unchanged]
```

APPROVED authorizes downstream CBA execution but does not assert execution success.

## Preconditions

- Non-blank `decision_note` for approve/reject (1–1000 chars).
- `expected_version` optimistic locking; stale = 409, not overwrite.
- Idempotency-Key required on every mutating operation.
- Maker/checker separation enforced.

## Concurrency/version check

One durable compare-and-swap per transition. One eligible checker wins. Concurrent decisions produce one evidence pair (B13c).

## Expiry/cancellation/terminality

Withdrawal only while PENDING_APPROVAL. APPROVED/REJECTED/CANCELLED are terminal for the request lifecycle.

## Unknown path (adapter execution outcome)

`createSavingsApplication` outcomes:

| Outcome | Meaning | Next step |
|---|---|---|
| SUCCEEDED | Read-back confirmed account exists with correct client/product | Request proceeds through approval workflow; CBA write confirmed present |
| UNKNOWN | Write may have succeeded but read-back failed or contradicted | Operator enquiry by trustworthy key; never blindly replayed |
| FAILED | CBA rejected the write (HTTP error) | Returned to caller; no state change |

`PENDING` is not used for `createSavingsApplication` (the adapter never returns PENDING; it either confirms or returns UNKNOWN).

## Product catalogue states

Products are read-only from Fineract; TOVARYN does not maintain product state. `isActive` and `activationPolicy` are observed from the core bank and disclosed, not decided by TOVARYN.
