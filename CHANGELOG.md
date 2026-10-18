# Changelog

## 0.14.0-draft (2026-10-18)

- Renamed the product from BankOS to **TOVARYN** across documentation, code and configuration.
- Renamed the npm workspace scope `@bankos/*` to `@tovaryn/*` and the root package to `tovaryn`.
- Deliberately kept stable identifiers unchanged to preserve traceability: document IDs `BOS-*`, requirement IDs `BANKOS-*`, and error codes `BANKOS_*`.
- Added repository hygiene files the baseline referenced but did not contain: `.gitignore`, `.env.example`, `.nvmrc`, `LICENSE` (an explicit "not yet determined" placeholder — no license invented) and `CODEOWNERS`.
- Initialised Git and pushed the baseline to the private repository `donaina/TOVARYN`.
- Added the GitHub delivery workflow (`.github/` CI check + PR/issue templates) and a
  local `npm run verify` gate. GitHub Actions is deferred because the account's
  private-repository minutes/spending limit are exhausted, so the `check` workflow
  is disabled until billing is resolved.
- Recorded a CBA-independent build sequence
  (`docs/09-Implementation/22-CBA_Independent_Build_Sequence.md`) so the
  TOVARYN-owned plane can be built before a core banking system exists.
- Known follow-ups: tracked as issues **#5** (`type:security` — `next@14.2.35`
  advisories, needs a breaking major upgrade) and **#6** (`type:feature` — enforce
  the CBA-agnostic boundary). Still absent/stale: `docs/11-Build-Packs/` and the
  pre-rename `docs/00-Governance/RELEASE_MANIFEST.json` checksums.

## 0.13.0-draft (2026-09-29)

- Added issue-linked GitHub branch and PR workflow for every bounded feature, fix and material documentation change.
- Added PR and issue templates, human review and stage-gate tracking instructions for coding agents.

## 0.12.0-draft (2026-09-29)

- Added full-platform W0–W15 build program covering every module PRD.
- Added 33-module engineering catalog, contract pack template and 30-decision register for institution/vendor gates.
- Updated IDE instructions for building beyond the synthetic MVP without claiming production approval.

## 0.11.0-draft (2026-09-29)

- Added coding-agent instructions and paste-ready phased IDE build handoff.
- Audited documentation readiness and made unverified CBA contracts, institution policies and production gates explicit.

## 0.10.0-draft (2026-09-29)

- Added npm TypeScript workspace with API, worker, adapter boundary, contract package and Next.js staff shell.
- Added read-only Fineract probe, VPS inventory script, CI checks and first contract safety tests.
- Verified local install, lint, typecheck, tests, build and API health smoke; no live Fineract or VPS validation yet.

## 0.9.0-draft (2026-09-28)

- Expanded synthetic reference scope to six staff journeys including onboarding, savings account application, case handling and daily oversight.
- Added B00–B38 practical engineering backlog with dependencies, acceptance evidence and release gates.
- Kept CBA write implementation dependent on deployed-version contract probes and policy approval.

## 0.8.0-draft (2026-09-27)

- Accepted nine architecture decisions for the reference MVP, scoped to a single-host Oracle VPS test deployment.
- Added Oracle VPS reference topology, resource budget and deployment plan for TOVARYN and Fineract on the same host.
- Selected PostgreSQL outbox, no Redis, Caddy ingress and Keycloak OIDC for the test stack.

## 0.7.0-draft (2026-09-27)

- Selected commercial banks and MFBs as initial market segments while preserving institution neutrality.
- Selected Fineract as the first adapter and maker-checker customer phone change as the reference write journey.
- Added reference pilot decision, write-contract documentation and draft OpenAPI request/approval endpoints.

## 0.6.0-draft (2026-09-27)

- Added proposed OpenAPI for MVP customer/account enquiry and request/operation status.
- Added an operational outcome event schema and the pilot write-contract decision checklist.
- Linked contracts into API and MVP documentation without marking endpoints implemented.

## 0.5.0-draft (2026-09-27)

- Reconciled full-product scope with the narrower MVP pilot cut.
- Moved minimum CBA adapter and financial-safety controls ahead of dependent customer and servicing journeys.
- Added MVP traceability, pilot-operation selection gates, owners, and acceptance evidence.

## 0.4.0-draft (2026-09-27)

- Expanded Executive mission, problem statement, industry challenges, long-term vision, metrics, and glossary.
- Added 12 proposed ADR records with options, criteria, and evidence requirements. All decisions remain pending.
- Aligned Executive document IDs and ADR index examples with the current repository.

## 0.3.0-draft (2026-09-27)

- Assembled drafted Product, Module, Architecture, Engineering, API, Database, UX, Implementation, Operations, and Governance content.
- Merged available Executive files from the earlier partial release ZIPs and drafted missing chapters 06–10 for review.
- Recorded missing content and unresolved decisions in the assembly review.
