---
id: BOS-IMPL-BUILD-PACK-CRM-R1-DATA
title: CRM data design — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-02
---

# CRM data design — r1

One additive migration per build step, from `0026` (use the next free number when built).
Every table has `tenant_id`, and children reference their parent by institution and ID together.

## Tables

| Table | Holds | Rule |
|---|---|---|
| `crm_customer` | Source system, customer number, branch, relationship manager, name copy and when it was read, version | One per institution, source system and number. Created with the first record about the customer |
| `crm_assignment` | Manager, branch, from, to, reason, assigned by | One open row per customer. Append-only apart from closing it |
| `crm_note` | Category, level, text, branch, author | Text cannot change. Withdrawn by, when and why are set once |
| `crm_contact` | Method, direction, when, what was said, branch, author | As notes |
| `crm_planned_contact` | Person, when, method, purpose, place, status, outcome, the contact it became | Never deleted |
| `crm_lead` | Name, phone or email, interest, source, agreement, branch, owner, status, customer once converted | Never deleted |
| `crm_opportunity` | Customer, interest, stage, amount, currency, expected date, owner, branch, outcome, reason | Amount `numeric(19,4)`, in the API as text |
| `crm_code` | `NOTE_CATEGORY`, `CONTACT_METHOD`, `LEAD_SOURCE`, `LEAD_CLOSE_REASON`, `AGREEMENT`, `INTEREST`, `STAGE`, `LOSS_REASON`, with label, order and status | Loaded by an operator. Retired, never deleted |

- A note, contact or planned contact belongs to **one customer or one lead**; the database checks it.
- A customer's number is the core banking system's, as text. `case_record` and
  `operational_request` already hold the same number, typed by staff and not checked. The timeline
  matches on it and changes neither.
- `external_link` is not reused: it ties one request or case to what an approved write created.
- **While a list is empty,** what needs it is not offered: no methods, no contacts; no stages,
  no opportunities. A note's category is optional until one exists, so notes work at once.

## The name copy

Decision 5. Only for customers with a CRM record, and only the name. It is refreshed each time
someone opens the customer, and shown with its date when it is the only name available.
It is never used to decide anything, and never sent back to the core banking system.

## Timeline

Not a table. It is read from each source, newest first, and merged by time and ID:

| Source | Entries | Whose rule |
|---|---|---|
| CRM | Notes, contacts, planned contacts missed or cancelled, relationship manager changes, opportunities opened and closed, the converted lead | This pack |
| Cases | Opened, resolved, closed, reopened | `casesFor` |
| Requests | Made, decided, withdrawn | Request list rule |
| Documents | Linked to the customer | Document rule |

A planned contact that was done is there as the contact it became. Cases and requests are read from the
audit trail, as a case's own history is, so a case closed twice shows twice.

Each source gives at most one page, so a page costs the same however long the history.
Messages sent by TOVARYN are left out: they go only to made-up addresses today (D16). Account transactions are never shown.

## Indexes

Records by customer and time, and by lead and time; customers by manager and by branch;
planned contacts by person and time while planned; leads and opportunities by branch and status, and
by owner. Step 3 adds one on requests by customer and time, which has none today. Target, with 100,000 customers and 1,000,000
records: lists and timeline under 1 second at the 95th percentile. Measured once in step 3 on a developer's
computer, with 40,000 customers, 242,000 contacts and planned contacts, 80,000 cases and 80,000 requests: 11 ms for the timeline
and 25 ms for planned contacts, one request at a time. Not measured on the server.

## Classification

| Data | Class | Note |
|---|---|---|
| Notes, contacts, reasons, purpose | `CONFIDENTIAL` | Never in logs, audit records or AI prompts |
| Restricted notes | `RESTRICTED` | The same, and each opening recorded |
| Lead's name, phone, email | `CONFIDENTIAL` | Not in logs or addresses. Phone and email hidden in lists, shown on the lead's page |
| Name copy, relationship manager, amounts | `CONFIDENTIAL` | |
| Lists | `INTERNAL` | |

Free text is not scanned, as in cases. The card number check used for case references would
also refuse about one in ten phone numbers written with a country code. The forms ask staff
not to type card or identity numbers.

## Retention, backup and rollback

- **Nothing is deleted and no period is proposed (D15).** Proposed categories: "Customer
  relationship" and, apart from it, "Leads". A legal hold on a customer must cover both the
  records here and the converted lead.
- **Leads are the hardest case.** They are people without an account, and many countries let
  them ask to be erased. TOVARYN could not do that in r1. **No real lead may be entered until
  D07 and D15 are decided** and erasing is built.
- Covered by the existing backup and restore, which checks every table's rows.
- **Going back a release is safe:** the earlier one does not show any of these records.
  What was recorded stays in the database.
