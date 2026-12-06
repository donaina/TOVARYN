# Onboarding state machine — r1

This slice introduces no new state machine. It reuses the durable request/approval lifecycle (B13) and documents the transitions relevant to the J2 onboarding request.

## States

| State | Meaning | Terminal? |
|---|---|---|
| `PENDING_APPROVAL` | Request created by maker, awaiting checker decision | No |
| `APPROVED` | Checker approved; authorizes downstream CBA client-create execution | Yes (workflow) |
| `REJECTED` | Checker rejected; no downstream operation | Yes |
| `CANCELLED` | Maker withdrew while `PENDING_APPROVAL`; no downstream operation | Yes |

## Transitions

| From | To | Action | Precondition | Concurrency control |
|---|---|---|---|---|
| `PENDING_APPROVAL` | `APPROVED` | approve | actor has `workflow.approve`; actor != maker; non-blank `decision_note` (1–1000 chars); `expected_version` matches | optimistic compare-and-swap; one checker wins |
| `PENDING_APPROVAL` | `REJECTED` | reject | actor has `workflow.approve`; actor != maker; non-blank `decision_note`; `expected_version` matches | optimistic compare-and-swap |
| `PENDING_APPROVAL` | `CANCELLED` | withdraw | actor is the maker; `expected_version` matches | optimistic compare-and-swap |
| `PENDING_APPROVAL` | `PENDING_APPROVAL` | assign / reassign | actor has `request.assign`; status is `PENDING_APPROVAL` | status unchanged; new assignee recorded |

## Illegal transitions

- Approve/reject by the maker (self-approval / self-rejection) → 409 `BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN` (or equivalent).
- Approve/reject/withdraw when not `PENDING_APPROVAL` → 409 terminal/illegal state.
- Stale `expected_version` → 409, not an overwrite.
- Withdrawal by a non-maker → 403.

## Approval vs execution

Approval is a separate state from CBA execution. A `202 APPROVED` authorizes downstream execution; it does not assert the core-banking write succeeded. Execution outcome (SUCCEEDED / FAILED / UNKNOWN) is tracked on the operation and resolved by operator enquiry (B15/B17). Approval never changes `outcome_status` directly.

## Unknown path

This slice performs no CBA write. If a later slice's write times out, the operation is `UNKNOWN` until an operator enquires and resolves with evidence (B17); it is never blindly retried.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
