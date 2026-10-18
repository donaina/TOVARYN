---
id: BOS-IMPL-FULL-001
title: TOVARYN Full Platform Build Program
version: 0.1.0
status: Draft
owner: Product, Architecture, Engineering and Security
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-29
---

# Full platform build program

## Purpose and authority

This document extends the [reference MVP backlog](15-Practical_Engineering_Backlog.md) through **every module in the [module catalog](../03-Modules/README.md)**. It gives an IDE agent and engineering team a dependency-aware build sequence, required design artifacts and objective stage exits. Read it with the [module engineering catalog](18-Module_Engineering_Catalog.md) and [contract pack specification](19-Module_Contract_Pack.md). The [Master PRD](../02-Product/01-Master_PRD.md) and each module PRD remain the product requirements. The CBA remains system of record for its owned records and financial postings.

This is a **complete program for producing the implementation**. It does not freeze a real bank's policies, CBA version, regulator interpretation or production architecture. Those inputs are recorded at the gate where they become necessary. A feature is not build-ready just because this document names it; its contract pack must be reviewed first.

## Delivery model

- **One program, many independently releasable increments.** Do not generate the whole codebase in one prompt or one change set. The MVP reference release covers B00–B33. Later increments below have distinct contracts, tests, security review and release evidence.
- **Canonical domain contracts, adapter-specific mappings.** UI, partner and module code never depend on Fineract field names. Each additional CBA adapter must pass the same canonical contract suite; vendor capabilities may differ and are explicitly negotiated.
- **Module boundaries precede physical services.** Begin as well-separated packages/services in the selected deployment model. Split or scale after measured need, with migrations and observability. No shared-table shortcuts across ownership boundaries.
- **No single-host assumption beyond synthetic reference testing.** A production topology, HA, RPO/RTO, secret manager and data location are selected with a named institution.
- **Financial safety is operation-specific.** Every posting, account restriction, card action, settlement instruction, fee, limit or treasury execution has its own authorization, idempotency, finality, enquiry and reconciliation contract before implementation.

## Release train

| Wave | Product phase and modules | Prerequisite | Design/build output | Exit evidence |
|---|---|---|---|---|
| W0 | Phase 0: product and architecture foundation | Current draft baseline | Resolve reference ADRs, MVP scope, synthetic data and contract process | Reviewed scope, architecture, traceability and backlog; no claim of institution approval |
| W1 | Phase 1: IAM, administration, audit, notifications, observability, security foundation, minimum integration, operations shell | W0 | B00–B12, institution/tenant/branch model, canonical enquiry, private data plane | G0/G1 from backlog; denial and audit tests; restore plan |
| W2 | Phase 2: workflow, operations, Customer 360, basic cases and reporting | W1 | B13–B33 synthetic reference release | G2–G4; six journeys, unknown-outcome recovery, restore and measured capacity |
| W3 | Phase 3: enterprise integration hub and second CBA adapter | W2 | Connector registry, credential references, mapping/versioning, sandbox and adapter conformance kit | Second adapter passes canonical read/write outcome suite; failure isolation and replay controls |
| W4 | Phase 4: enterprise document management and search foundation | W1/W2 and ADR-0009/0010 | Object store, metadata, malware scanning, retention, legal hold, access-controlled index | Unauthorized document/search denial, restore, deletion/hold and index consistency |
| W5 | Phase 5: full CRM and case/complaint management | W2/W4 | Relationship/lead/opportunity data, interaction timeline, complaint SLA and evidence | Scoped customer history, case handoff, retention and complaint reporting |
| W6 | Phase 6: BaaS, developer platform and pricing/billing foundation | W3/W5 | Partner lifecycle, credential issuance, entitlements, webhooks, sandbox, usage and invoice evidence | Cross-partner isolation, rate limiting, webhook signatures/retries and billing reconciliation |
| W7 | Phase 7: reconciliation and settlement operations | W3, named financial sources | Ingestion, deterministic matching, breaks, investigation and controlled adjustment requests | Source totals, immutable provenance, rerun determinism, zero silent drops, finance sign-off |
| W8 | Phase 8: enterprise data, analytics and command center | W5/W7 | Governed pipelines, metrics definitions, reporting, lineage and executive views | Freshness, metric reconciliation, row/column security, export and lineage tests |
| W9 | Phase 9: digital channels and digital identity | W3/W6 and bank policy | Channel/session/device/limit contracts, customer verification and channel orchestration | Threat model, device/auth recovery, limits, fraud hooks and transaction finality tests |
| W10 | Phase 10: card services | W9 and processor contract | Card lifecycle adapter, tokenized references, controls, disputes and support view | Processor state reconciliation, PCI boundary review, dual control for sensitive actions |
| W11 | Phase 11: treasury operations | W7/W8 and treasury owners | Position/obligation views, approvals, counterparty references and alerts | Source reconciliation, cut-off/calendar, limits and authorized instruction evidence |
| W12 | Phase 12: risk and financial crime | W7–W11 as applicable | Rules, alert/case investigation, watchlist connectors and control reporting | False-positive review, explainable evidence, access segregation and regulator-approved processes |
| W13 | Phase 13: AI banking platform | W4/W8/W12 and ADR-0012 | AI gateway, retrieval, prompt/model registry, evaluation and human review | Data authorization, prompt-injection tests, source attribution, privacy and action-denial tests |
| W14 | Phase 14: product factory | W3/W9 and CBA product contract | Versioned templates, eligibility, approvals and controlled publishing | Simulation, effective-date and rollback tests; CBA remains product-accounting authority |
| W15 | Phase 15: ecosystem: marketplace, white-label, testing, scheduler, DevOps, continuity and platform extensions | W6/W13/W14 as relevant | Signed extension packaging, theming, scheduled jobs, test harnesses, deployment and DR automation | Supply-chain, tenancy, scheduler lease, compatibility, accessibility and DR exercises |

The phases are **dependency gates, not calendar commitments**. W4–W8 may overlap where their prerequisites and teams are independent. One wave may contain multiple releases. Enterprise Security, Observability, Testing, DevOps and Business Continuity are cross-cutting modules improved throughout, not deferred until W15.

## Engineering workstream per module

For each module in [the catalog](18-Module_Engineering_Catalog.md), create a tracked workstream in this order:

1. **Scope decision:** map PRD requirement IDs to a minimum release slice, explicit exclusions and named policy owner. Review integration/data authority and ADR dependencies.
2. **Contract pack:** complete [the mandatory pack](19-Module_Contract_Pack.md): actors/permissions, state machine, OpenAPI, event schemas, data model/migrations, UI states, external mapping, failure/unknown handling, retention and operational controls. Mark unknowns as blockers, not guessed defaults.
3. **Threat and failure design:** diagram trust boundaries, data flows, abuse paths and third-party dependencies; define timeout/finality, safe retry, idempotency and recovery for every mutation.
4. **Vertical implementation:** smallest usable journey through API/domain/adapter/data/UI/worker/audit. Keep feature disabled until gate. A mock is a development aid, never evidence of CBA finality.
5. **Contract and integration proof:** provider sandbox fixtures and version-specific tests, consumer compatibility, migration forward/restore, authorization negative cases, concurrency and resilience tests.
6. **Release and operations:** CI artifact, dependency/secret/static scans, reviewed configuration, deploy/rollback or roll-forward, backup, dashboards, alerts, runbooks and training; measure capacity and performance.
7. **Acceptance:** product owner checks the journey, security reviews high-risk controls, operations accepts recovery, and the institution signs where its policy or money movement is involved.

## Cross-cutting release gates

| Gate | Applies to | Minimum evidence |
|---|---|---|
| R0 design-ready | Any module | PRD traceability, approved minimum slice, contract pack, data owner, external version, decisions and threat model |
| R1 merge-ready | Every change | Reviewed diff, type/lint/build, unit and negative authorization tests, API/event compatibility, migration checks, secret/dependency scan and no sensitive fixtures |
| R2 integration-ready | Cross-module/provider work | Consumer/provider tests, tenant/branch scopes, timeout/error semantics, idempotency, audit, replay/duplicate and outage recovery |
| R3 synthetic release | Test environment | E2E journeys, restore, load/capacity, alert/runbook and rollback evidence, no public data ports |
| R4 institution pilot | Real institution | Named owners, bank-approved rules, security assessment, privacy/legal/regulatory review, CBA contract verification, penetration test findings addressed, DR exercise and formal go/no-go |
| R5 production expansion | Wider use | Operational SLOs/RPO/RTO agreed and measured, incident process, capacity plan, change governance, ongoing vulnerability management and periodic access review |

No agent may mark R4/R5 from local tests. CI passing R1 does not imply R2–R5.

## Definition of ready and done

A ticket is **ready** only when the requirement, actor, authoritative data source, permission, input/output, state/finality, error behavior, acceptance evidence and dependency are known. A ticket involving real money or production customer data also needs named bank control owners. A ticket is **done** only when code/contracts/migrations/UX/observability/runbook and applicable positive/negative tests are reviewed together, and the gate record links actual evidence. Release labels reflect the highest gate passed.

## Document inventory and remaining external inputs

Existing repository: Master PRD, 33 module PRDs, product roadmap, ADRs, architecture/engineering/API/data/UX/operations standards, reference MVP contracts, B00–B38 backlog and code scaffold. New catalog and pack requirements cover every module's implementation path. Still **not knowable from a generic product specification**: each institution's CBA and processor behavior, identity/KYC/AML policies, local regulatory interpretation, retention/data location, approval limits, production topology, support staffing and capacity. Those are acquired and signed at R0/R4 per module; do not treat absence as permission to default them.

## Using an IDE agent beyond the MVP

After completing the bootstrap in [IDE Build Handoff](16-IDE_Build_Handoff.md), give the agent **one module and one release slice**. Prompt:

> Implement wave W[number], module [name], slice [journey]. Read `AGENTS.md`, its PRD, `17-Full_Platform_Build_Program.md`, `18-Module_Engineering_Catalog.md`, and `19-Module_Contract_Pack.md`. First create the complete contract pack and trace each PRD requirement. Identify missing external facts and stop that dependent implementation until verified. Then implement the smallest vertical slice and run R0–R3 gates as applicable. Return changed files, test outputs, security review findings, unresolved policy decisions and the actual gate status. Do not begin another module or claim production readiness.

Human reviewers approve R0 design and later high-risk changes. The agent's output can draft evidence; it cannot approve itself. Each bounded slice uses an issue-linked branch and PR under the [GitHub Delivery Workflow](21-GitHub_Delivery_Workflow.md); stage gates aggregate merged PRs.
