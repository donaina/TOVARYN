---
id: BOS-IMP-025
title: Pending Work After the Staff Web Redesign
version: 0.1.0
status: Draft
category: Implementation
last_updated: 2027-01-01
---

# Pending work after the staff web redesign

Recorded 2026-12-30 with issue #173. This is a list, not an approval: each item
needs its own issue, and later-phase items their contract pack
(`19-Module_Contract_Pack.md`) before code.

## 1. To finish the redesign

Merged and deployed on 2026-12-30 (`c7b826b`). Still to check on the VPS: a
savings application and a new customer sent from the web forms and approved
through to the core. The savings form could not be sent before #173.

## 2. Staff screens

Every screen listed here on 2026-12-30 is built, merged and deployed (`746a4ed`).
Still to do on the VPS: look at them in a browser as each role.

Built in issue #179: withdraw and assign with a staff list, the reason on a
request, a customer's cases, and buttons that follow the person's permissions.
The staff list cannot say who may approve: TOVARYN stores names, and the identity
provider holds the roles.

Built in issue #181: checking and settling an unconfirmed change on its request,
and the audit trail screen.

Built in issue #183: the notifications list, read only. Sending from a screen waits
for the recipient and consent policy (D16).

Built in issue #185: offices and legal forms chosen by name, the current phone
number beside the new one, and a list of reasons per institution.

Still open:

- **Reason lists:** each institution must decide and approve its own. Until one is
  loaded, staff type the reason as before.
- A screen to maintain the reason list; an operator loads it for now
  (`docs/07-Database/CHANGELOG.md`, 0018).

## 3. Technical follow-ups

- Index for the outcome and customer filters on the request list; add it when a
  query plan on realistic volumes shows the need.
- The operation routes check the institution but not the branch, so a manager
  could settle another branch's change if they had its ID. The request route
  does check the branch.
- Requests treat a staff profile with no branch as every branch. Cases treat it as
  none (owner's decision, 2026-12-31). Decide whether requests should match.
- The customer page reads at most 500 requests.
- An automated browser check of the built app. Page tests run the real API
  routes in a simulated browser, not a real one.
- GitHub Actions has not run; every result so far is local. Billing may be the
  cause; the owner needs to check.

## 4. Owner or institution decisions

- D15 retention periods (`24-D15_Retention_Proposal.md`): proposed, not
  approved. Blocks automatic deletion and issue #34.
- PostHog analytics: deferred by the owner; reconsider before a pilot.
- G4 is GO for synthetic use only. A pilot (B34, B35) needs a named institution
  and its owners, identity federation with MFA, the approved role matrix, removal
  of the scripted test client (`tovaryn-e2e`), independent security review, the
  conditions in `docs/10-Operations/15-Release_Review.md` (sections 6 and 11, such
  as a larger host and a way to disable staff), and the open decisions in
  `20-Full_Build_Decision_Register.md`.

## 5. Later phases

Full case and complaint management is written, for made-up data. The owner accepted its
[design](../11-Build-Packs/case-management/r1/README.md) on 2026-12-31. The five steps:
who can see a case (#205), teams and list filters (#207), deadlines, tasks, related records and
history (#209), complaints, closing rules and the summary (#211), and the screens (#213).

It was deployed to the synthetic server on 2027-01-01 (`f77b83f`) and the made-up lists were
loaded, so that server must not go back to an earlier release. Results:
`ops/runbooks/vps-deploy.md`.

Still to do, each with the owner's go-ahead:

- Give a branch to the 291 older made-up cases there, or leave them for the checker alone to see.
- Independent review, and the r1 gates that need the running server.
- Screens to maintain the lists; an operator loads them for now.

Document management came first. The owner accepted its design for
made-up data on 2026-12-30: [ADR-0009](../../adr/ADR-0009-document-storage.md) and the
[r1 pack](../11-Build-Packs/document-management/r1/README.md). All five steps
are written and switched off: upload (#191), virus scanning (#193), opening, checking and
linking files (#195), the screens (#197), and server setup with backup (#199). It is
deployed but switched off: on 2026-12-31 the server missed the capacity gate, because swap
grew by more than allowed. It needs a larger server, or the owner's decision on the limit.
Results and steps: `ops/runbooks/document-storage.md`.

CRM is being built. The owner accepted its [design](../11-Build-Packs/crm/r1/README.md) on
2027-01-01, for made-up data. The five steps:

1. Built (#221), not deployed, no screens: the customer record, notes, and recording who opens a customer.
2. Built (#223), not deployed: relationship managers, "My customers", and the customer page when the
   core banking system is down. That page is the only screen.
3. Built (#225), not deployed, no screens: contacts, planned contacts and the timeline.
4. Next: leads, opportunities and the summary.
5. Screens, and made-up lists for the synthetic server.

33 modules are planned; 10 have a first working version. The partner portal and
customer app screens have not been started. Order and gates are in
`17-Full_Platform_Build_Program.md`.
