# TOVARYN specification repository

TOVARYN is an operations, orchestration, and intelligence platform around existing core banking applications. The core banking application remains the system of record for its financial domains.

This repository contains a **draft documentation baseline and an initial code scaffold** assembled from the shared TOVARYN working conversation and earlier release files. The scaffold is not an implemented banking system or an approved design.

Start with [Master Documentation Index](docs/00-Governance/Master_Documentation_Index.md), [Master PRD](docs/02-Product/01-Master_PRD.md), [MVP Scope](docs/02-Product/06-Scope_Traceability.md), [Draft API Contract](docs/06-API/12-MVP_Contract_Baseline.md), [Module Catalog](docs/03-Modules/README.md), [Expanded Reference MVP](docs/02-Product/08-Expanded_Reference_MVP.md), [Practical Engineering Backlog](docs/09-Implementation/15-Practical_Engineering_Backlog.md), and [Release Review](docs/00-Governance/ASSEMBLY_REVIEW.md).

The Executive chapter inventory is present and its thin source chapters have been expanded. TOVARYN targets commercial banks and microfinance banks first, with Fineract as the initial adapter for an institution-neutral reference pilot. Nine ADRs are accepted for the reference MVP only; three remain proposed. Production decisions need institution review. See the review before treating this as a final release.

## Source

Shared conversation: https://chatgpt.com/share/6ab855a7-fa1c-83ea-99e0-5918df279408

The content was extracted from the user's prior drafts. The assembly changes file placement and navigation, and records inconsistencies; it does not claim approval of the drafted requirements.

## Code foundation

Use Node 22. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. `npm run verify` runs the same quality gate locally (lint, typecheck, test, build) in one step — use it before opening or updating a PR, because GitHub Actions is currently deferred for this repository (see [ConvoHist.md](ConvoHist.md)); it is a local run and must not be reported as a CI pass. `npm run dev:api` starts a loopback-only foundation API on port 4311; `/health/live` reports the process and `/health/ready` intentionally returns 503 until identity and database integration exist. `npm run dev:web` starts a placeholder staff interface. `npm run dev:notification-worker` starts the B27b.1 notification worker as a separate process (it needs `DATABASE_URL`; see `ops/runbooks/notification-worker.md`). `npm run notification-worker:status` prints the read-only B28a backlog/failure snapshot. `npm run retention:audit:status -- --tenant <uuid>` prints the read-only B12.2a audit retention eligibility snapshot; it does not delete or archive anything (see `ops/runbooks/audit-retention.md`). `npm run probe:cba -- --adapter=fineract` runs the adapter-provided read-only synthetic client/account/product probe when privately configured; `npm run probe:fineract` remains a compatibility alias. See [build status](BUILD_STATUS.md) for verified work and blockers.

## Build with an IDE agent

Start with [AGENTS.md](AGENTS.md) and the [IDE Build Handoff](docs/09-Implementation/16-IDE_Build_Handoff.md). They give phase prompts, required missing contracts, security checks and evidence gates. This is enough to begin staged work with synthetic data; it does not authorize a production bank deployment.

## Entire platform build

The [Full Platform Build Program](docs/09-Implementation/17-Full_Platform_Build_Program.md) sequences W0–W15 across all 33 PRDs. The [Module Engineering Catalog](docs/09-Implementation/18-Module_Engineering_Catalog.md), [Contract Pack Specification](docs/09-Implementation/19-Module_Contract_Pack.md), [Decision Register](docs/09-Implementation/20-Full_Build_Decision_Register.md) and [Template](templates/Module_Implementation_Pack.md) give the IDE agent a repeatable design/build/review workflow for each release slice. Exact institution/vendor contracts must be verified before dependent code and real-data use.

## GitHub tracking

Follow the [GitHub Delivery Workflow](docs/09-Implementation/21-GitHub_Delivery_Workflow.md): issue-linked PR for every bounded feature/fix, CI and human review before merge, and a stage-gate record for the next phase. Repository branch rules must be configured in GitHub after the initial push.
