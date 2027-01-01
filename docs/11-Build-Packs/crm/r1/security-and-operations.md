---
id: BOS-IMPL-BUILD-PACK-CRM-R1-SECURITY
title: CRM screens, security and operations — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-01
---

# CRM screens, security and operations — r1

## Screens

One new menu item, "Relationships".

| Place | What changes |
|---|---|
| Customer page | Who looks after them; buttons to write a note, record a contact and plan one; opportunities; the timeline |
| Relationships | Four views: my customers, planned contacts, leads, opportunities |
| Lead page | Details, how they agreed, notes, contacts, and "They became a customer" |
| Home | Today's planned contacts, and late ones |
| CRM summary | One page of counts, reached from Relationships |

- What came from the core banking system and what staff wrote look different, each with its source.
- When the core banking system is down, the page says which parts are missing and why.
- The note form says: no identity numbers, no card numbers, and a suspicion belongs in a
  restricted case.
- "Record a contact" never looks like "send a message".
- States are in words, never by colour alone; everything works by keyboard, and changes are
  announced to screen readers.
- Buttons follow the person's permissions; the API decides.

## Threats

| Threat | Control | Test |
|---|---|---|
| Staff look up people they know | Every opening of a customer recorded | One audit row for each opening, refused ones too |
| A sensitive note reaches the wrong person | One shared rule; left out and not counted; text only through its own call | A test for every place in the permissions table |
| Another branch's notes | Branch from the profile only; no branch means none | A test for each kind of profile |
| One branch takes another's customer | Needs the present branch | Denial test |
| The timeline shows what a page would hide | Each source uses its own module's rule | A hidden case, request and document each left out |
| A customer is warned that they are under investigation | Suspicions go in restricted cases, which the timeline leaves out | The same |
| Rewriting what was said | No edit, enforced by the database | Trigger test |
| A list of leads is taken away | No export; phone and email hidden in lists | Response test |
| Calling someone who said no | Final, and planned contacts cancelled | State test, also for two at once |
| A wrong or made-up customer number | Checked with the core banking system | Unknown and no answer are told apart |
| A won opportunity read as an opened account | Words on the page; no link to any account action | Page test |

**Remaining risks to accept or fix:** free text can hold anything staff type; a manager
sees restricted notes about people they may know; a change to someone's branches takes
effect when their sign-in renews; recording openings does not stop them, so someone must review
the audit trail; every branch can still open every customer's name and accounts.

## When something is down

| Down | Effect |
|---|---|
| Core banking system | Customer page shows TOVARYN's parts only; no first record for a new customer, no conversion |
| Database | Nothing works, as today |
| Document storage or scanner | No effect here |

## Measures and alerts

List and timeline response time; planned contacts late; core banking checks that failed;
restricted notes opened. No customer number, name or text in a label. Proposed alert:
timeline slower than 1 second at the 95th percentile for 15 minutes. A late contact is work
for staff, not an alert for operators.

## Limits proposed

| Item | Proposal |
|---|---|
| Planned contacts open for one customer or lead | 50 |
| Open opportunities for one customer | 50 |
| Entries in each list of codes | 100 |
| Expected volume, availability, recovery targets | Not known. Each institution sets them (D28) |

## Release and rollback

Each step is safe to deploy alone, and going back is safe (see [data](data.md)). Loading the
lists turns on what needs them. **On the synthetic server, branches are already loaded:** the
maker writes for `north`, and the checker, who has every branch, chooses one. That server must still not go
back past the cases release, `f77b83f`.

Runbook to write in step 5: loading and retiring the lists; a relationship manager who leaves;
a note on the wrong customer; a restricted note seen by the wrong person; someone asking not
to be contacted.

## Not decided here

D01, D02, D06, D07, D08, D15, D16, D28, D29 and D30 all apply before real use. No country's
rule on consent or erasure is claimed here. Synthetic use needs only the decisions in the
[README](README.md).
