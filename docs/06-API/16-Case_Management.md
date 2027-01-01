---
id: BOS-API-CASE-001
title: Case Management API
version: 1.1.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2027-01-01
---

# TOVARYN Case Management API

## 1. Purpose

This document defines the first implemented case contract (ticket B25a). It is
the API surface for the MVP part of
`docs/03-Modules/Case_and_Complaint_Management_PRD.md` §5–§11 and §25, over the
storage defined in `docs/07-Database/03-Logical_Data_Model.md` §23–§25.

It does **not** define complaints, resolution approval or reporting. Internal comments and evidence references are implemented by B25b
and defined in `17-Case_Annotations.md`; customer-facing communication remains
behind B27.

---

## 2. Scope

Implemented by B25a:

- case creation, read and tenant-scoped list
- assignment and reassignment
- an explicit lifecycle with a fixed transition graph
- resolution, closure and reopen
- a single customer reference and request link at creation
- derived SLA state and case age
- audit evidence for every mutation, written in the same transaction

Deliberately absent, with the reason:

| Absent | Reason |
| --- | --- |
| `PENDING_APPROVAL` | Closure approval uses the shared Workflow module (BANKOS-CASE-220). No path exists yet to enter the state contractually. |
| Per-type lifecycle configuration | BANKOS-CASE-110 says the lifecycle is configurable; configuration is a product feature of its own. The MVP uses one fixed graph. |
| Customer-facing comments | Internal comments and evidence references are implemented by B25b (`17-Case_Annotations.md`). The governed send path is B27 (BANKOS-CASE-161). |
| Severity and automatic escalation | Only `priority` is recorded, and only a person escalates (§5.9). |
| Resolution approval | BANKOS-CASE-220, via the Workflow module. |
| Timeline | It can be projected from append-only `audit_event`; duplicating it would create a second history. |

---

## 3. Lifecycle

The MVP vocabulary (BANKOS-CASE-110) is closed:

```text
NEW ──assign──▶ ASSIGNED ──▶ IN_PROGRESS ⇄ PENDING_EXTERNAL_INPUT
 │                 │              │                  │
 └─────────────────┴──────────────┴──────────────────┴──▶ RESOLVED ──▶ CLOSED
                                                             ▲            │
                                                             └────────────┘
                                                               reopen
```

The transition table is literal:

| From | May become |
| --- | --- |
| `NEW` | `ASSIGNED`, `IN_PROGRESS`, `RESOLVED` |
| `ASSIGNED` | `IN_PROGRESS`, `RESOLVED` |
| `IN_PROGRESS` | `PENDING_EXTERNAL_INPUT`, `RESOLVED` |
| `PENDING_EXTERNAL_INPUT` | `IN_PROGRESS`, `RESOLVED` |
| `RESOLVED` | `CLOSED`, `IN_PROGRESS` |
| `CLOSED` | `IN_PROGRESS` (reopen) |

Additional rules:

- Status is **never settable**. A caller sends a target state and the transition
  is checked against the table (BANKOS-CASE-111).
- Assigning a `NEW` case moves it to `ASSIGNED`. Reassigning an in-flight case
  keeps its status (BANKOS-CASE-131: reassignment is auditable, not a state
  reset).
- `RESOLVED` and `CLOSED` cases cannot be assigned.
- Resolving requires a non-empty resolution note (BANKOS-CASE-210).
- Only a `RESOLVED` case may be closed.
- Reopening returns the case to `IN_PROGRESS` and clears `resolved_at`,
  `closed_at` and the resolution note. The prior closure and resolution remain in
  append-only audit evidence (BANKOS-CASE-241).
- `resolved_at` exists exactly for `RESOLVED`/`CLOSED`; `closed_at` exactly for
  `CLOSED`. The database enforces the same invariant.

**Closure is a TOVARYN state change only.** It never writes a CBA operation, and
in particular it cannot move an operation out of `UNKNOWN`. A regression test
proves the operation and outcome statuses are unchanged after resolve + close.

---

## 4. Authorization

Deny by default (`docs/06-API/02` §2, §17–§22). Every route requires a bearer
token, a tenant match, and one capability:

| Operation | Capability |
| --- | --- |
| create | `case.create` |
| read / list | `case.view` |
| assign to a person or team, move to another branch | `case.assign` |
| take | `case.take` |
| non-close transition, priority, escalate, tasks, linked records, contact with the customer | `case.update` |
| move the deadline | `case.deadline` |
| close | `case.close` |
| reopen | `case.close` |

Two state-dependent consequences are enforced in the store, not only at the
boundary:

- `POST /status` is guarded by `case.update`, but a target of `CLOSED` additionally
  requires `case.close`, because closing is a different capability.
- A reopen from `CLOSED` requires `case.close` even though its target is an
  ordinary state.

The store re-runs these checks against the loaded case, so a worker applying the
same command gets the same decision.

### 4.1 Who can see a case (W5.1)

A capability is not enough. The person must also be able to **see** the case, and every read
and change checks it through one shared rule (`apps/api/src/persistence/case-access.ts`):

1. **Branch.** The case's branch is in the token's `branch_ids`, or the person has
   `case.all_branches`. A profile with neither reaches no case. The check starts when the
   institution's first branch is loaded; until then, cases are not limited by branch.
2. **Restricted cases.** The person has `case.view_restricted`, is the one it is assigned to,
   or is a current member of the team it is given to.

A hidden case answers `404`, exactly like a missing one, and is left out of lists, counts and
documents. Rules in full: [case permissions](../11-Build-Packs/case-management/r1/permissions.md).

Annotations have their own capabilities (`case.comment`, `case.evidence`) and a
closure gate; see `17-Case_Annotations.md` §4 and §7.

---

## 5. Endpoints

All paths are under `/api/v1/tenants/{tenantId}/cases`.

### 5.1 Create

`POST /api/v1/tenants/{tenantId}/cases`

```json
{
  "case_type": "CUSTOMER_COMPLAINT",
  "summary": "Customer reports a duplicate debit",
  "priority": "HIGH",
  "customer_reference": "CUST-1001",
  "sla_due_at": "2026-10-20T10:00:00.000Z",
  "request_id": "22222222-0000-0000-0000-000000000002"
}
```

- `case_type` is an uppercase code (`^[A-Z][A-Z0-9_]{1,63}$`). Once the institution has an
  active type (`GET /case-types`), only active ones are accepted. The type decides whether
  the case is restricted.
- `branch_code` is needed only when the caller can work in several branches
  (`GET /branches`). With one, it is filled in.
- `priority` defaults to `NORMAL`.
- `customer_reference` is a CBA-side reference, never authoritative.
- The deadline comes from the case type, if the institution gave it one (`due_hours` in
  `GET /case-types`), and then `sla_due_at` is refused. Otherwise it may be sent. The platform
  never supplies a duration.
- `complaint` is required for a type whose kind is `COMPLAINT`, and refused for any other:
  `{ "category", "channel", "received_at", "statement" }`. The codes come from `codes` in
  `GET /case-types`. `statement` is the customer's own words and can never be edited. Both
  deadlines of a complaint count from `received_at`, so one reported late may open late.
- `request_id` links an existing TOVARYN request at creation. The link is stored
  on `operational_request.case_id`. A missing request fails the whole creation.

Returns `201` with the case. A keyed replay returns `200` (§7).

Someone who opens a restricted case and may not see it gets only
`{ "id", "case_type", "opened_at" }`. A replay gives the same, never the case as it is now.

### 5.2 Read and list

`GET /api/v1/tenants/{tenantId}/cases/{caseId}`

`GET /api/v1/tenants/{tenantId}/cases?status=&case_type=&assignee_subject=&customer_reference=&branch_code=&team_id=&unassigned=&priority=&kind=&late=&escalated=&opened_from=&opened_to=&order=&limit=&cursor=`

- Newest first, keyset paginated by `(opened_at, id)`. `limit` is 1–200, default
  50.
- `team_id` is a team's ID, or `mine` for every team the caller is in. `unassigned`, `late` and
  `escalated` accept only `true`. `late` means past its deadline and neither resolved, closed
  nor paused.
- `order=deadline` lists the soonest deadline first and cases without one last. It leaves out
  resolved and closed cases. A cursor works only with the order it came from.
- The effective query is echoed in `page.filters`, so an empty page is
  distinguishable from an unfiltered one.
- Unknown or repeated query parameters are rejected.

### 5.3 Assign

`POST /api/v1/tenants/{tenantId}/cases/{caseId}/assign`

```json
{ "assignee_subject": "user:staff-2", "expected_version": 0 }
```

Or `team_id` instead, from `GET /teams`. That clears the person and keeps the status, so the
case waits until a member takes it. Assigning to a person keeps the team. Neither lets anyone
see a case in a branch their profile does not have.

### 5.4 Status

`POST /api/v1/tenants/{tenantId}/cases/{caseId}/status`

```json
{ "status": "RESOLVED", "expected_version": 2, "note": "Reversal raised." }
```

`note` is required when `status` is `RESOLVED`, and so is `resolution_category` for a
complaint. `reason` is required to send a `RESOLVED` case back to `IN_PROGRESS`; it is kept as
an internal comment with purpose `SENT_BACK`. Each is refused where it does not belong.
Unknown body fields are rejected.

### 5.5 Close and reopen

`POST /api/v1/tenants/{tenantId}/cases/{caseId}/close`

`POST /api/v1/tenants/{tenantId}/cases/{caseId}/reopen`

```json
{ "expected_version": 3, "reason": "Customer disagrees" }
```

`reason` is for reopening only, and required. It is kept as an internal comment with purpose
`REOPENED`.

Closing checks every rule together. If any is unmet nothing changes, and the `409` names each:

| Rule | `details[].code` | Applies to |
| --- | --- | --- |
| No required task is open | `REQUIRED_TASK_OPEN` | All |
| Has evidence | `EVIDENCE_MISSING` | Types with `evidence_required` |
| The customer was told it arrived | `ACKNOWLEDGEMENT_MISSING` | Complaint types with `acknowledgement_required` |
| A final answer since it was last reopened, or `no_answer_reason` in this request | `FINAL_ANSWER_MISSING` | Complaints |
| Someone other than the last resolver closes it, administrators included | `SECOND_PERSON_NEEDED` | Complaints, and types with `second_person_closes` |

When only the second person is missing, the error is `BANKOS_CASE_SECOND_PERSON`. The rules are
copied from the type when a case opens, so a case opened before this release, or while the
institution has no types, needs only a resolution and no open required task. Reading one case
gives the same list in `closure_blockers`, with `NOT_RESOLVED` while it is not resolved.

The named endpoints exist because the internal API catalogue names them; both
apply the same transition table as `/status`.

### 5.6 Move to another branch

`POST /api/v1/tenants/{tenantId}/cases/{caseId}/branch`

```json
{ "branch_code": "south", "reason": "Customer moved", "expected_version": 3 }
```

Any active branch of the institution is allowed. Status, priority and deadline stay; the
assigned person and team are cleared. It works in every status, so older cases can be given a branch. The
reason is kept as an internal comment with purpose `BRANCH_MOVED`. When the caller can no
longer see the case, the answer is `{ "id" }`. The same applies to every other command.

### 5.7 Take

`POST .../cases/{caseId}/take` with `{ "expected_version": 3 }`

For a case nobody has, in one of the caller's teams or in none. Of two people taking it at the
same moment, one gets it and the other gets `409 BANKOS_CASE_ALREADY_TAKEN`.

### 5.8 Priority

`POST .../cases/{caseId}/priority` with `{ "priority": "LOW", "expected_version": 3 }`

### 5.9 Escalate

`POST .../cases/{caseId}/escalate` with `{ "reason": "No answer for a week", "expected_version": 3 }`

Sets high priority and `escalated_at`, and moves the case to its type's escalation team if there
is an active one. Moving to another team clears the person. The reason is kept as an internal
comment with purpose `ESCALATED`. It can be repeated. Nobody is notified.

Taking, giving to a team, priority and escalating are refused once a case is resolved or closed.

### 5.10 Move the deadline

`POST .../cases/{caseId}/deadline` with
`{ "due_at": "2027-02-01T09:00:00.000Z", "reason": "Customer agreed", "expected_version": 3 }`

Needs `case.deadline`. The time must be in the future. `first_due_at` keeps the first deadline.
The reason is kept as an internal comment with purpose `DEADLINE_MOVED`. Refused with
`409 BANKOS_CASE_DEADLINE_FIXED` while paused, resolved or closed.

### 5.11 Tasks

`GET .../cases/{caseId}/tasks`, oldest first, finished ones included.

`POST .../tasks` with `{ "title": "Check the fee", "required": true, "assignee_subject": "user:staff-2", "due_at": "…" }`;
the last two are optional. At most 50 open tasks, and none once the case is resolved. On a
restricted case, only the assigned person or a current member of its team can be given one.
Nobody is notified. An open `required` task blocks closing.

`POST .../tasks/{taskId}/finish` with `{ "outcome": "DONE" }`, or
`{ "outcome": "CANCELLED", "reason": "…" }`. For holders of `case.update` and the task's own
person. Cancelling a required task also needs `case.close`. It cannot be undone.

### 5.12 Linked records

`GET .../cases/{caseId}/links`, oldest first.

`POST .../links` with `{ "linked_type": "CASE", "reference": "<case id>" }`, or `ACCOUNT` or
`TRANSACTION` with a reference typed by staff, which is never checked against the core banking
system. Anything that looks like a card number is refused. A linked case shows on both cases;
one the caller cannot see is left out, and linking to it answers `404`. Nothing is merged.

`POST .../links/{linkId}/remove` takes it off, from both cases. The record of it is kept.

### 5.13 Find cases by reference

`POST /api/v1/tenants/{tenantId}/case-search` with
`{ "linked_type": "ACCOUNT", "reference": "0123456789", "cursor": null }`

Exact match, newest first, 50 a page, only cases the caller can see. It is a POST so that
references stay out of addresses and logs. It changes nothing and needs no `Idempotency-Key`.

### 5.14 History

`GET .../cases/{caseId}/timeline`, newest first.

```json
{ "id": "…", "action": "case.deadline_moved", "at": "…", "actor_subject": "user:staff-2",
  "before": { "status": "NEW", "sla_due_at": "…" }, "after": { "status": "NEW", "sla_due_at": "…" },
  "text": "Customer agreed", "about": null }
```

Read from the audit trail, with text from the case itself, so nothing is kept twice. Links to
a case the caller cannot see are left out. Events recorded before this release have no text.
Openings of a restricted case are in the audit trail only.

### 5.15 Contact with the customer

`GET .../cases/{caseId}/contacts`, oldest first.

`POST .../contacts` with
`{ "kind": "FINAL_ANSWER", "method": "LETTER", "contacted_at": "…", "note": "Fee refunded" }`,
or kind `ACKNOWLEDGEMENT`. Complaints only, until closed. **TOVARYN sends nothing:** staff record
what they did. The time cannot be in the future or before the complaint arrived. An entry cannot
be changed; correct one with another.

### 5.16 Summary

`GET /api/v1/tenants/{tenantId}/case-summary?from=…&to=…`, at most 366 days, `to` not included.

Open cases by status, type, branch, team and age; late now; opened, resolved and reopened in the
period; and, for complaints opened in the period, whether the customer was told in time. Counted
when asked, only from cases the caller can see. Resolving is counted once, the first time, against both the present deadline
and the first one. `resolved_not_known` counts older cases without that time.

---

## 6. Response

```json
{
  "id": "33333333-0000-0000-0000-000000000003",
  "tenant_id": "11111111-1111-1111-1111-111111111111",
  "case_type": "CUSTOMER_COMPLAINT",
  "status": "IN_PROGRESS",
  "priority": "HIGH",
  "summary": "Customer reports a duplicate debit",
  "assignee_subject": "user:staff-2",
  "customer_reference": "CUST-1001",
  "resolution_note": null,
  "linked_request_ids": ["22222222-0000-0000-0000-000000000002"],
  "version": 2,
  "opened_at": "2026-10-19T10:00:00.000Z",
  "updated_at": "2026-10-19T12:00:00.000Z",
  "sla_due_at": "2026-10-20T10:00:00.000Z",
  "first_due_at": "2026-10-20T10:00:00.000Z",
  "paused_at": null,
  "sla_state": "ON_TRACK",
  "completed_late": null,
  "age_ms": 7200000,
  "resolved_at": null,
  "closed_at": null,
  "kind": "STANDARD",
  "restricted": false,
  "branch_code": "north",
  "team_id": null,
  "escalated_at": null,
  "second_person_closes": false,
  "evidence_required": false,
  "acknowledgement_required": false,
  "resolved_by_subject": null,
  "reopen_count": 0,
  "closure_blockers": [{ "code": "NOT_RESOLVED", "message": "Resolve it first." }],
  "complaint": null
}
```

`closure_blockers` and `complaint` are left out of lists and searches.

### 6.1 SLA and age

- `age_ms` is milliseconds since `opened_at`.
- `sla_state` is `null` when the case has no deadline. Otherwise it is worked out when read:
  `ON_TRACK`; `WARNING` within the type's warning hours; `BREACHED` at or after the deadline;
  `PAUSED`; or `COMPLETED`, with `completed_late` saying whether it was late.
- Where the type allows it, the deadline stops while the case is `PENDING_EXTERNAL_INPUT`, and
  moves by the time waited when that ends. A case that is already late does not stop.
- Warning, pause and length are copied when the case opens. A later policy moves no open case.
- A reopened case keeps its old deadline, so it may be late at once.
- `COMPLETED` covers `RESOLVED` and `CLOSED`, even if the clock is past due.
- These fields are **informational** (BANKOS-CASE-151). Nothing is escalated,
  notified or transitioned from them (BANKOS-CASE-152 needs a control design).

---

## 7. Idempotency

Every state-changing case operation requires `Idempotency-Key`
(`docs/06-API/05` §6, §27), and the human-readable rules are:

- The key is scoped to tenant + authenticated client + operation + key (§7). The
  client is the OIDC `azp`; when a token carries none, the subject is used as a
  safe narrower partition.
- The fingerprint covers the tenant, the target case (for commands) and the
  payload. Reusing a key with different data is `409
  BANKOS_IDEMPOTENCY_KEY_REUSED`, never a silent replay of the wrong effect (§9).
- A same-key replay returns the case **without re-applying** the command and is
  `200`, not `201`.
- A replayed command returns the case as it stands now. The original response body
  is not stored, so a later command may mean the replayed view is newer than the
  original reply. The guarantee is "not applied twice", which is the one that
  matters.
- Response-reference is stored in `idempotency_record.response_reference` (§10):
  B25a is the first keyed operation that produces a case rather than an
  operational request, and `request_id` is FK-bound to `operational_request`.
- Retention: `expires_at` is `null`. No institutional window is agreed
  (decision register D11/D15), and inventing one would risk re-claiming a key
  that still describes a completed effect (§20/§21).

---

## 8. Audit evidence

Every mutation writes one append-only `audit_event` **inside the same
transaction** as the case change
(`docs/07-Database/11-Audit_Data_Model.md` §41):

| Command | Action |
| --- | --- |
| create | `case.created` |
| assign to a person or team | `case.assigned` |
| take | `case.taken` |
| priority | `case.priority_changed` |
| escalate | `case.escalated` |
| move the deadline | `case.deadline_moved` |
| tasks | `case.task_added`, `case.task_done`, `case.task_cancelled` |
| linked records | `case.link_added`, `case.link_removed`, on both cases when it is a case |
| contact with the customer | `case.acknowledgement_recorded`, `case.final_answer_recorded` |
| any other transition | `case.status_changed` |
| resolve | `case.resolved` |
| close | `case.closed` |
| reopen | `case.reopened` |
| move to another branch | `case.branch_moved` |

Each event records the tenant, the actor (`Principal.subject`), the case as
`resource_type = CASE`, the before/after status and assignee, what else the
command changed, and the reassignment flag. A reason is recorded only as given. If the audit write fails, the case mutation fails with it.

Titles, references and other text are never recorded, only IDs.

Opening a **restricted** case or any part of it writes `case.restricted_access`
before the answer is sent; if it cannot be written, nothing is shown. A refused attempt is
recorded as `DENIED`. Other reads are not audited.

### 8.1 Event

Opening a case and each status change put `case.status.changed` v0.1 in the outbox, in the same
transaction (`schemas/events/case-status.v0.1.schema.json`). A restricted case sends none.

---

## 9. Concurrency

Every case carries a `version`. A command must send `expected_version`; the store
updates with `WHERE version = expected_version` and increments on success. A
stale caller gets `409 BANKOS_RESOURCE_VERSION_CONFLICT` and must reload. The
transaction then rolls back, so the losing attempt leaves no audit event.

The pure state machine deliberately cannot provide this guarantee; it is storage's
job (the same split as B13a/B13b).

---

## 10. Errors

| Code | Status | Meaning |
| --- | --- | --- |
| `BANKOS_VALIDATION_ERROR` | 400 | Field, body or query shape |
| `BANKOS_IDEMPOTENCY_KEY_REQUIRED` | 400 | Missing header |
| `BANKOS_IDEMPOTENCY_KEY_INVALID` | 400 | Key outside 8–255 characters |
| `BANKOS_AUTH_INVALID_TOKEN` | 401 | No or invalid token |
| `BANKOS_AUTH_PERMISSION_DENIED` | 403 | Missing capability, wrong tenant, or no staff record |
| `BANKOS_CASE_NOT_FOUND` | 404 | No such case, or one the caller cannot see |
| `BANKOS_CASE_TYPE_UNKNOWN` | 400 | Not on the institution's list, or retired |
| `BANKOS_CASE_BRANCH_REQUIRED` | 400 | The caller has several branches and named none |
| `BANKOS_CASE_BRANCH_NOT_ALLOWED` | 403 | The caller has no branch, or named one that is not theirs |
| `BANKOS_CASE_ALREADY_TAKEN` | 409 | Taking a case someone has |
| `BANKOS_CASE_NOT_YOUR_TEAM` | 403 | Taking a case that waits for another team |
| `BANKOS_CASE_DEADLINE_FIXED` | 409 | Moving a deadline that is paused, or on a resolved or closed case |
| `BANKOS_CASE_CLOSE_BLOCKED` | 409 | A closing rule is unmet. `details` names every one |
| `BANKOS_CASE_SECOND_PERSON` | 409 | Whoever resolved it tried to close it, and nothing else is missing |
| `BANKOS_CASE_TASK_NOT_FOUND` | 404 | No such task on this case |
| `BANKOS_CASE_LINK_NOT_FOUND` | 404 | No such linked record on this case, or it is a case the caller cannot see |
| `BANKOS_REQUEST_NOT_FOUND` | 404 | The request to link does not exist, or the caller cannot see it |
| `BANKOS_RESOURCE_VERSION_CONFLICT` | 409 | Stale `expected_version` |
| `BANKOS_INVALID_STATE` | 409 | Illegal transition, reopen of a non-closed case, in-progress or unknown keyed request, finished task, record already linked, request already linked to a case, or a limit reached |
| `BANKOS_CASE_RESOLUTION_REQUIRED` | 409 | Resolving without a note |
| `BANKOS_CASE_EVIDENCE_DUPLICATE` | 409 | The document is already attached to this case (B25b) |
| `BANKOS_IDEMPOTENCY_KEY_REUSED` | 409 | Same key, different payload |
| `BANKOS_IDEMPOTENCY_RECORD_EXPIRED` | 409 | Key past its retention window |

---

## 11. Implementation notes

- Domain: `apps/api/src/domain/case.ts` (pure; no I/O, no clock).
- Store and transaction control: `apps/api/src/persistence/case-store.ts`, with
  shared plumbing in `case-support.ts`.
- Annotation rules and store: `apps/api/src/domain/case-annotations.ts` and
  `apps/api/src/persistence/case-annotation-store.ts` (B25b).
- Routes: `apps/api/src/http/case-routes.ts`, mounted by `createApp` only when a
  case service is supplied.
- Schema: `db/migrations/0007_case_lifecycle.sql`,
  `db/migrations/0008_idempotency_response_reference.sql` and
  `db/migrations/0009_case_annotations.sql`; `0022_case_visibility.sql` (W5.1);
  `0023_case_teams.sql` (W5.2); `0024_case_deadlines_tasks_links.sql` (W5.3).
- Tasks and linked records: `apps/api/src/domain/case-work.ts`, `case-work-store.ts` and
  `case-work-routes.ts`. History: `case-history-store.ts`.
- Complaints, closing rules and the summary: `apps/api/src/domain/case-closing.ts`,
  `case-complaint-store.ts` and `case-summary-store.ts`.
- Lists: `apps/api/src/persistence/case-list-store.ts`.
- Contract: `schemas/openapi/mvp-read-and-status.openapi.json` (`0.6.0-draft`).
- The domain works in identity-provider subjects; the store translates to
  `staff_user` rows. A subject with no staff row cannot open a case
  (`unknown_actor`), because `case_record.opened_by` references one.

---

## 12. Known gaps and follow-ups

1. **No customer-facing comments** — B27; B25b implements internal comments only
   (`17-Case_Annotations.md`).
2. **No document upload or verification** — B25b stores governed references; the
   Enterprise Document platform owns bytes and integrity.
3. **No screen to load branches, case types and teams** — an operator loads them; the runbook is W5.5.
4. **No screen for teams, taking, priority, escalating, moving a deadline, tasks, linked records,
   search, the history or the new filters** — W5.5.
5. **No `PENDING_APPROVAL` or resolution approval** — needs the Workflow module
   and a reviewed closure policy (BANKOS-CASE-220).
6. **No severity or automatic escalation.**
7. **An open required task does not block closing** — closing rules are W5.4.
8. **An operator sets each type's deadline hours** — there is no screen for it.
9. **No idempotency retention window** — decision D11/D15; `expires_at` is null.
10. **Replay returns current state, not the original response body** — recorded
    above; revisit if a client needs byte-identical replay.
11. **Reads of ordinary cases are not audited** — B10. Restricted ones are (W5.1).
12. **New capability `case.update`** is added to the provisional role matrix and
    must be reviewed with the institution like the rest of it.

---

## 13. Acceptance criteria

- [x] Illegal transitions are refused; status is not settable.
- [x] Concurrent writers cannot both decide; the stale one conflicts and leaves
      no evidence.
- [x] Every mutation writes its audit event in the same transaction.
- [x] Closing a case cannot change a CBA operation's `UNKNOWN`.
- [x] `npm test` and `npm run test:db` pass locally (recorded in the PR).

---

## 14. Reviewed decisions (2026-10-19)

Reviewed before implementation; all five recommendations were accepted.

1. **Lifecycle** — adopt the PRD vocabulary, defer `PENDING_APPROVAL` and
   per-type configuration.
2. **Assignment** — one `assignee_subject`, defer teams/queues.
3. **Comments** — internal only, in B25b.
4. **Evidence** — append-only references, in B25b.
5. **Delivery** — B25a (spine) then B25b (annotations).
