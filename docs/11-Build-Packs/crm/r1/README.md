---
id: BOS-IMPL-BUILD-PACK-CRM-R1
title: CRM release contract pack — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-02
---

# CRM release contract pack — r1

> **Design decisions accepted by the owner on 2027-01-01, for made-up data only. Nothing is built.**
> No independent product, security, data or operations review has taken place.

## What staff will be able to do

Today staff can find a customer by name and see their accounts, cases, requests and
documents. This release adds what the institution knows about the relationship:

- **Notes** about a customer, with sensitive ones hidden from most staff.
- **A relationship manager** for a customer, with the history of who came before.
- **My customers:** the list of customers someone looks after.
- **Contacts:** a record of calls, visits and letters, and what was said.
- **Planned contacts:** who will call or meet the customer, and when.
- **One timeline** of everything that happened with a customer.
- **Leads:** people who may become customers.
- **Opportunities:** products a customer may want.
- **A page that still works** when the core banking system is down.

**Nothing here changes an account.** A won opportunity opens nothing, moves no money and
approves nobody. TOVARYN sends no message to a customer or a lead.

## Scope and trace

- **Wave:** W5, building on the W2 customer pages. **PRD:**
  `docs/03-Modules/CRM_and_Customer_360_PRD.md`.
- **Owner:** Engineering Lead. The product, security, data and operations reviewers are not yet named.
- **Personas:** operations officer (records, looks after customers), operations manager
  (assigns, sees their branches' work).
- **Depends on:** D02 (core banking contract), D06 (role matrix), D07 (consent), D15
  (retention), D16 (messages), D29 (each country's rules), and the
  [cases](../../case-management/r1/README.md) and
  [documents](../../document-management/r1/README.md) modules.

| Requirement (`BANKOS-CRM-`) | Today | In r1 | Contract operation | Proof |
|---|---|---|---|---|
| 101 identifier | Core number only | One record per customer and source system | `getCustomerRelationship` | Same number in two sources stays apart |
| 110, 111 search | By name | Unchanged | | See "Blocked" below |
| 120 to 122 profile | Built | Works when the core is down | `getCustomerRelationship` | Core unavailable: TOVARYN's parts still load |
| 130, 131 timeline | No | Type, dates and person | `listCustomerTimeline` | Nothing shown that its own page would hide |
| 140 relationship manager | No | Yes, with history | `assignRelationshipManager` | Two managers assign at once: one wins |
| 141 portfolio | No | Yes | `listPortfolio` | Another branch's customers left out |
| 142 notes | No | Category and two levels | `addNote`, `openRestrictedNote`, `withdrawNote` | Denied everywhere a note can appear |
| 150 to 152 leads | No | Yes | `createLead`, `convertLead` | Converted once; the trail stays |
| 160 to 162 opportunities | No | Yes, no probability | `createOpportunity`, `closeOpportunity` | Exact amounts; currencies never added |
| 170, 171 appointments | No | As planned contacts | `planContact`, `finishPlannedContact` | Finishing twice records one contact |
| 180, 181, 190 to 193 cases, complaints | Built in cases | Unchanged | | |
| 200, 201 service requests | Built | Unchanged | | |
| 210 documents | Built, off on the server | Unchanged | | |
| 220 communication history | No | What staff record | `recordContact` | Never shown as sent by TOVARYN |
| Section 29 reporting | No | Counts on screen | `getCrmSummary` | Totals equal the rows |
| Section 30 audit | Openings not recorded | Recorded | `getCustomer` | One audit row for each opening |

**Left out of r1:** customer types (102), duplicate detection (112), missing and expiring
documents (211, 212), sending messages and preferences (221, 222), the inbox (230, 231),
segments (240, 241), surveys (250, 251), retention and collections work (260 to 270),
health scores (280, 281), recommendations and AI (290 to 302), the journey view (310),
exports, and moving many customers to a new manager at once.

**Blocked, not guessed:** finding a customer by phone, email or account number. The
deployed core banking version filters by name only (probed in #140). It needs its own
probe of another route first (D02).

## Journeys

1. A customer calls about a loan. An officer opens their page, records the call and plans a
   call back on Tuesday. On Tuesday it is on the officer's Home page.
2. A manager gives a customer to a relationship manager, with a reason. The customer appears
   in that person's list, and the earlier manager stays in the history.
3. An officer learns a customer is seriously ill. They write a restricted note. A colleague
   on the same page does not see that it exists.
4. A customer of the north branch visits the south branch. The south officer writes a note.
   Both branches can read it.
5. Someone asks about an account at an event. An officer records them as a lead, and that
   they agreed to be contacted. Later they become a customer, and the lead is linked to them.
6. A customer may want a savings product. An officer records the opportunity, moves it
   through the institution's stages, and closes it as won or lost, with a reason.
7. The core banking system is down. The page says so, and still shows notes, contacts,
   cases and the timeline.
8. A note was written on the wrong customer. Its author withdraws it, with a reason.

## Authority and trust

- **The core banking system owns** who the customer is, their accounts, balances and status.
  TOVARYN shows those with their source and time, and never writes them here.
- **TOVARYN owns** notes, contacts, planned contacts, relationship managers, leads and
  opportunities.
- **Institution and branches** come from the verified token, never from the request alone.
- A customer number is checked with the core banking system the first time something is
  recorded about them. If it cannot answer, nothing is recorded.

```text
Browser -> Caddy -> web (session, same-origin check) -> API -> PostgreSQL (CRM records)
                                                        |  -> core banking adapter (read only)
                                                        | permission, institution,
                                                        | may this person see this record
```

No new container or background job.

## The rest of this pack

- [Permissions](permissions.md)
- [States and rules](state-machine.md)
- [Data](data.md)
- [HTTP contract](integrations.md)
- [Screens, threats and operations](security-and-operations.md)

## Decisions

Decided by Ayoola Aina, Owner, 2027-01-01, for made-up data only. All eight as recommended.
A pilot institution decides each one again.

| # | Question | Accepted answer | Why | Applies to |
|---|---|---|---|---|
| 1 | Are leads and opportunities in this release? | Yes, in a simple form, as the last build step before the screens | The PRD put them off for its first version; the build program asks for them in W5. Last, so they can be dropped without waste | Step 4 |
| 2 | Who sees a note, contact or opportunity? | Staff of the branch where it was written, and of the branch that looks after the customer. Others only if their profile allows it | Follows your rule for cases, without hiding a visit from the customer's own branch. The name and accounts stay open to every branch, as today | Step 1 |
| 3 | Who sees a restricted note? | Its author, the customer's relationship manager, and managers | It is for sensitive circumstances, such as illness. A suspicion belongs in a restricted case instead | Step 1 |
| 4 | Can a note be changed or removed? | No. It can be withdrawn, with a reason: kept, but only managers can still read it | A record people can rewrite proves nothing, and no deletion rule is approved (D15) | Step 1 |
| 5 | May TOVARYN keep a copy of a customer's name? | Yes, the name only, with the time it was read | "My customers" would otherwise ask the core banking system once for every row, and be empty when it is down | Step 2 |
| 6 | What may be kept about a lead? | Name, one phone or email, what they want, and how they agreed to be contacted. No identity numbers | These are people with no account who may never open one. Less is safer | Step 4 |
| 7 | Does TOVARYN send reminders or invitations? | No. Planned contacts show on Home and the customer's page | Channels and consent are open (D16) | Step 3 |
| 8 | Which categories, sources, stages and reasons exist? | None built in. A made-up set for testing only | They differ by institution | Real use |

## Build order

One issue and one pull request each:

1. The customer record, who sees what, notes, and recording who opened a customer.
2. Relationship managers, "My customers", and the page when the core banking system is down.
3. Contacts, planned contacts and the timeline.
4. Leads, opportunities and the summary.
5. Screens, and the made-up lists for the synthetic server.

## Acceptance

| Gate | Exercise | Result | Reviewer and date |
|---|---|---|---|
| R0 design | Owner decides; named reviewers read this pack | Decisions accepted for made-up data. Independent review NOT RUN | Ayoola Aina, Owner, 2027-01-01 (decisions only) |
| R1 merge | Lint, types, all tests, build, migration from empty and from the one before | Steps 1 (#221), 2 (#223) and 3 (#225): passed on the developer's computer. Steps 4 and 5 NOT RUN | |
| R2 integration | Denial, duplicate and same-moment tests; core banking down and slow | Steps 1 to 3: denial, duplicate, same-moment and "no answer" tests passed with a stand-in for the core. The deployed core NOT RUN | |
| R3 synthetic release | The eight journeys, restore, list and timeline speed with realistic volume | NOT RUN | |
| R4 institution pilot | D01, D06, D07, D15, D16, D29, D30 and named owners | BLOCKED | |
