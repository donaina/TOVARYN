---
id: BOS-IMPL-DECISIONS-001
title: TOVARYN Full Build Decision Register
version: 0.2.2
status: Draft
owner: Product and Architecture
category: Implementation
parent: TOVARYN Full Platform Build Program
last_updated: 2026-12-13
---

# Full build decision register

This register distinguishes **reference decisions already made** from missing facts and bank-specific policy. A coding agent may implement against synthetic profiles where explicitly allowed, but must not promote a placeholder to a production rule. Update each row with owner, evidence, decision date and ADR/pack link before the indicated gate. `Reference` means only the synthetic MVP scope in the ADRs; `Open` is not approval.

| ID | Decision / evidence required | Current status | Required by / accountable owner |
|---|---|---|---|
| D01 | Target institution, legal entity, pilot users and supported jurisdictions | Open | R4 / Product, bank sponsor |
| D02 | CBA deployment version, tenant topology, client/account/transaction contract and credentials | Open; Fineract reference adapter selected | G0 and each adapter R2 / Integration owner |
| D03 | Actual Oracle VM resources, current workloads, domain/ports and image architecture | Open; 2 OCPU/12 GB assumed | G0/B29 / Platform owner |
| D04 | Production tenant isolation, network and HA topology | Reference ADR-0001/0002 only | R4 / Architecture, bank security |
| D05 | Production identity federation, MFA, service principals and access review | Keycloak reference ADR-0008 only | R4 / IAM, bank security |
| D06 | Role, institution/branch/product scopes and maker-checker matrix for each action | Draft patterns, no bank policy | R0 per action / Operations, Risk |
| D07 | Customer identity verification, KYC/AML, consent and beneficial-owner rules | Open | Before real onboarding / Compliance, bank |
| D08 | Phone normalization, proof, approval and notice policy | Open | J4 real pilot / Operations, Privacy |
| D09 | Savings product eligibility, fees, account approval/activation and cut-offs | Open; no auto-activation | J3 R0/R4 / Product, Finance, CBA owner |
| D10 | Financial operation catalog: posting authority, limits, settlement, finality and reversal | Open; no money movement in reference | R0 for each financial operation / Finance, Risk, CBA owner |
| D11 | Idempotency/status enquiry/reconciliation mechanism per downstream provider | Open outside verified pilot calls | R0/R2 per write / Integration, Operations |
| D12 | Document bytes store, scan, legal hold and retention design | Storage, encryption and scanner accepted for synthetic use (ADR-0009, 2026-12-30; [r1 pack](../11-Build-Packs/document-management/r1/README.md)). Retention, hold and any real use stay open | W4 R0 / Data, Security, Legal |
| D13 | Search engine, index security, deletion and rebuild | ADR-0010 proposed | W4 R0 / Architecture, Privacy |
| D14 | AI gateway/model provider, prompt/data policy and permitted actions | ADR-0012 proposed | W13 R0 / AI, Security, Compliance |
| D15 | Bank data classification, residency, encryption keys, retention and purge | Generic standards only | R4; earlier for document/data designs / Bank DPO, Security |
| D16 | Notification channels, consent, provisional wording and provider | One sandbox provider planned | W2/R4 / Operations, Privacy |
| D17 | Partner entitlement, API products, webhook policy and commercial terms | Open | W6 R0 / BaaS/Product, Legal |
| D18 | Pricing, billing currency/rounding, usage dispute and tax | Open | W6 R0 / Finance, Legal |
| D19 | Reconciliation source contracts, matching tolerances, break owners and adjustment authority | Open | W7 R0 / Finance, Operations |
| D20 | Analytics metric semantics, freshness and authorized export | Open | W8 R0 / Data, Finance |
| D21 | Channel/customer auth, device recovery, transaction limits and fraud hooks | Open | W9 R0 / Digital, Risk, Security |
| D22 | Card processor, PCI boundary and issuer servicing permissions | Open | W10 R0 / Cards, Security |
| D23 | Treasury source/position authority, calendars, counterparties and limits | Open | W11 R0 / Treasury, Finance |
| D24 | Watchlist provider, screening policy, investigation retention and escalations | Open | W12 R0 / Financial Crime, Legal |
| D25 | Product factory-to-CBA mapping and effective-date rollback | Open | W14 R0 / Product, CBA owner |
| D26 | Extension signing, sandbox permissions and publisher trust | Open | W15 R0 / Platform, Security |
| D27 | Production CI/CD, secrets manager, image registry, change control and break-glass | Reference test stack only | R4 / DevOps, Security, Operations |
| D28 | Availability SLO, incident response, RPO/RTO, off-host backup and DR site | Open; synthetic restore planned | R4/R5 / Operations, bank sponsor |
| D29 | Regulatory/legal interpretation for each jurisdiction and licensed entity | Open; no compliance assertion | R4 / Bank legal/compliance |
| D30 | Independent penetration test scope, findings, remediation and sign-off | Open | R4 / Bank security, external assessor |

## How to use

A module contract pack links the rows it depends on. Record a precise answer and source evidence in the pack and, when architectural, an ADR. If a row is unresolved, mark the affected implementation or release gate `BLOCKED`; continue only work that does not depend on it. Never copy live credentials or real customer data into this register. The named owners are **roles to appoint**, not claims that a particular person has approved anything.

**D15 in practice.** Audit retention is one case of D15. TOVARYN therefore
enforces no audit deletion and retains evidence indefinitely until D15 is
answered, because `docs/07-Database/09-Data_Retention_and_Archival.md` §65
forbids inventing a period. The mechanism is prepared as ticket B12.2 and must
ship with **no seeded durations** (`docs/07-Database/11-Audit_Data_Model.md`
§57.7). B12.2a (configuration, legal hold, read-only status) is merged. B12.2b
(deletion/archival) remains blocked on D15 and on review of
[ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) and the
[B12.2b design](23-Audit_Retention_Deletion_Design.md). The design proposes
`recorded_at` as the deletion clock. B12.2a.1 has switched the read-only status
cutoff and time-scoped holds to `recorded_at`; ADR-0013 must still accept that
clock for deletion. No deletion path exists.

A [draft retention proposal](24-D15_Retention_Proposal.md) is ready for review.
TOVARYN must work in any country (product owner direction, 2026-12-13), so it
proposes global categories and safety rules, with periods supplied by each
institution's approved country profile. It approves nothing: D15 stays Open, and
D01 and D29 still apply to each institution.
