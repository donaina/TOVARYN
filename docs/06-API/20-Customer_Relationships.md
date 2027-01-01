---
id: BOS-API-CRM-001
title: Customer Relationships API
version: 0.1.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2027-01-01
---

# TOVARYN Customer Relationships API

Step 1 of [CRM r1](../11-Build-Packs/crm/r1/README.md): who looks after a customer, and notes
about them. There are no screens yet. Use made-up data only.

## Operations

| To | Call | Needs |
| --- | --- | --- |
| See the note categories | `GET /crm-codes` | `crm.view` |
| See which branch looks after a customer | `GET /customers/{customerId}/relationship` | `crm.view` |
| Read notes, newest first | `GET /customers/{customerId}/notes` | `crm.view` |
| Write a note | `POST /customers/{customerId}/notes` | `crm.record` |
| Read a restricted note | `POST /crm-notes/{noteId}/open` | `crm.view` |
| Withdraw a note | `POST /crm-notes/{noteId}/withdraw` | To be its author, with `crm.record`; or `crm.assign` |

Paths start with `/api/v1/tenants/{tenantId}`. All but the first also need `customer.read`.
No call can set the branch that looks after a customer yet: that is step 2.

## Who sees a note

1. The caller's profile has the branch where it was written, or the branch that looks after
   the customer now. `crm.all_branches` reaches every branch. A profile with no branch
   reaches none. The check starts when the institution's first branch is loaded.
2. A **restricted** note is also limited to its author and holders of `crm.view_restricted`.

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

## Who opened a customer

`GET /api/v1/customers/{customerId}` records each opening as `customer.opened`, with the
result: `shown`, `not_found`, `not_read` (the core banking system failed) or
`missing_permission`. **If it cannot be recorded, the customer is not shown** (503); an API
without a database therefore opens none.

The `relationship` call is recorded apart, as `customer.relationship_opened`. Listing
accounts or notes, and searching, are not recorded by themselves.

The audit trail holds the customer's number and the note's ID, never a name or text.
