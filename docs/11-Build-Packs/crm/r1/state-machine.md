---
id: BOS-IMPL-BUILD-PACK-CRM-R1-STATEMACHINE
title: CRM states and rules — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-02
---

# CRM states and rules — r1

## Notes and contacts

`RECORDED` to `WITHDRAWN`, final.

- Writing a note does not make the writer's branch the one that looks after the customer.
- Neither can be edited; the database refuses. A correction is another entry.
- **Withdrawing** needs a reason. The text disappears for everyone except holders of
  `crm.view_restricted` who can reach it. Others see "A note was withdrawn", with no text or
  reason; for a restricted note they see nothing. The row is kept.
- A note is `STANDARD` or `RESTRICTED`, chosen when written. It cannot be changed later: withdraw it and write another.
- A contact has a method, a direction, when it happened and what was said. It cannot be in
  the future. Anything sensitive goes in a restricted note.

## Relationship manager

- A customer has one or none. Each change closes the earlier period and opens a new one,
  together, with a reason.
- A branch is required. Removing the manager keeps the branch.
- Starts now. Nothing is dated ahead or back.
- If someone leaves, their customers stay theirs until a manager gives them to others.

## Planned contacts

| From | To | Needs |
|---|---|---|
| `PLANNED` | `DONE` | What was said. Records the contact in the same step |
| `PLANNED` | `MISSED` | Nothing more |
| `PLANNED` | `CANCELLED` | A reason |

The contact takes the plan's method and branch, and is outgoing. All three are final. Moving the time or the person keeps it `PLANNED`. Past its time it
shows as late, worked out when read; nothing happens by itself.

## Leads

| From | To | Needs |
|---|---|---|
| `NEW` | `CONTACTED` | A recorded contact |
| `CONTACTED` | `QUALIFIED` | |
| `NEW`, `CONTACTED`, `QUALIFIED` | `CLOSED` | A reason from the institution's list |
| `QUALIFIED` | `CONVERTED` | A customer number that the core banking system confirms |
| `CLOSED` | `NEW` | A reason. Refused if they asked not to be contacted |

- **A lead needs a record of how they agreed to be contacted**, and when. Without it, it
  cannot be saved.
- **"Asked not to be contacted"** closes the lead, cancels its planned contacts, and cannot
  be undone. The same phone or email then gives a warning if typed again for a lead in the same branch.
- **Converting** links the lead to the customer and creates nothing in the core banking
  system. Opening an account stays with the onboarding request and its second person.
- What was recorded about the lead then shows on the customer's timeline, to those who could
  see the lead.
- A possible duplicate is pointed out only among leads the person can already see.

## Opportunities

`OPEN` to `WON`, `LOST`, `WITHDRAWN` or `EXPIRED`, all final. While open, it moves freely between the
institution's stages.

- Losing needs a reason from the institution's list.
- `EXPIRED` is chosen by a person. A passed date only shows as late.
- **Won means staff say so.** It is not checked against an account, and the page says so.
- The value is an estimate, an exact decimal with its currency. Different currencies are
  never added together.

## When the core banking system does not answer

| Action | Result |
|---|---|
| Open a customer TOVARYN has a record of | TOVARYN's parts load, with "could not be read" where accounts would be |
| Open a customer it has no record of | As today: could not be loaded |
| The timeline | Loads without documents, and says so: their rule asks the core banking system |
| Write about a customer it has a record of | Works |
| Write about one for the first time, or convert a lead | Refused (503), nothing saved |
| The core says the customer no longer exists | The page says so. Nothing is removed |

## Rules when things happen at once

- Changes to a relationship, planned contact, lead or opportunity carry a `version`; of two
  at the same moment, one gets 409.
- Every changing request carries an `Idempotency-Key`. A repeat has no second effect.
- The change and its audit record commit together or not at all.

There is no `UNKNOWN` state here, because nothing has an effect outside TOVARYN.
