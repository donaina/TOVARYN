---
id: BOS-IMP-025
title: Pending Work After the Staff Web Redesign
version: 0.1.0
status: Draft
category: Implementation
last_updated: 2026-12-30
---

# Pending work after the staff web redesign

Recorded 2026-12-30 with issue #173. This is a list, not an approval: each item
needs its own issue, and later-phase items their contract pack
(`19-Module_Contract_Pack.md`) before code.

## 1. To put the redesign live

1. Merge in order: PR #170, PR #172 (request list data), the redesign (#173),
   the password page (#174).
2. Deploy to the reference VPS with `ops/runbooks/vps-deploy.md`, including the
   one-time theme step, then repeat the smoke tests and a live savings
   application from the web form (it could not be sent before #173).

## 2. Staff screens still missing

| Screen or feature | What exists | What is missing |
|---|---|---|
| Unconfirmed changes | Listed on Home and Approvals; enquire and resolve routes | A screen to check with the core banking system and record the result |
| Audit trail | Query route | The screen |
| Withdraw or assign a request | Routes for both | Buttons, and a way to choose a colleague |
| Reason on a request | Stored | Returned by the request route and shown to the checker |
| Current phone number beside the new one | Nothing | The adapter must read it, masked, after a contract probe |
| A customer's cases | Cases hold the customer number | A customer filter on the case list route |
| Buttons that match what a person may do | The server refuses what is not allowed | The session carries roles, not permissions, so some buttons show and are then refused |
| Staff directory | Free-text staff ID when assigning | A list to choose from, and a check that the person exists |
| Office and legal form | Typed as numbers | Lists read from the core banking system |
| Reason codes | Typed | A list per institution |
| Notifications | Route and worker | The screen |

## 3. Technical follow-ups

- Index for the outcome and customer filters on the request list; add it when a
  query plan on realistic volumes shows the need.
- Home looks for late cases among the 100 newest only; a "past deadline" filter
  on the case route would remove that limit.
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

33 modules are planned; 10 have a first working version. The partner portal and
customer app screens have not been started. Order and gates are in
`17-Full_Platform_Build_Program.md`.
