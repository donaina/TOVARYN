---
id: BOS-PILOT-EXP-001
title: TOVARYN Expanded Reference MVP
version: 0.1.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN MVP Definition
last_updated: 2026-09-28
---

# Expanded Reference MVP

## Decision and boundary

The phone change remains the first thin end-to-end control test, **not the finished MVP**. The reference release shall demonstrate a staff operating day over synthetic Fineract data: discover and understand a customer, onboard a new customer, open a savings account under an approved product, service an existing customer, handle an exception/case, and inspect outcomes and audit. Fineract remains authoritative for clients, accounts, product configuration and balances; TOVARYN owns requests, approvals, cases, audit and operational views. This is a proposed synthetic-data scope, not approval for a real bank pilot. It extends the [MVP definition](05-MVP_Definition.md) without bringing in payments, cash movement, credit decisions or the full case-management module.

Apache Fineract's published legacy API describes clients, client accounts and savings-account lifecycle operations. That establishes plausible integration targets, **not compatibility with the eventual deployed version or institution policy**. Verify the actual deployed version, tenant configuration, mandatory fields, product setup, maker-checker semantics and read-back before implementing any write. [Source: Apache Fineract legacy API](https://fineract.apache.org/docs/legacy/).

## Journeys and demonstrable results

| ID | Journey | Staff demonstration | System of record and controls | Exit evidence |
|---|---|---|---|---|
| J1 | Customer and account discovery | Search authorized customers; view profile, linked accounts, status and masked identifiers; open account detail and available transaction history | Fineract read through adapter; explicit source/time; branch and tenant scope | No cross-scope data, correct source and freshness, graceful dependency error |
| J2 | New customer onboarding | Maker enters minimum synthetic client information and evidence reference; checker reviews; approved request creates or resolves client in Fineract | Fineract client record; duplicate screening, four-eyes, field-level audit, unknown outcome enquiry | One approved request yields one confirmed client or an investigated `UNKNOWN`; rejected request yields none |
| J3 | Savings account application | From confirmed customer, maker chooses an allowed configured savings product; checker approves; adapter creates application and advances only through approved lifecycle steps | Fineract savings account; product/office validation, separate approval rules, no automatic activation unless explicit policy | Linked account/application reference and read-back status; no duplicate accounts after retry/timeout |
| J4 | Existing customer service | Maker requests phone change; different checker approves or rejects; read-back confirms outcome | Fineract client record; masked value, proof reference, conflict check, no blind retry | Approved, rejected, duplicate, stale-state and timeout scenarios pass |
| J5 | Exception and case operations | Staff opens a case against a customer or unresolved request, assigns owner, adds notes, changes status, and resolves with evidence | TOVARYN case record; tenant/branch access, audit and SLA clock; no CBA write | Case history and ownership visible; unresolved downstream outcome cannot be labeled successful by case closure |
| J6 | Daily oversight | Work queues for approvals, onboarding, account applications, cases and `UNKNOWN`; basic counts and age; audit drilldown; policy-driven notification | TOVARYN operational data; server-side scoped views; notification sent only on known/provisional policy | Counts reconcile to requests, worker restart retains jobs, audit reconstructs actors and outcomes |

The single-host Oracle VPS is a **reference test deployment**. Implement J1–J6 against synthetic data locally and on the VPS after the capacity and image checks. A production bank pilot needs separate security, compliance, CBA and operations acceptance.

## Delivery slices

1. **S0 environment and contracts:** pin test Fineract version; prove ARM64/runtime fit; seed synthetic clients, products and offices; verify create/read/update and savings lifecycle via isolated test calls; capture error and pending-approval responses.
2. **S1 discovery:** login, tenant/branch permissions, customer and account views, search, health and audit. This is a useful read-only release.
3. **S2 controlled servicing:** phone change end-to-end, approval/rejection, worker, outbox, read-back and ambiguous outcome queue.
4. **S3 onboarding:** new-client request, duplicate screening, approval, creation and outcome resolution. This is the second CBA write, contingent on S0 proof.
5. **S4 account application:** product selection and savings application creation with read-back; activation only if S0 proves a safe, separately approved policy. A created application alone is an acceptable S4 result when activation is withheld.
6. **S5 operations:** case queue, SLA and notification, dashboard, backup/restore, load and release evidence.

## Policy and data rules

- Use synthetic identity data only. Capture evidence as a reference/metadata record until document storage ADR-0009 is decided; no upload flow or durable document bytes in this cut.
- Onboarding is a **client-record creation**, not proof of identity or AML completion. A real bank must supply KYC, screening, consent, retention and beneficial-owner policy before production use.
- Savings-account application is not a deposit, withdrawal, transfer or guarantee of activation. Product configuration is read from Fineract; no TOVARYN-owned balance or ledger.
- Account creation and client creation need a durable request ID, request fingerprint, duplicate screening, external reference, preflight enquiry where possible and post-write read-back. A transport timeout can mean `UNKNOWN`; it never justifies a blind repeat.
- Multi-step onboarding/account creation is not an atomic distributed transaction. Partial success is recorded, enquired and assigned to an operator; no automatic compensating deletion.
- Role and object scope are enforced in the API and worker. Maker cannot approve their own request; a checker must have the correct institution, branch, action and product scope.
- Dates, required fields, notifications, SLA thresholds and approval routes come from the selected profile. MFB and commercial-bank profiles may vary in configuration; no claim of regulatory equivalence.

## Exit and fallbacks

S0 may reveal that the selected Fineract build cannot safely perform J2 or J3. Record the failed contract evidence and choose a supported deployed build or revise that journey through a product decision. Do not simulate a successful CBA write in the release acceptance demo. J1, J4–J6 can remain useful separately, but the expanded reference release requires an actual confirmed onboarding write and savings application creation on the synthetic test system.

See the [engineering backlog](../09-Implementation/15-Practical_Engineering_Backlog.md) for ordered work, dependencies and acceptance gates. The existing [phone contract](../06-API/13-Phone_Change_Contract.md) covers only J4; contracts for J2, J3 and J5 must be authored before implementation.
