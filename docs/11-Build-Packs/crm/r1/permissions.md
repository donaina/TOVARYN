---
id: BOS-IMPL-BUILD-PACK-CRM-R1-PERMISSIONS
title: CRM permissions — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2027-01-02
---

# CRM permissions — r1

Deny by default. Every check happens in the API and again in the store.

## Three checks, all required

1. **Permission** for the action, in the caller's institution. Anything about a customer also
   needs `customer.read`.
2. **Branch**, as below.
3. **Restricted notes** also need one of: `crm.view_restricted`, being the author, or being
   the customer's relationship manager now.

## Branches

Owner's decision 2. A person's branches come from their profile (`branch_ids` in the
token), as for cases.

| Record | Who reaches it |
|---|---|
| Name, status, accounts from the core banking system | Everyone with `customer.read`, as today |
| Who the relationship manager is, and their branch | Everyone with `crm.view` |
| Notes, contacts, planned contacts, opportunities | The branch where it was written, or the branch that looks after the customer now |
| Leads and what is recorded about them | The lead's branch |

- `crm.all_branches` *new* reaches every branch. It joins `case.all_branches` in the
  existing `staff.all_branches` role, so **whoever has that role today gains it here too.**
- A profile with no branch reaches none of these records. As for cases, the check starts when the
  institution's branch list is first loaded.
- **A new record** takes the writer's branch. With several, they choose.
- **Giving a customer to another branch shows that branch every ordinary note about them,
  old ones too.** The form says so. The earlier branch keeps what it wrote.
- A relationship manager whose profile lacks the customer's branch does not gain it.
  TOVARYN cannot read a colleague's profile, so the form warns.
- **"My customers" always lists all of one's own,** whatever their branch: who looks after whom
  is open to everyone with `crm.view` (settled in step 2).
- **Being asked to make a planned contact opens nothing.** Without the branch they do not see
  it, and the form warns (settled in step 3).
- **Why** a customer changed hands is shown only to those who reach the customer's records.
- TOVARYN does not know which branch the core banking system has for a customer. The branch
  here says who looks after them, and the page says it that way.

## Matrix

Grants are provisional, like the existing role matrix (D06).

| Action | Permission | Officer | Manager | Compliance |
|---|---|---|---|---|
| Read notes, contacts, timeline, leads, opportunities, summary | `crm.view` *new* | Yes | Yes | No |
| Write them, plan and finish contacts, move a lead or opportunity | `crm.record` *new* | Yes | Yes | No |
| See "My customers" | `crm.view` | Own | Own, and others' in their branches | No |
| Assign a relationship manager or branch; give a lead to someone else | `crm.assign` *new* | No | Yes | No |
| Read any restricted note in reach | `crm.view_restricted` *new* | Only own, or as relationship manager | Yes | No |
| Withdraw a note or contact | `crm.record` and being the author, or `crm.assign` | Own | Any in reach | No |
| Every branch | `crm.all_branches` *new* | If on their profile | If on their profile | No |

- **Compliance officers** cannot open customers today, so they get none of this. They see
  that things happened, in the audit trail. Change this under D06 if an institution needs it.
- **Assigning a customer** who already has a branch needs that branch on the caller's
  profile, so one branch cannot take another's customer. The new branch may be any active one.
  A customer of no branch can be given by any manager who has a branch.
- **A lead** keeps its branch. Giving it to someone else changes the owner only.
- No step here needs a second person: nothing has an effect outside TOVARYN.

## Everywhere a record can show up

One shared function decides, as `casesFor` does for cases. A test fails if other code reads
these tables without it.

| Place | Without access |
|---|---|
| Customer page, lists, timeline, Home, summary, portfolio | Left out. The page says "that you can see" |
| One record by its ID | 404 |
| A restricted note | Left out, and not counted |
| A lead linked to a customer | Left out |
| Audit trail | IDs and actions for `audit.view` holders, never text |

The timeline shows cases, requests and documents only by their own modules' rules.

## Refusals

- Another institution's record, a missing one, another branch's and a hidden one all answer **404**.
- A missing permission answers 403.
- Opening a restricted note is recorded in the audit trail, and so is a refused attempt.
- Opening a customer is recorded too, from step 1, also when only TOVARYN's parts can be
  shown. If that cannot be recorded, the customer is not shown.
