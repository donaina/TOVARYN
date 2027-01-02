---
id: BOS-API-CRM-001
title: Customer Relationships API
version: 0.1.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2027-01-02
---

# TOVARYN Customer Relationships API

Steps 1 to 3 of [CRM r1](../11-Build-Packs/crm/r1/README.md): who looks after a customer, notes,
contacts, planned contacts and the timeline. The only screen so far is the customer page when the core banking system is down.
Use made-up data only.

## Operations

| To | Call | Needs |
| --- | --- | --- |
| See the note categories and contact methods | `GET /crm-codes` | `crm.view` |
| See who looks after a customer | `GET /customers/{customerId}/relationship` | `crm.view` |
| Say who looks after a customer | `POST /customers/{customerId}/relationship/assign` | `crm.assign` |
| See "My customers" | `GET /portfolio` | `crm.view`; for a colleague's, also `crm.assign` |
| Read notes, newest first | `GET /customers/{customerId}/notes` | `crm.view` |
| Write a note | `POST /customers/{customerId}/notes` | `crm.record` |
| Read a restricted note | `POST /crm-notes/{noteId}/open` | `crm.view` |
| Withdraw a note | `POST /crm-notes/{noteId}/withdraw` | To be its author, with `crm.record`; or `crm.assign` |
| Read contacts, latest first | `GET /customers/{customerId}/contacts` | `crm.view` |
| Record a contact | `POST /customers/{customerId}/contacts` | `crm.record` |
| Withdraw a contact | `POST /crm-contacts/{contactId}/withdraw` | As for a note |
| Plan a contact | `POST /customers/{customerId}/planned-contacts` | `crm.record` |
| See planned contacts, earliest first | `GET /planned-contacts` | `crm.view` |
| Move one, or give it to someone else | `POST /planned-contacts/{plannedContactId}/change` | `crm.record` |
| Say how one ended | `POST /planned-contacts/{plannedContactId}/finish` | `crm.record` |
| See everything that happened | `GET /customers/{customerId}/timeline` | `crm.view` |

Paths start with `/api/v1/tenants/{tenantId}`. All but the first also need `customer.read`.

## Who looks after a customer

- One branch, and one relationship manager or none. Each change needs a reason, starts at
  once, and closes the earlier period. The history is kept; the timeline shows it.
- **If a branch already looks after the customer, it must be on the caller's profile.** A
  customer of no branch can be given by any manager who has a branch. The new branch may be any
  active one.
- **The new branch then sees every ordinary note, contact and planned contact, old ones too.**
- Send the `version` last read as `expected_version`. Of two changes at once, one gets 409.
- `manager_subject` must always be sent; null means no relationship manager.
- TOVARYN cannot read a colleague's profile. It does not check that the relationship manager
  has the customer's branch or may open customers.
- **My customers** lists all of the caller's own, whatever their branch. A manager sees those
  of a colleague in the manager's own branches only. It is ordered by name.

`name` is a copy, read from the core banking system at `name_as_of`. It is taken with the
first record about a customer and refreshed after each opening. If that refresh fails, the
customer is still shown and the copy keeps its older date. It decides nothing.

## Who sees a note

1. The caller's profile has the branch where it was written, or the branch that looks after
   the customer now. `crm.all_branches` reaches every branch. A profile with no branch
   reaches none. The check starts when the institution's first branch is loaded.
2. A **restricted** note is also limited to its author, the customer's relationship manager
   now, and holders of `crm.view_restricted`.

Anything else is left out of lists and not counted, and answers 404 by its ID.

A restricted note appears in the list with its author and time only. Its text needs the
`open` call, so that each reading is recorded, and each refused attempt.

## Writing and withdrawing

- The first record about a customer is made only when the core banking system confirms the
  number exactly as written. "No such customer" is 404; no answer is 503 and nothing is
  saved. After that, notes work while the core banking system is down.
- The note takes the writer's branch. Someone with several must send `branch_code`.
- Once the institution has an active category, a note needs one.
- Writing a note does not decide which branch looks after the customer.
- **A note cannot be changed or deleted.** It can be withdrawn with a reason. Then others see
  that a note was withdrawn, but not its text or the reason; holders of `crm.view_restricted`
  still read it. A withdrawn restricted note is hidden from everyone else, its author too.

## Contacts

**TOVARYN sends nothing.** A contact is what staff say happened.

- It needs an active `CONTACT_METHOD`. Until an operator loads that list, no contact can be
  recorded or planned.
- `contacted_at` is when it happened, and cannot be in the future. `direction` is `INCOMING`
  when the customer made contact.
- Who sees it, its branch, the first record about a customer, and withdrawing work as for an
  ordinary note. A contact has no restricted level: sensitive words go in a restricted note.

## Planned contacts

- Who should contact the customer, when, by which method and why. There is no reminder.
- **The same branch rule applies to the person who should make it.** Someone without the branch
  does not see it, in `mine` either. TOVARYN cannot tell this when it is planned.
- While `PLANNED`, anyone who sees it and holds `crm.record` can move it, give it to someone
  else or end it. The rest cannot change.
- `DONE` needs what was said, and records the contact in the same step: `OUTGOING`, with the
  plan's own method and branch, at `contacted_at` or now. `CANCELLED` needs a reason. `MISSED` needs
  nothing. All three are final.
- `late` means its time has passed while still planned. Nothing happens by itself.
- Changes send `expected_version`. Of two at once, one gets 409, so one contact is recorded.
- At most 50 can be open for one customer, in all branches together.

## The timeline

Newest first, a page at a time, filtered by `type`, `actor_subject`, `from` (included) and `to` (not).

| Type | What | Whose rule |
| --- | --- | --- |
| `NOTE`, `CONTACT` | Written or recorded. A contact stands at the time it happened | This page |
| `PLANNED_CONTACT` | Missed or cancelled. One that was done is there as its contact | This page |
| `RELATIONSHIP` | Each new branch and relationship manager | Open to `crm.view`; the reason only to those who reach the customer's records |
| `CASE` | Opened, resolved, closed, reopened | `case.view`, and who can see that case |
| `REQUEST` | Made, approved, rejected, withdrawn | `request.view` and the request list's branch rule, where **a profile with no branch reaches every request** |
| `DOCUMENT` | Linked now | `document.view`, and the document's own rule |

- What is hidden is left out and not counted. A restricted note has no text here.
- Cases and requests carry no text. They are matched by the customer number typed on them, which
  nobody checked, and their times and people come from the audit trail.
- The document rule asks the core banking system. If it does not answer, `unavailable` holds
  `DOCUMENT` and the rest is still shown.
- Messages and account transactions are never on it.

## Who opened a customer

`GET /api/v1/customers/{customerId}` records each opening as `customer.opened`, with the
result: `shown`, `not_found`, `not_read` (the core banking system failed) or
`missing_permission`. **If it cannot be recorded, the customer is not shown** (503); an API
without a database therefore opens none.

The `relationship` call is recorded apart, as `customer.relationship_opened`. Listing
accounts, notes, contacts, the timeline or "My customers", and searching, are not recorded by themselves.

When the core banking system fails or has no such customer, the customer page asks for the
`relationship`. With `recorded` true it shows that, the cases and the requests. Otherwise it
says that the customer could not be loaded or found, as before.

The audit trail holds numbers, IDs, people and planned times, never a name or what was written.
