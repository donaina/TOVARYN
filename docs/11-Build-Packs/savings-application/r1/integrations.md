---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1-INTEGRATIONS
title: Savings application external integrations — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application external integrations — r1

## Provider

Apache Fineract `1.17.0-SNAPSHOT` (commit `bfdc70c`, closest tag `1.16.1`), verified via B03 deployed-version contract probes on the VPS. Sanitized fixtures at `b02/fixtures/probe-results.md`.

## Auth

Basic `mifos`/`password` (synthetic default), tenant header `Fineract-Platform-TenantId: default`, base path over HTTPS.

## Capability

`savings.application.create` declared in `CBA_CAPABILITIES` (@tovaryn/contracts) and in `FINERACT_DESCRIPTOR` (@tovaryn/adapter-fineract). Concrete adapter lives in `packages/adapter-fineract`; business apps depend only on the neutral `CbaAdapter` seam.

## Method: createSavingsApplication

Location: `packages/adapter-fineract/src/write.ts`

1. Validates `clientId` (positive integer), `productId` (positive integer), `dateFormat`, `locale`, `submittedOnDate` (YYYY-MM-DD).
2. Expected-state check: GET /api/v1/savingsproducts — confirms the product exists before applying (B03 probe evidence).
3. Create: POST /api/v1/savingsaccounts with mandatory fields `clientId`, `productId`, `dateFormat`, `locale`, `submittedOnDate`.
4. Read-back: GET /api/v1/savingsaccounts/{id} — confirms the account exists with the right client and product. Fineract creates accounts in `submitted.and.pending.approval` (approved: false, active: false); read-back confirms record existence only, not usability.
5. Outcome: SUCCEEDED when read-back matches; UNKNOWN when read-back fails or contradicts; never blindly replayed.

## Rate limits / timeouts / idempotency / finality

- TOVARYN idempotency key does not imply downstream provider idempotency.
- Timeout after write is UNKNOWN until resolved by enquiry or operator evidence.
- Product lookup timeout → transport_error, no write sent (timeout-before-send).
- Product not found → not_found error, no write sent.

## Status enquiry / reconciliation

B15/B17 (operation read, enquire, resolve). Operator path for UNKNOWN outcomes.

## No vendor names in neutral surfaces

`packages/contracts`, `apps/api/src`, `apps/worker/src`, `apps/web`, and `schemas` contain no "fineract" references (guard tested by `tests/contract/cba-boundary.test.mjs`).
