---
id: BOS-IMPL-BUILD-PACK-CASES-R1-DATA
title: Case and complaint data design — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-31
---

# Case and complaint data design — r1

One additive migration per build step, from `0022` (use the next free number when built).
Every table has `tenant_id`, and children reference their parent by institution and ID together.

## Lists, empty until an institution supplies them

**`case_type`**

| Column | Type | Rule |
|---|---|---|
| `tenant_id`, `code` | uuid, text | Primary key; the existing code pattern, `^[A-Z][A-Z0-9_]{1,63}$` |
| `label` | text | 1 to 120 characters |
| `kind` | text | `STANDARD` or `COMPLAINT` |
| `restricted` | boolean | Default true, so a forgotten setting hides rather than shows |
| `second_person_closes` | boolean | Default true; must be true for a complaint |
| `evidence_required`, `acknowledgement_required` | boolean | Default false; the second only for a complaint |
| `due_hours`, `warning_hours`, `acknowledge_hours` | integer | Empty or above 0; warning shorter than due |
| `pause_allowed` | boolean | Default false |
| `escalation_team_id` | uuid | Optional |
| `status` | text | `ACTIVE` or `RETIRED`; never deleted |

**`case_code`**: `tenant_id`, `list` (`COMPLAINT_CATEGORY`, `CHANNEL`,
`RESOLUTION_CATEGORY`, `CONTACT_METHOD`), `code`, `label`, `position`, `status`. A
complaint type cannot be active until all four lists have an active entry, and the last entry of a
list cannot be retired while one is. The database refuses both.

Each column of `case_type` is added by the step that applies it, so no rule can be loaded
before it is enforced. Step 1 has `code`, `label`, `kind`, `restricted` and `status`; step 2 adds
`escalation_team_id`, read when a case is escalated rather than copied to it; step 3 adds
`due_hours`, `warning_hours` and `pause_allowed`; step 4 adds the three closing rules and
`acknowledge_hours`.

**`branch`**: `tenant_id`, `code`, `label`, `status`. The code equals the value used in
staff profiles. A person's branches stay in the identity provider and are not copied here.

**`staff_team`**: `id`, `tenant_id`, `code`, `label`, `status`. **`staff_team_member`**:
`team_id`, `staff_user_id`, `added_at`, `removed_at`; one current row per person and team.

An operator loads these for now, as with request reasons. Each load is recorded in the audit
trail. While an institution has no active type, any well-formed code is accepted, as today.

## Added to `case_record`

| Column | Type | Rule |
|---|---|---|
| `kind`, `restricted`, `second_person_closes`, `evidence_required`, `acknowledgement_required`, `warning_hours`, `pause_allowed` | As above | Copied from the type when opened. Existing cases: ordinary, not restricted, no added rules |
| `branch_code` | text | References `branch`; empty for older cases |
| `team_id` | uuid | Optional |
| `first_due_at` | timestamptz(3) | The first deadline, never changed |
| `paused_at` | timestamptz(3) | Only while `PENDING_EXTERNAL_INPUT` |
| `resolved_by` | uuid | Last resolver; kept after reopening |
| `first_resolved_at`, `first_closed_at` | timestamptz(3) | For the summary; empty for older cases |
| `reopen_count` | integer | From 0; older cases start at 0 even if they were once reopened |
| `escalated_at` | timestamptz(3) | Latest |

A case resolved before this release has no `resolved_by`. If its closing needs a second
person, it must be sent back and resolved again.

## New tables

| Table | Holds | Rule |
|---|---|---|
| `case_complaint` | Category, channel, date received, customer's words, acknowledgement deadline, resolution category, reason for no answer | One per complaint. What arrived cannot be changed. The last two are cleared when the case is sent back or reopened |
| `case_contact` | `ACKNOWLEDGEMENT` or `FINAL_ANSWER`, method, when, note, recorded by, and how often the case had been reopened | Append-only |
| `case_task` | Title, person, due date, required, status, who finished it and when, reason if cancelled | Never deleted |
| `case_link` | `CASE`, `ACCOUNT` or `TRANSACTION`, reference, added and removed by and when | Removing keeps the row |

`case_comment` gains `purpose`: `COMMENT`, `ESCALATED`, `DEADLINE_MOVED`, `BRANCH_MOVED`,
`SENT_BACK`, `REOPENED`, `RESOLVED` or `NO_ANSWER`; existing rows are `COMMENT`. `RESOLVED` keeps how a case
was resolved, which reopening clears from the case itself. Requests keep their existing link
(`operational_request.case_id`).

## History

Not a new table. It is read from `audit_event` for the case, limited to a fixed list of
actions, with text joined from comments, contacts and tasks. The existing index on resource
and time serves it. **Consequence for D15:** if audit records are ever deleted before their
case, its history gets shorter.

## Indexes

Cases by branch and status, by team and status, by deadline while open, and by customer; links by type and
reference; tasks by case, and by person while open; members by person. Checked with
`scripts/case-list-speed.mjs` on 100,000 made-up cases in step 2: 43 ms at the slowest 95th
percentile on a development Mac; 63 ms in step 3, with the search by reference and a history of
2,000 entries included; 331 ms in step 4, which is the summary of a year for someone who sees
every branch. The reference server is not measured yet.

## Classification

| Data | Class | Note |
|---|---|---|
| Customer's words, comments, notes, reasons, summary, resolution | `CONFIDENTIAL`; `RESTRICTED` on a restricted case | Never in logs, events, audit records or AI prompts |
| Account and transaction references | `CONFIDENTIAL` | Not in logs, events or addresses. Card numbers are refused by a pattern and check digit |
| Types, teams, codes | `INTERNAL` | |

## Retention, backup and rollback

- Nothing is deleted and no period is proposed (D15). Proposed categories stay "Cases" and
  add the new tables to it; a legal hold must cover all of a case's rows.
- Covered by the existing database backup and restore. The drill must also count the new tables.
- The previous release runs on the new database, **but it does not know about branches or
  restricted cases and would show every case to all staff who can see
  cases.** Once branches are loaded or a restricted case exists, fix forward instead of rolling back, or stop case access first.
