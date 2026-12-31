---
id: BOS-IMPL-BUILD-PACK-CASES-R1-STATEMACHINE
title: Case states, deadlines and closing — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-31
---

# Case states, deadlines and closing — r1

## Status

The six states and their moves stay exactly as built (`docs/06-API/16-Case_Management.md`,
section 3). There is no "pending approval" state: a resolved case is the one waiting for a check.

| Move | New condition in r1 |
|---|---|
| Any to `RESOLVED` | Complaint: also a resolution category |
| `RESOLVED` to `CLOSED` | The closing rules below |
| `RESOLVED` to `IN_PROGRESS` (sent back) | A reason |
| `CLOSED` to `IN_PROGRESS` (reopened) | A reason |

Assigning to a team does not change the status and clears the person. Assigning to a person
keeps the team. Escalating sets high priority, records who and why, and moves the case to
the type's escalation team if it has an active one. Moving to another team clears the person. It
can be done again.

Taking, giving to a team, priority and escalating are refused once a case is resolved or closed.

Moving to another branch keeps the status, priority and deadline.

Reasons are kept as internal comments marked with their purpose, so they appear in the
history. The audit trail records that a reason was given, not its text.

## Deadline

Worked out once, when the case is opened, from the type's policy at that moment. Changing
the policy later does not move open cases.

- **Starts** when the case is opened; for a complaint, when it was received.
- **Length** in hours on the clock (decision 2). No policy means no deadline, and staff may
  type one, as today. With a policy, a typed one is refused.
- TOVARYN supplies no periods.

| State | When |
|---|---|
| `ON_TRACK` | Before the warning time |
| `WARNING` | Within the type's warning hours, if it has any |
| `BREACHED` | At or after the deadline |
| `PAUSED` | Waiting for outside input, if the type allows pausing |
| `COMPLETED` | Resolved or closed; `completed_late` says whether it was late |

Worked out when read, so it is never out of date.

- **Pause:** starts on entering `PENDING_EXTERNAL_INPUT`. On leaving, the deadline moves by
  the time paused. A case already late does not pause and stays late.
- **Moving a deadline:** needs `case.deadline` and a reason, and is refused while paused,
  resolved or closed. The first deadline is kept, and the summary counts against both.
- **Reopened:** the old deadline stands, so the case may be late at once. A manager may move it.
- **Acknowledgement** of a complaint has its own deadline and never pauses.

## Tasks

`OPEN` to `DONE` or `CANCELLED`, both final. Cancelling needs a reason, and cancelling a
required task needs `case.close`, so the person working a case cannot clear their own
closing rules. No new tasks once the case is resolved. The rule that an open required task blocks
closing comes with the other closing rules, in step 4. At most 50 open tasks.

## Linked records

Another case, or an account or transaction reference, at most 50. A linked case shows on both.
Nothing can be linked or removed from a closed case, but an open case can link to a closed one.
Anything that looks like a card number is refused. By chance, about one in ten account numbers
with 13 to 19 digits and a first digit from 2 to 6 looks like one too, and cannot be linked.

## Complaints

Decided by the type, when the case is opened. Existing cases of type `CUSTOMER_COMPLAINT`
stay ordinary cases; no facts are invented for them.

- **Required to open:** category, channel, date received (not in the future), and the
  customer's words, which can never be edited. A correction is a comment.
- **Contacts:** an acknowledgement or a final answer, with method, time and a short note.
  Each is a new entry; a mistake is corrected by another entry. The time cannot be in the
  future or before the complaint arrived. None can be added to a closed case.
- **TOVARYN sends nothing** (decision 6). The screen says "Record that you told the customer".

## Closing rules

All are checked when closing. If any fail, nothing changes and the answer (409) names every one.

| Rule | Applies to |
|---|---|
| Has a resolution | All |
| No required task is open | All |
| At least one piece of evidence | Types that ask for it |
| Closed by someone other than the last resolver | Types that ask for it; all complaints |
| Final answer recorded since the case was last reopened, or a reason why there is none | Complaints |
| Acknowledgement recorded | Complaints, where the type asks for it |

A linked request with an unconfirmed change does not block closing. The screen warns, and the
change stays unconfirmed.

## Rules when things happen at once

- Every change carries the case `version`; of two changes at the same moment, one gets 409.
  Tasks, contacts and comments lock the case row, so none can slip in as it closes.
- Every changing request carries an `Idempotency-Key`. A repeat has no second effect.
- State, history, audit record and event commit together or not at all.

There is no `UNKNOWN` state here, because nothing has an effect outside TOVARYN.
