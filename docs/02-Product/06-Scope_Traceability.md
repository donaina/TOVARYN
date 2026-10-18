---
id: BOS-MVP-TRACE-001
title: TOVARYN MVP Scope Traceability
version: 0.3.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN MVP Definition
last_updated: 2026-09-28
---

# MVP Scope Traceability

## Purpose

This matrix maps the [MVP Definition](05-MVP_Definition.md) to the [Master PRD](01-Master_PRD.md), module specifications, roadmap sequence, and evidence needed for a pilot. It is a **draft scope map**, not approval to deploy a capability.

| MVP item | Master PRD anchor | Module owner | Roadmap placement | Pilot evidence |
|---|---|---|---|---|
| MVP-01 Identity & access | `BANKOS-IAM-001`–`004` | [IAM](../03-Modules/Identity_and_Access_Management_PRD.md) | Phase 1 | Staff and machine identities, server-side permission tests, privilege-change audit |
| MVP-02 Staff operations portal | `BANKOS-OPS-001`–`003` | [Operations](../03-Modules/Operations_Portal_PRD.md) | Phase 1 shell; Phase 2 work queues | Authorized task visibility, request states, error and accessibility review |
| MVP-03 Customer 360 | `BANKOS-CUST-001`–`003` | [CRM](../03-Modules/CRM_and_Customer_360_PRD.md) | Phase 2, after adapter enquiry | Customer/account source attribution, masking, permission and stale-data behavior |
| MVP-04 CBA adapter | `BANKOS-INT-001`–`005` | [Integration Hub](../03-Modules/Enterprise_Integration_Hub_PRD.md) | Phase 1 minimum; Phase 3 expansion | One selected CBA contract, enquiry tests, write/outcome tests, health and correlation |
| MVP-05 Workflow & approvals | `BANKOS-WF-001`–`004` | [Workflow](../03-Modules/Workflow_and_Approvals_PRD.md) | Phase 2 | Maker-checker separation, rejection, assignment, SLA and approval history |
| MVP-06 Operational requests | `BANKOS-OPS-001`–`003`, `BANKOS-INT-005` | [Operations](../03-Modules/Operations_Portal_PRD.md) | Phase 2 | State transitions, evidence, unknown outcome, controlled resolution |
| MVP-07 Integration foundation | `BANKOS-INT-001`–`005`, `BANKOS-EVT-001`–`003` | [Integration Hub](../03-Modules/Enterprise_Integration_Hub_PRD.md) | Phase 1 minimum; Phase 3 expansion | Failure classification, retry safety, contract tests, dependency health |
| MVP-08 Audit | `BANKOS-AUD-001`–`003` | [Audit](../03-Modules/Audit_and_Compliance_PRD.md) | Phase 1 | Reconstruct actor, action, authorization, approval, external reference, outcome |
| MVP-09 Configuration | `BANKOS-CFG-001`–`003` | [Administration](../03-Modules/Platform_Administration_PRD.md) | Phase 1 | Change validation, authorization, version history and rollback path |
| MVP-10 Notification | `BANKOS-NOT-001`–`003` | [Notifications](../03-Modules/Notification_Platform_PRD.md) | Phase 1 foundation; Phase 2 journey | One approved provider, template, status and delivery history |
| MVP-11 Basic reporting | `BANKOS-RPT-001`–`002` | [Reporting](../03-Modules/Reporting_and_Analytics_PRD.md) | Phase 1 framework; Phase 2 metrics | Agreed metric definitions and authorized operational views |

The phase entries identify dependencies rather than committing to calendar dates. Full module specifications are broader than the listed MVP slice.

The proposed read and status endpoints are documented in the [MVP Contract Baseline](../06-API/12-MVP_Contract_Baseline.md).

## Selected pilot operation gate

The [reference pilot](07-Reference_Pilot.md) selects a maker-checker customer
phone number change against a Fineract test instance. Before implementing this
CBA write, the institution and product owners shall record:

1. The exact use case, actor, maker-checker rule, and CBA capability.
2. The authoritative system for each affected record and the before/after state source.
3. The canonical request, response, external reference, and idempotency scope.
4. Timeout classification, status enquiry, reconciliation, and manual intervention ownership.
5. Whether the operation moves money or changes a financial contract; if so, the extra financial controls and approvals.
6. Support ownership, audit evidence, test cases, and pilot rollback or containment procedure.

A timed-out write remains an **unknown outcome** until evidence resolves it. No channel or staff UI should invite blind resubmission.

## Decision dependencies

The pilot requires accepted decisions for the deployment and data/identity boundaries it uses. At minimum, review [ADR-0001](../../adr/ADR-0001-default-multi-tenancy-model.md), [ADR-0002](../../adr/ADR-0002-initial-deployment-model.md), [ADR-0003](../../adr/ADR-0003-cba-adapter-boundary.md), [ADR-0004](../../adr/ADR-0004-primary-transactional-database.md), [ADR-0007](../../adr/ADR-0007-api-gateway.md), [ADR-0008](../../adr/ADR-0008-identity-provider-strategy.md), and [ADR-0011](../../adr/ADR-0011-observability-stack.md). Other ADRs become blocking if the chosen pilot uses their capabilities. A proposed ADR is not an accepted design.

## Explicit deferrals

The pilot does not require the full BaaS portal, treasury, card services, product factory, AI platform, marketplace, full reconciliation suite, or additional CBA adapters. Their PRDs remain part of the long-term product scope.

## Approval record

| Item | Status | Owner |
|---|---|---|
| Reference bank profile and first adapter | Configurable bank profile; Fineract test instance selected | Product and Architecture |
| Selected servicing/write operation | Phone change first; client onboarding and savings application added for synthetic release subject to G0 | Product and Operations |
| Financial-control classification | Customer-data change; verify institution-specific controls | Risk, Compliance and Operations |
| MVP scope and acceptance evidence | Draft | Product Management |
| Pilot production readiness | Pending | Engineering, Security and Operations |

A real institution, its CBA configuration, policy owners and production approval remain unselected.

## Expanded reference journey trace

The [expanded reference MVP](08-Expanded_Reference_MVP.md) maps J1 discovery to MVP-03/04; J2 onboarding and J3 savings application to MVP-04/05/06/07; J4 servicing to MVP-04/05/06; J5 cases to MVP-02/06; and J6 oversight to MVP-02/08/10/11. J2/J3 require validated Fineract contracts and policy gates. The [engineering backlog](../09-Implementation/15-Practical_Engineering_Backlog.md) maps these journeys to B00–B33. This extends the **reference implementation slice**; it does not include payments, the full onboarding/KYC platform, or production bank approval.
