---
id: BOS-IMPL-IDE-001
title: TOVARYN IDE Build Handoff and Phase Gates
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-29
---

# IDE build handoff and phase gates

## Direct answer

The repository has enough **product and architecture direction to start staged engineering** with a coding agent. It does **not** contain every contract, bank policy, migration, screen design, or deployment fact needed to finish a secure institution deployment. Agents should derive missing specifications in a reviewed design task **before** implementing dependent code. The existing scaffold and its verification are in [`BUILD_STATUS.md`](../../BUILD_STATUS.md). The [backlog](15-Practical_Engineering_Backlog.md) is the ticket order; this document is the IDE execution protocol.

## Use with DeepSeek in VS Code

1. Extract the release ZIP, open the `TOVARYN` directory as the workspace and place it in a private Git repository with branch protection. Keep `.env`, credentials, real customer data and probe responses out of the AI context. Local or redacted synthetic fixtures only.
2. Configure your VS Code coding agent to read root [`AGENTS.md`](../../AGENTS.md). If the extension does not support that file, paste its contents into the agent's project instructions. Use one chat/task per phase or ticket; give it the exact file paths and acceptance criteria below.
3. Start with the **bootstrap prompt**. Make the agent inspect files and produce a short change plan. Then issue the phase prompt in order. Review the diff and gate evidence at every phase. Track each bounded ticket/fix with a GitHub issue and draft PR under the [GitHub Delivery Workflow](21-GitHub_Delivery_Workflow.md); merge only after CI and human review. A stage gate collects the merged PRs before the next phase.
4. Do not give the agent your Oracle SSH key, Fineract password, production database connection or real customer records. Run sensitive commands yourself in a trusted shell; share only redacted outputs. Never ask it to infer or fabricate a passed live test.
5. A coding model can accelerate implementation, but passing its own generated tests is not an independent security assessment. Before a real bank pilot, obtain human security, architecture, operations and institution policy review.

### Bootstrap prompt to paste into the IDE

> You are implementing TOVARYN in this repository. First read `AGENTS.md`, `README.md`, `BUILD_STATUS.md`, `docs/02-Product/08-Expanded_Reference_MVP.md`, `docs/09-Implementation/15-Practical_Engineering_Backlog.md`, and `docs/09-Implementation/16-IDE_Build_Handoff.md`. Report the current ticket IDs, already verified evidence, missing prerequisites, files you will change, and exact acceptance tests. Work on only the phase I give you. Use synthetic data and preserve the CBA system-of-record boundary. Do not claim a test passed without its output. Ask me for a decision only when a required external policy or deployed-version fact cannot be established from the repository or a safe probe.

## Documentation readiness

| Area | In repository now | Before implementation/release |
|---|---|---|
| Product, module roadmap, personas | Broad PRDs, MVP scope, six reference journeys, B00–B38 backlog | Institution prioritization and sign-off for a real pilot |
| Architecture | Context/service/security/data docs; nine ADRs accepted for reference MVP | Revalidate capacity, tenancy, IAM, storage and HA for the named bank |
| API and events | Draft customer/account reads, status, phone request/approval OpenAPI; one outcome event | J2 onboarding, J3 savings application, J5 cases, reject/list APIs, full schemas and compatibility tests (B04) |
| Fineract | First adapter boundary, published-API candidates, read-only probe harness | Actual deployed version, tenant, field, maker-checker, create/approve/activate and error/timeout evidence (B03) |
| Data | Ownership and logical standards | Reviewed tables/constraints, migrations, tenancy, encryption/retention, outbox and restore evidence (B05–B06, B30) |
| UX | Navigation, forms, workflow and accessibility guidance | Task-level screen states and accessible flows for J2/J3/J5/unknown outcome (B16/B20/B23/B26) |
| Security | Security architecture and engineering standards | Threat model, permission matrix, object/branch/tenant denial tests, secrets process, independent security review |
| Infrastructure | Oracle reference design and inventory script | Actual VPS measurements, existing-workload map, ARM64 image proof, DNS/TLS, off-host backup and restore (B00/B29/B30) |
| Operations | Runbook standards and release gates | Alert thresholds, named operators, incident/unknown-outcome runbooks, recovery objectives and rehearsal |
| Compliance | Generic audit/privacy requirements | Institution-specific KYC/AML, consent, retention, data location, notification and applicable regulator/legal review |

The last column is **work to produce**, not a claim that the project is unstartable. Reference release uses synthetic data only. Production readiness is a separate decision.

## Stage sequence and evidence

| Stage | Backlog IDs | Agent output | Gate before next stage |
|---|---|---|---|
| 0. Repository and evidence | B00–B05 | Inventory, isolated Fineract test fixture, sanitized deployed-version contract probes, expanded OpenAPI and data model | G0: version-verified client and savings application behavior, no unknown mandatory fields, measured host capacity and reviewed contracts |
| 1. Read-only operations | B06–B12 | Migrations, API, OIDC/permissions, Fineract reads, Customer 360 web and audit | G1: scoped reads, wrong tenant/branch denial, dependency outage, audit and accessibility demonstrated |
| 2. Controlled servicing | B13–B17 | Durable approval/idempotency/outbox/worker and phone-change journey | G2: self-approval blocked; reject/duplicate/concurrency/timeout/unknown/restart cases evidenced; no blind write replay |
| 3. Customer lifecycle | B18–B24 | Client onboarding and savings application, each with separate approval and read-back | G3: exact external references, duplicate prevention, partial success and ambiguous outcome handling; no unapproved activation |
| 4. Operations and reference release | B25–B33 | Case/exception queue, notifications, metrics, Compose/Caddy, CI, backup, test evidence and runbooks | G4: J1–J6 on synthetic VPS, independent restore, measured headroom, reviewed release record |
| 5. Institution pilot and expansion | B34–B38 | Named bank policy, production architecture, second adapter, prioritized additional modules | New production go/no-go after security, compliance, CBA and operations approvals; G4 alone never authorizes real data |

### Phase prompt template

> Implement Stage **[number]**, ticket(s) **[IDs]** only. Read their row and gate in `docs/09-Implementation/15-Practical_Engineering_Backlog.md` and `docs/09-Implementation/16-IDE_Build_Handoff.md`. Read the linked PRD, ADR, API, database, UX and security guidance that applies. Before coding, list missing contracts and assumptions. Produce the smallest vertical change with migrations/contracts/tests/docs. Test positive and negative authorization, tenant/branch scope, duplicate and timeout outcomes where relevant. Run the repository quality commands. At the end, give a table: requirement ID, changed files, test command/result, evidence, issue and PR URL/status, open risk, gate pass/fail. Follow `docs/09-Implementation/21-GitHub_Delivery_Workflow.md`; if GitHub is unavailable, prepare issue/PR text and say they were not created. Do not start the next stage.

For Stage 0, begin with B00 read-only inventory and B03 **read-only** probes. Client/account write probes must be isolated to a disposable synthetic tenant and explicitly authorized for that test environment. Capture sanitized response shapes and server version; no credentials in fixtures. If the existing Fineract on the Oracle VPS serves another workload, create a separate disposable instance/tenant rather than altering it.

## Security and quality rules for every phase

Use [Security Engineering Standards](../05-Engineering/07-Security_Engineering_Standards.md) and [Testing and Release Gates](11-Testing_and_Release_Gates.md) as the local rules. Map applicable controls to [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x11-t10/), and [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final) for review; these references do not replace institution requirements.

- **Pull request gate:** contract and migration diff reviewed; CI clean; dependency and secret scan clean or triaged; no hardcoded secrets; dependency versions pinned through lockfile; meaningful unit/integration tests; least-privilege permissions; redacted logs; code owner review for security/financial boundaries.
- **CBA write gate:** maker/checker eligibility; object/tenant/branch/product authorization; state transition and concurrency tests; durable idempotency and external link; timeout-before/after-send, duplicate, pending CBA approval, contradictory read-back and operator enquiry tests; unknown outcome visible and never blindly retried.
- **Deployment gate:** exact image digests, migration dry run and rollback/forward path, private data ports, TLS, secret rotation plan, backup and clean restore, capacity snapshot, observability and an incident runbook. A one-host synthetic VPS is not a production high-availability design.
- **Production bank gate:** named institution approves identity/KYC/AML, privacy/retention, notification, authorized products/actions and support ownership; independent threat-model/security review and penetration testing with remediation; regulatory/legal review in the relevant jurisdiction; disaster recovery exercise and formal go/no-go. Do not infer compliance from a passing automated scan.

## Agent report format after each ticket

```text
Ticket and scope:
Files/contracts/migrations changed:
Requirement and ADR links:
Commands run with results:
Positive and negative tests:
Security review and sensitive data check:
Evidence of deployed-version behavior (if applicable):
Open risks and blocked decisions:
Gate: PASS / FAIL / NOT RUN (reason):
GitHub issue and PR URL/status (or PR not created):
Next unblocked ticket:
```

A phase is accepted only when a human reviews the diff, test evidence and open risks. An AI-generated checklist is a starting point for review, not an attestation of security.

## Ready-to-paste stage prompts

Send the bootstrap prompt first, then send only the current stage prompt. Every stage uses the report format above.

### Stage 0 — evidence and contracts

> Work on B00–B05 only. Start with an inventory plan that is read-only and will not change existing Oracle workloads. Validate the disposable Fineract version and synthetic tenant. Run read-only probes first; plan write probes separately for an isolated test tenant. Record sanitized fields, response codes, pending states, errors, timeouts and read-back for client and savings application paths. Draft OpenAPI for onboarding, savings applications, cases, rejection and queues, plus TOVARYN data ownership and state diagrams. Do not implement a CBA write. Report G0 as passed only with actual version, contract and capacity evidence; otherwise mark blockers.

### Stage 1 — secure read-only slice

> Work on B06–B12 only after G0. Implement TOVARYN migrations, API validation/errors, Keycloak OIDC, server-side tenant/branch/object permissions, Fineract read adapter, Customer 360 web and append-only audit. Use synthetic records. Add tests for valid read, wrong institution/branch, expired token, masked fields and Fineract outage. Run CI commands and demonstrate G1 with a distinct authorized and unauthorized user. Do not add write endpoints.

### Stage 2 — maker-checker servicing

> Work on B13–B17 only after G1. Implement durable requests, maker-checker approval and rejection, idempotency, outbox worker and phone-change adapter. Use the verified Fineract mapping from G0. Test self-approval, concurrent checkers, duplicate submission, changed prior phone, CBA pending state, timeouts before and after the write, `UNKNOWN` enquiry and worker restart. Audit decisions without full phone values. Report G2 with real synthetic Fineract read-back or fail it.

### Stage 3 — onboarding and savings application

> Work on B18–B24 only after G2. Implement approved client creation and savings application creation as separate workflows, with external references, duplicate screening, status enquiry and partial-success operator handling. Product rules come from the verified CBA and test profile. Do not auto-activate an account or move money. Test duplicate and ambiguous results against the isolated synthetic Fineract instance. Report G3 with confirmed downstream records and negative-case evidence.

### Stage 4 — operations and reference release

> Work on B25–B33 only after G3. Add case/exception queues, notification sandbox, operational metrics, private-network Compose/Caddy wiring, CI, backups and runbooks. Run J1–J6 end-to-end on the synthetic Oracle VPS, including access denial, unknown outcome, restart, restore and measured capacity. Do not expose DB/Fineract/admin ports or alter other VPS applications. Produce a reviewed release record; G4 applies to synthetic use only.

### Stage 5 — named institution pilot

> Work on B34–B38 only when a real institution and its policy owners are named. Collect approved CBA contracts, identity/KYC/AML, consent, retention, notification, financial-control and support requirements. Reassess production architecture, threat model, DR and controls before using real data. Prove adapter neutrality and add further operations only with separate contracts and safety tests. Record independent security, legal/compliance and operational approvals; do not label the synthetic VPS as a production bank deployment.

## Continue beyond Stage 5

For the complete platform, follow the [W0–W15 build program](17-Full_Platform_Build_Program.md) and its module-specific prompt. Read the [module catalog](18-Module_Engineering_Catalog.md), [contract pack](19-Module_Contract_Pack.md) and [decision register](20-Full_Build_Decision_Register.md) before each new module. Do not treat the reference backlog B38 as an implementation ticket for all later modules.
