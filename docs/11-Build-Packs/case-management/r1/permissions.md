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

## Three checks, all required

1. **Permission** for the action, in the caller's institution.
2. **Branch.** The case belongs to a branch on the person's profile, or the person has
   `case.all_branches`.
3. **Restricted cases** also need one of:
   - `case.view_restricted`;
   - being the person it is assigned to;
   - being a current member of the team it is assigned to.

Moving a restricted case to someone else ends the earlier person's access. Having opened it
gives none.

## Branches

Owner's decision 5. A person's branches come from their profile in the identity provider
(`branch_ids` in the token), never from the request.

| On the person's profile | Cases they reach |
|---|---|
| One branch | That branch's |
| Several branches | Those branches' |
| `case.all_branches` *new* | Every branch's, and cases with no branch |
| Neither | None |

- `case.all_branches` widens where a person's other permissions apply; it adds no action.
  Only the platform administrator role includes it. For anyone else it is given to the
  person, through a small extra role, `staff.all_branches`, that holds nothing else.
- **Being assigned a case, or being in its team, does not cross branches.** The profile must
  allow it. TOVARYN cannot read a colleague's profile, so the assign form warns about this
  when the case or team spans branches.
- **A new case** takes the officer's branch. With several, they choose. With all branches,
  they choose from the institution's list.
- **Moving a case to another branch** needs `case.assign`, access to the case now, and a
  reason. It clears the person and team, and the mover may lose sight of it.
- **Older cases have no branch.** Only `case.all_branches` reaches them, until moved to one.
- **The check starts when the institution's branch list is first loaded**, and cannot be
  switched off again by retiring branches. Until then every case is visible across the
  institution, as today, so a pilot must load it. Give staff their branches first, or they
  will see nothing.
- This is stricter than the existing rule for requests, where a profile with no branch
  reaches every branch. Requests are not changed here; see `25-Pending_Work.md`.

## Matrix

New permissions are marked *new*. Grants are provisional, like the existing role matrix (D06).

| Action | Permission | Officer | Manager | Compliance |
|---|---|---|---|---|
| List, read, history, summary | `case.view` | Yes | Yes | Yes |
| The same for restricted cases | `case.view_restricted` *new* | Only if assigned | Yes | Yes |
| The same for other branches | `case.all_branches` *new* | If on their profile | If on their profile | If on their profile |
| Open a case, of any type | `case.create` | Yes | No, as today | No |
| Take an unassigned case | `case.take` *new* | Yes | Yes | No |
| Assign to a person or team, move to another branch | `case.assign` | No | Yes | No |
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
  gives access, within the branches on their profile. The form says so.

## Everywhere a case can show up

The same rule, from one shared function, covers every place that reads or names a case:

| Place | Without access to the case |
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

- Another institution's case, a missing one, another branch's and a hidden one all answer **404**.
- A missing permission answers 403.
- A refused attempt to open a restricted case is recorded in the audit trail, and so is
  every successful opening of one.
- After opening a restricted case without access to it, the caller gets its ID, type and
  time only. Repeating the request gives the same, never the case as it is now.
