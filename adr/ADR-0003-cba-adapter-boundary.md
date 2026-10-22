---
id: ADR-0003
title: CBA adapter boundary
version: 1.1.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-10-22
---

# ADR-0003: CBA adapter boundary

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Define the contract and ownership boundary between TOVARYN and each CBA. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Integration Hub-owned adapters; domain-specific adapters behind a shared contract; other controlled integration pattern.

## Decision criteria

Vendor neutrality, transaction safety, mapping complexity, observability, and change ownership.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Canonical request/response and event models; correlation; idempotency; unknown outcomes; reconciliation and support ownership.

## Decision

All TOVARYN CBA interactions pass through an Enterprise Integration Hub adapter boundary. A Fineract adapter is first; channels and staff UI never call Fineract directly.

## Rationale

Keeps the TOVARYN contract CBA-neutral and centralizes correlation, authorization context, error normalization and unknown-outcome handling.

## Implementation note (issue #6)

`@tovaryn/contracts` now exposes the vendor-neutral `CbaAdapter` seam and a
closed capability catalog. The seam covers identity, declared capabilities and
dependency health only; operation contracts remain gated on B03 probes. Business
apps no longer declare a direct dependency on a concrete adapter package, and a
contract guard rejects vendor names in the neutral app/contract/schema surface.

## Consequences and review boundary

The adapter maps the reference phone update to the deployed Fineract client API only after field and maker-checker behavior are verified. No generic direct SQL access to Fineract.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
