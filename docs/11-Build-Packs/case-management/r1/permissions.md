---
id: BOS-IMPL-BUILD-PACK-CASES-R1-PERMISSIONS
title: Case and complaint permissions — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-31
---

# Case and complaint permissions — r1

Deny by default. Every check happens in the API and again in the store.

## Two checks, both required

1. **Permission** for the action, in the caller's institution.
2. **May this person see this case?** An ordinary case: yes, with `case.view`. A
   restricted case needs `case.view` and one of:
   - `case.view_restricted`;
   - being the person it is assigned to;
   - being a current member of the team it is assigned to.

Moving a restricted case to someone else ends the earlier person's access. Having opened it
gives none.

There is no branch check in r1 (decision 5).

## Matrix

New permissions are marked *new*. Grants are provisional, like the existing role matrix (D06).

| Action | Permission | Officer | Manager | Compliance |
|---|---|---|---|---|
| List, read, history, summary | `case.view` | Yes | Yes | Yes |
| The same for restricted cases | `case.view_restricted` *new* | Only if assigned | Yes | Yes |
| Open a case, of any type | `case.create` | Yes | No, as today | No |
| Take an unassigned case | `case.take` *new* | Yes | Yes | No |
| Assign to a person or team | `case.assign` | No | Yes | No |
| Move status, change priority, escalate, tasks, related records | `case.update` | Yes | Yes | No |
| Record contact with the customer | `case.update` | Yes | Yes | No |
| Move a deadline | `case.deadline` *new* | No | Yes | No |
| Comment | `case.comment` | Yes | Yes | Yes |
| Add evidence | `case.evidence` | Yes | Yes | Yes |
| Close, reopen | `case.close` | No | Yes | No |

- **Two people:** where the type asks for it, and for every complaint, whoever last
  resolved the case cannot close it (409). This applies to administrators too.
- **Take** works on a case with nobody assigned that is in the caller's own team or in no
  team. It cannot take a case from a colleague.
- **Finish a task:** `case.update`, or being the person the task was given to.
- On a restricted case, a task can go only to the assigned person or a member of its team.
- TOVARYN does not know a colleague's role, so assigning a restricted case is itself what
  gives access. The form says so.

## Everywhere a case can show up

The same rule, from one shared function, covers every place that reads or names a case:

| Place | Without access to a restricted case |
|---|---|
| Case list, a customer's cases, Home, summary | Left out. The page always says it covers "cases you can see" |
| Case, comments, evidence, tasks, history | 404 |
| Related cases | Left out |
| Documents linked to the case | The link gives no access, and is not listed |
| Linking a document or another case to it | 404 |
| Audit trail | Shown to `audit.view` holders: IDs and states, never text |

Documents today accept any case in the institution (`document-access.ts` and
`document-work.ts`). Step 1 changes both.

## Refusals

- Another institution's case, a missing one and a hidden one all answer **404**.
- A missing permission answers 403.
- A refused attempt to open a restricted case is recorded in the audit trail, and so is
  every successful opening of one.
- After opening a restricted case without access to it, the caller gets its ID, type and
  time only. Repeating the request gives the same, never the case as it is now.
