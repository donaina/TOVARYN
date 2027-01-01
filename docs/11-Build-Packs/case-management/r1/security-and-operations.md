---
id: BOS-IMPL-BUILD-PACK-CASES-R1-SECURITY
title: Case and complaint screens, security and operations — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-01
---

# Case and complaint screens, security and operations — r1

## Screens

No new menu item.

| Place | What changes |
|---|---|
| Cases list | Views: "All cases", "Mine", "My teams’", "With nobody yet", "Past their deadline"; filters for status, branch, type, team and priority; deadline order; find by a whole account or transaction number |
| Open a case | The institution's types. A complaint adds its own fields. A restricted type says who will be able to see it |
| Case page | Branch, deadline in words, move to another branch, take, assign to team, escalate, tasks, customer contact, related records, history |
| Closing | A checklist of the closing rules, done and not done, before the button |
| Home | Late cases counted by the server, not from the 100 newest |
| Case summary | One page of counts, reached from the cases list |

- States are written in words, never by colour alone; everything works by keyboard, and
  changes are announced to screen readers.
- Customer contact and internal comments look different and have different buttons.
- With no types loaded, the form offers the present four and shows no complaint fields.
- Buttons follow the person's permissions; the API decides.

## Threats

| Threat | Control | Test |
|---|---|---|
| Someone learns they are being investigated | One shared visibility rule; 404; left out of lists, counts and events | A test for every place in the permissions table, plus one that fails if new code reads cases without the rule |
| Seeing another branch's case | Branch from the profile only; no branch means none | A test for each profile in the branch table, in every place |
| Reaching a hidden case through its documents or a related case | The same rule there | Denial tests |
| Closing one's own work | Second person, checked in the store | 409, also for two at once and for an administrator |
| Hiding a late case | First deadline kept; moving one needs a reason and a manager | Summary counts against both |
| Clearing one's own closing rules | Cancelling a required task needs `case.close` | Denial test |
| Changing what a customer said | No edit, enforced by the database | Trigger test |
| Card numbers typed into references | Refused | Pattern and check digit test. Free text is not scanned; the form warns |
| Quiet browsing of restricted cases | Every opening recorded | Audit test |
| Using a case to imply a bank decision | Closing touches no request or operation | Existing test extended |

**Remaining risks to accept or fix:** a change to someone's branches
takes effect when their sign-in token renews, not at once; a case moved or given to someone
whose profile lacks that branch waits unseen by them, though its branch still sees it; a manager who is the subject of a restricted
case can see it; team membership is loaded by an operator, so it can be out of date.

## When something is down

Only the database matters. The core banking system, storage and the scanner can all be down
and cases still work, except that files cannot be opened.

## Measures and alerts

Open, late and unassigned cases; time to first assignment; closings refused, by rule; list
response time. No case ID, name or text in a label. Proposed alert: list slower than
1 second at the 95th percentile for 15 minutes. A late case is work for staff, not an alert
for operators.

## Limits proposed

| Item | Proposal |
|---|---|
| Open tasks on a case | 50 |
| Related records on a case | 50 |
| Teams per institution | 200 |
| List and summary, with 100,000 cases | Under 1 second at the 95th percentile on the reference server |
| Expected volume, availability, recovery targets | Not known. Each institution sets them (D28) |

## Release and rollback

Each step is safe to deploy alone. Loading an institution's lists is what turns the new
rules on. **Read the rollback warning in [data](data.md) first:** the previous release would
show every branch's cases and restricted cases to all staff who can see cases.

**To switch on branches:** put branches on every staff profile, then load the branch list,
then move older cases to a branch.

Restricted types and branches must not be loaded on any server until step 1 is deployed there.

Runbook: [`ops/runbooks/case-lists.md`](../../../../ops/runbooks/case-lists.md), for loading and retiring types, codes,
branches and teams; giving a person another branch or all; a person who leaves; what to do if a restricted case was seen by the wrong person.

## Not decided here

D01, D06, D15, D16, D20, D28, D29 and D30 all apply before real use. In particular, no
complaint period or category in any country's rules is claimed here. Synthetic use needs
only the decisions in the [README](README.md).
