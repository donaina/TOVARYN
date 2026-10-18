---
id: ADR-0001
title: Default multi-tenancy model
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0001: Default multi-tenancy model

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Define how institution data and resources are isolated by default. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Shared database with tenant-scoped tables; schema-per-tenant; database-per-tenant; deployment-per-tenant.

## Decision criteria

Isolation assurance, operational cost, data residency, migration complexity, tenant scale, and testability.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Tenant context source; authorization and query enforcement; cross-tenant test evidence; per-tenant backup and restore needs.

## Decision

Dedicated deployment per institution for the reference MVP. One TOVARYN instance serves one institution; institution identity remains explicit in internal context and records to support future isolation models.

## Rationale

Avoid cross-bank data sharing in the first banking pilot; lower tenant-isolation risk and simpler recovery. Shared SaaS tenancy remains a future decision.

## Consequences and review boundary

No cross-institution queries or runtime tenant selection in the MVP. A second bank gets a separate deployment, secrets and TOVARYN database.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
