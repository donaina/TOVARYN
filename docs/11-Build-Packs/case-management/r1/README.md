---
id: BOS-IMPL-BUILD-PACK-CASES-R1
title: Case and complaint management release contract pack — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-01
---

# Case and complaint management release contract pack — r1

> **Design decisions accepted by the owner on 2026-12-31, for made-up data only. All five steps of the build order are written. Deployed to the synthetic server on 2027-01-01 with the made-up lists.**
> No independent product, security, data or operations review has taken place.

## What staff will be able to do

Today a case can be opened, given to one person, commented on, resolved, closed and
reopened. This release adds:

- **Teams.** A case can wait in a team's list until someone takes it.
- **Deadlines** set by the institution for each type of case, with a warning before and
  "late" after.
- **Tasks** on a case, which can be required before it closes.
- **Complaints**, with what the customer said, when it arrived, and when they were
  answered.
- **Closing rules**, including a second person where the institution wants one.
- **Restricted cases**, such as a fraud investigation, that most staff cannot see.
- **Branches.** Staff see their own branch's cases. Someone's profile can list more
  branches, or give them all.
- **One history** of everything that happened, and a summary of open, late and closed cases.

**A closed case decides nothing in the core banking system.** It moves no money, settles
no unconfirmed change, and is not a compliance finding.

## Scope and trace

- **Wave:** W5, building on the W2 cases (B25a, B25b, B26). **PRD:**
  `docs/03-Modules/Case_and_Complaint_Management_PRD.md`, section 28 (MVP).
- **Owner:** Engineering Lead. The product, security, data and operations reviewers are not yet named.
- **Personas:** operations officer (opens and works cases), operations manager (assigns,
  sets deadlines, closes), compliance officer (reads, comments, reads restricted cases), auditor.
- **Depends on:** D06 (role matrix), D15 (retention), D16 (messages to customers), D29
  (complaint rules of each country), and the [documents module](../../document-management/r1/README.md) for files.

| Requirement | Today | In r1 | Contract operation | Proof |
|---|---|---|---|---|
| CASE-101 identity | Built | | | |
| CASE-102 types | Any code accepted | Institution's own list | `listCaseTypes`, `createCase` | Unknown or retired type refused |
| CASE-110, 111 lifecycle | Built | Unchanged | | Existing tests still pass |
| CASE-120, 121 related records | Customer, request | Account and transaction references, other cases | `addCaseLink`, `removeCaseLink` | Hidden case never named |
| Section 26 visibility | Everyone in the institution | Own branch; restricted types | all; `moveCaseBranch` | A test for every place a case appears |
| CASE-130, 131 assignment | One person | Team, take | `assignCase`, `takeCase` | Two people take at once: one wins |
| CASE-140 queues | Status, type, person | Team, priority, late, deadline order | `listCases` | Paging has no gaps or repeats |
| CASE-150, 151 deadline | Typed date | Policy, warning, pause | `createCase`, `changeCaseDeadline` | Clock tests at each boundary |
| CASE-152 escalation | No | By a person only | `escalateCase` | Nothing changes by itself |
| CASE-160, 161 comments | Internal | Customer contact recorded apart | `recordComplaintContact` | Never mixed |
| CASE-170 tasks | No | Yes | `addCaseTask`, `finishCaseTask` | Open required task blocks closing |
| CASE-180, 181 evidence | Built | Can be required | `closeCase` | |
| CASE-190 timeline | No | Yes | `listCaseTimeline` | Same facts as the audit trail |
| CASE-200 to 203, 210, 211 complaints | No | Yes | `createCase`, `recordComplaintContact` | See [states](state-machine.md) |
| CASE-220 approval | No | Second person closes | `closeCase` | Resolver refused, also for two at once |
| CASE-230 closure rules | Note only | Yes | `closeCase` | Every unmet rule is named |
| CASE-240, 241 reopen | Built | Reason required | `reopenCase` | Earlier closure still in the history |
| CASE-250, 251 duplicates | No | Link only | `addCaseLink` | No merging |
| CASE-260 templates | No | No | | Later release |
| Search (section 23) | Status, type, person, customer | Account or transaction reference, dates | `listCases`, `findCasesByReference` | Exact match only; hidden cases left out |
| Reporting (section 24) | No | Summary on screen | `getCaseSummary` | Totals equal the rows |

**Also excluded:** sending anything to customers, a customer portal, severity (priority
stays), merging, suggested duplicates, text search (ADR-0010), exports and scheduled
reports (D20), AI summaries, working-day calendars, changing a case's type, and screens to
maintain the lists.

## Journeys

1. A customer complains by phone. An officer opens a complaint with the date it arrived and
   the customer's words. The deadline is worked out from that date.
2. It appears in the complaints team's list. A member takes it, adds a required task to
   check the fee, and records that the customer was told it was received.
3. The team waits for the customer. If the institution allows it, the deadline pauses.
4. The member resolves it and records the answer given to the customer. A manager who did
   not resolve it checks it and closes it.
5. The customer disagrees. A manager reopens it with a reason. The first closure stays in the history.
6. An officer reports suspected fraud. They get a reference number, but can no longer open the case.
7. An officer at one branch cannot find another branch's case. A colleague whose profile
   lists both branches can.

## Authority and trust

- **TOVARYN owns** every record here. Nothing is read from or written to the core banking
  system. Customer, account and transaction references are typed by staff and shown as
  unchecked.
- **Institution** comes from the verified token, never from the request alone.
- An unconfirmed change on a linked request stays unconfirmed when the case closes. The
  close screen says so.

```text
Browser -> Caddy -> web (session, same-origin check) -> API -> PostgreSQL
                                                        | permission, institution,
                                                        | may this person see this case
```

No new container or background job, so no added memory on the reference server.

## The rest of this pack

- [Permissions](permissions.md)
- [States, deadlines and closing](state-machine.md)
- [Data](data.md)
- [HTTP contract and event](integrations.md)
- [Screens, threats and operations](security-and-operations.md)
- `schemas/events/case-status.v0.1.schema.json`

## Decisions

Decided by Ayoola Aina, Owner, 2026-12-31, for made-up data only. Six as recommended;
number 5 is the owner's own answer. A pilot institution decides each one again.

| # | Question | Accepted answer | Why | Applies to |
|---|---|---|---|---|
| 1 | How is closing approved? | Whoever resolved a case cannot close it. Always for complaints; the institution chooses for other types | It uses the resolve and close steps that exist. The PRD names a shared Workflow module, but no reusable one is built | Step 4 |
| 2 | How is a deadline counted? | In hours on the clock, weekends and holidays included | Working days need each country's calendar, and TOVARYN stores no time zone yet. A manager can move a deadline, with a reason | Step 3 |
| 3 | What happens when a case is late? | It is shown as late and moves up the list. Nothing is reassigned or sent | Automatic action needs an approved policy and D16 | Step 3 |
| 4 | Who can see restricted cases? | Managers, compliance officers, and the person or team it is given to. Not the officer who opened it | Keeps an investigation from people it may concern | Step 1 |
| 5 | Should cases be limited to a branch? | Yes. Staff see only their branch's cases, unless their profile gives them others. The recommendation was to wait | Owner's decision. Details in [permissions](permissions.md) | Step 1 |
| 6 | Does TOVARYN tell the customer? | No. Staff record that they did, how and when | Channels and consent are open (D16) | Step 4 |
| 7 | Which types, teams, categories and periods exist? | None built in. A made-up set for testing only | They differ by country and institution (D29) | Real use |

## Build order

One issue and one pull request each:

1. Who sees a case: branches, case types and restricted cases, their documents, and the event.
2. Teams, take, priority, escalate, and list filters.
3. Deadlines, tasks, related records and the history.
4. Complaints, closing rules and the summary.
5. Screens, and the made-up lists and staff branches for the synthetic server.

An institution with no case types and no branches loaded keeps today's behaviour, so steps
1 to 4 change little until lists are loaded.

## Acceptance

| Gate | Exercise | Result | Reviewer and date |
|---|---|---|---|
| R0 design | Owner decides; named reviewers read this pack | Decisions accepted for made-up data. Independent review NOT RUN | Ayoola Aina, Owner, 2026-12-31 (decisions only) |
| R1 merge | Lint, types, all tests, build, migration from empty and from 0021 | NOT RUN | |
| R2 integration | Denial, duplicate and same-moment tests; clock boundaries | NOT RUN | |
| R3 synthetic release | The seven journeys, restore, list speed with realistic volume | NOT RUN | |
| R4 institution pilot | D01, D06, D15, D16, D29, D30 and named owners | BLOCKED | |
