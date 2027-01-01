---
id: BOS-IMPL-BUILD-PACK-CASES-R1-INTEGRATIONS
title: Case and complaint HTTP contract and event — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-31
---

# Case and complaint HTTP contract and event — r1

**No external system.** Nothing is called in the core banking system, and nothing is sent to a customer.

## HTTP contract

Paths start with `/api/v1/tenants/{tenantId}`. Each build step adds its operations to
`schemas/openapi/mvp-read-and-status.openapi.json` with its code, and that file is then the
exact contract. Changed operations are marked.

| Operation | Method and path | Body or filters | Success |
|---|---|---|---|
| `listCaseTypes` | GET `/case-types` | | 200, active types and their code lists |
| `listBranches` | GET `/branches` | | 200, the caller's own, or all with `case.all_branches`. With `case.assign`, the others too, marked as not theirs, because a case can be moved to them |
| `listTeams` | GET `/teams` | | 200, with "is this my team" |
| `createCase` *changed* | POST `/cases` | Adds `branch_code`, needed when the caller has more than one; and `complaint` with `category`, `channel`, `received_at`, `statement` | 201 |
| `listCases` *changed* | GET `/cases` | Adds `branch_code`, `team_id` (or `mine`), `unassigned`, `priority`, `kind`, `late`, `escalated`, `opened_from`, `opened_to`, `order` (`newest` or `deadline`) | 200 |
| `getCase` *changed* | GET `/cases/{caseId}` | | 200, adds `closure_blockers` |
| `assignCase` *changed* | POST `.../assign` | `assignee_subject` or `team_id` | 200 |
| `moveCaseBranch` | POST `.../branch` | `branch_code`, `reason` | 200; the case, or its ID only if the caller can no longer see it |
| `takeCase` | POST `.../take` | | 200 |
| `changeCasePriority` | POST `.../priority` | `priority` | 200 |
| `escalateCase` | POST `.../escalate` | `reason` | 200 |
| `changeCaseDeadline` | POST `.../deadline` | `due_at`, `reason` | 200 |
| `changeCaseStatus` *changed* | POST `.../status` | Adds `reason`, `resolution_category` | 200 |
| `closeCase` *changed* | POST `.../close` | Adds `no_answer_reason` | 200 |
| `reopenCase` *changed* | POST `.../reopen` | `reason`, now required | 200 |
| `listCaseTasks` | GET `.../tasks` | | 200 |
| `addCaseTask` | POST `.../tasks` | `title`, `assignee_subject`, `due_at`, `required` | 201 |
| `finishCaseTask` | POST `.../tasks/{taskId}/finish` | `outcome` (`DONE` or `CANCELLED`), `reason` | 200 |
| `listCaseContacts` | GET `.../contacts` | | 200, oldest first |
| `recordComplaintContact` | POST `.../contacts` | `kind`, `method`, `contacted_at`, `note` | 201 |
| `listCaseLinks` | GET `.../links` | | 200 |
| `addCaseLink` | POST `.../links` | `linked_type`, `reference` | 201 |
| `removeCaseLink` | POST `.../links/{linkId}/remove` | | 200 |
| `findCasesByReference` | POST `/case-search` | `linked_type`, `reference`: exact match; `cursor` | 200 |
| `listCaseTimeline` | GET `.../timeline` | | 200, newest first, by cursor |
| `getCaseSummary` | GET `/case-summary` | `from`, `to`, at most 366 days | 200 |

- Every change to the case itself also sends `expected_version`. Every POST except the
  search needs an `Idempotency-Key`.
- Deadline order leaves out resolved and closed cases, or years of finished work would come first.
- The search is a POST so that account and transaction references stay out of addresses and logs.
- `sla_state` gains `WARNING` and `PAUSED`. Requiring a reason to reopen or send back is a
  breaking change to a draft contract whose only known client is the TOVARYN website; both
  ship together, in step 4 for the contract and a small change to the existing screen.
- Text limits: summary as today; customer's words and notes 4,000 characters; reasons
  1,000; task title 200.

## Errors

The standard envelope: 400, 401, 403, 404, 409, 503. New codes:

| Code | Status | Meaning |
|---|---|---|
| `BANKOS_CASE_TYPE_UNKNOWN` | 400 | Not on the institution's list, or retired |
| `BANKOS_CASE_BRANCH_REQUIRED` | 400 | The caller has several branches and named none |
| `BANKOS_CASE_BRANCH_NOT_ALLOWED` | 403 | The caller has no branch, or opened a case for one that is not theirs |
| `BANKOS_CASE_CLOSE_BLOCKED` | 409 | Lists every unmet closing rule |
| `BANKOS_CASE_SECOND_PERSON` | 409 | The resolver tried to close, and no other rule is unmet |
| `BANKOS_CASE_ALREADY_TAKEN` | 409 | Someone has it |
| `BANKOS_CASE_NOT_YOUR_TEAM` | 403 | It waits for a team the caller is not in |
| `BANKOS_CASE_DEADLINE_FIXED` | 409 | Paused, resolved or closed |
| `BANKOS_CASE_TASK_NOT_FOUND`, `BANKOS_CASE_LINK_NOT_FOUND` | 404 | Not on this case, or a link to a case the caller cannot see |

## Event

`case.status.changed` v0.1, through the existing outbox, at least once, deduplicated by event
ID. Sent when a case is opened and at each status change. It carries the case ID, kind and
the two states only. A restricted case sends none, because an event would reveal it to
every consumer. No consumer in r1.

## Summary

Counted when asked, from the cases the caller can see, never stored: open by status, type,
branch and team; open by age; late now; opened, resolved, resolved on time and reopened in the
period; median time to resolve; complaints by category, and acknowledged and answered on
time. Resolving counts once, the first time. Complaints are those opened in the period. Times are UTC. Older cases without the new dates are counted apart as "not known".
