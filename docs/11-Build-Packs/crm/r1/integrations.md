---
id: BOS-IMPL-BUILD-PACK-CRM-R1-INTEGRATIONS
title: CRM HTTP contract — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-02
---

# CRM HTTP contract — r1

## Core banking system

Read only, through the existing adapter: `readCustomer` and `listAccounts`. No new call, no
write, no change to the adapter.

- **Used for:** checking that a customer number exists, and the name.
- **"Not found"** means the customer does not exist. Any other failure means "not known", and
  is never treated as not found.
- **Not used:** the customer's office. The deployed version has one, but the adapter does
  not read it, and nobody has agreed that an office is a TOVARYN branch.
- **Not available:** search by phone, email or account number. See "Blocked" in the [README](README.md).

## HTTP contract

Paths start with `/api/v1/tenants/{tenantId}`. Each build step adds its operations to
`schemas/openapi/mvp-read-and-status.openapi.json` with its code, and that file is then the
exact contract. Customer paths continue `/customers/{customerId}`.

| Operation | Method and path | Body or filters | Success |
|---|---|---|---|
| `listCrmCodes` | GET `/crm-codes` | | 200, active entries |
| `getCustomerRelationship` | GET customer `/relationship` | | 200: branch, manager, since when, name copy, and whether TOVARYN has a record |
| `assignRelationshipManager` | POST customer `/relationship/assign` | `manager_subject` or null, `branch_code`, `reason`, `expected_version` | 200 |
| `listNotes`, `addNote` | GET, POST customer or lead `/notes` | `text`, `level`, `category`, `branch_code` | 200, 201 |
| `openRestrictedNote` | POST `/crm-notes/{noteId}/open` | | 200, with the text |
| `withdrawNote` | POST `/crm-notes/{noteId}/withdraw` | `reason` | 200 |
| `listContacts`, `recordContact` | GET, POST customer or lead `/contacts` | `method`, `direction`, `contacted_at`, `text`, `branch_code` | 200, 201 |
| `withdrawContact` | POST `/crm-contacts/{contactId}/withdraw` | `reason` | 200 |
| `planContact` | POST customer or lead `/planned-contacts` | `assignee_subject`, `due_at`, `method`, `purpose`, `place`, `branch_code` | 201 |
| `listPlannedContacts` | GET `/planned-contacts` | `mine`, `customer_id`, `lead_id` (step 4), `status`, `from`, `to` | 200 |
| `changePlannedContact` | POST `/planned-contacts/{id}/change` | `due_at`, `assignee_subject` | 200 |
| `finishPlannedContact` | POST `/planned-contacts/{id}/finish` | `outcome`, `text` and `contacted_at`, or `reason` | 200 |
| `listCustomerTimeline` | GET customer `/timeline` | `type`, `from`, `to`, `actor_subject` | 200, newest first, and what could not be read |
| `listPortfolio` | GET `/portfolio` | `manager_subject` (default: the caller), `branch_code` | 200 |
| `createLead`, `listLeads`, `getLead` | POST, GET `/leads`, GET `/leads/{leadId}` | Filters: `status`, `owner_subject`, `branch_code`, `source` | 201, 200 |
| `findLeads` | POST `/lead-search` | `phone` or `email`: exact match | 200 |
| `changeLead`, `assignLead`, `moveLead`, `convertLead` | POST `/leads/{leadId}/change`, `/assign`, `/status`, `/convert` | Convert: `customer_id` | 200 |
| `createOpportunity`, `listOpportunities` | POST customer `/opportunities`; GET `/opportunities` | Filters: `customer_id`, `owner_subject`, `status`, `stage`, `branch_code` | 201, 200 |
| `changeOpportunity`, `closeOpportunity` | POST `/opportunities/{id}/change`, `/close` | Close: `outcome`, `loss_reason` | 200 |
| `getCrmSummary` | GET `/crm-summary` | `from`, `to`, at most 366 days | 200 |

- The existing `getCustomer` (GET `/api/v1/customers/{customerId}`) keeps its shape, and from step 1 records
  the opening. `getCustomerRelationship` records each call apart, as `customer.relationship_opened`:
  it does not ask the core banking system, so it cannot tell whether that is down (found in step 1).
- Every change to an existing relationship, planned contact, lead or opportunity sends
  `expected_version`; 0 when a customer has no record yet. Every POST that changes something needs an `Idempotency-Key`.
- `listNotes` gives a restricted note's author and time only; its text needs
  `openRestrictedNote`, so each reading is recorded.
- The lead search is a POST so that a phone or email stays out of addresses and logs. It compares phone numbers by
  their digits; country rules are open (D08).
- Lists are paged by cursor, 25 by default and 100 at most.
- Text limits: notes and contacts 4,000 characters; reasons 1,000; purpose and place 200.

## Errors

The standard envelope: 400, 401, 403, 404, 409, 503. New codes:

| Code | Status | Meaning |
|---|---|---|
| `BANKOS_CRM_CODE_UNKNOWN` | 400 | Not on the institution's list, or retired |
| `BANKOS_CRM_BRANCH_REQUIRED` | 400 | The caller has several branches and named none |
| `BANKOS_CRM_BRANCH_NOT_ALLOWED` | 403 | The caller has no branch, or named one that is not theirs |
| `BANKOS_CRM_CUSTOMER_UNKNOWN` | 404 | The core banking system has no such customer |
| `BANKOS_CRM_CUSTOMER_UNCHECKED` | 503 | It could not say. Nothing was saved; try again later |
| `BANKOS_CRM_NOTE_NOT_FOUND` | 404 | Missing, or not visible to the caller |
| `BANKOS_CRM_CONTACT_NOT_FOUND` | 404 | The same, for a contact or planned contact |
| `BANKOS_CRM_PLAN_LIMIT` | 409 | The customer already has 50 open planned contacts |
| `BANKOS_CRM_ALREADY_FINAL` | 409 | Withdrawn, finished, converted or closed |
| `BANKOS_CRM_DO_NOT_CONTACT` | 409 | The lead asked not to be contacted |

## Events

**None in r1.** The module catalog lists customer-link and interaction events. Nothing would
read them yet, and an event about a note or a lead would copy personal information for no
purpose. The first module that needs one defines it, by ID only.

## Summary

Counted when asked, from what the caller can see, never stored: customers by relationship
manager; contacts recorded by method; planned contacts done, missed and late; leads by source
and status, and how many became customers; opportunities opened, won and lost by reason;
open value for each currency apart. Times are UTC.
