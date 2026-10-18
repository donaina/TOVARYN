---
id: ADR-0002
title: Initial deployment model
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0002: Initial deployment model

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Choose a supported starting deployment topology and its trust boundaries. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Single managed environment; institution-hosted environment; dedicated tenant environment; other approved topology.

## Decision criteria

Security ownership, network access to CBA, support model, resilience, regulatory constraints, and operational capacity.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Environment boundaries; secrets; backup; monitoring; upgrade and rollback responsibilities.

## Decision

Oracle Ampere A1 Ubuntu VPS with Docker Compose and Caddy is the reference test topology. Fineract and TOVARYN run on the same host on separate internal networks and databases.

## Rationale

Fits the user-owned VPS and provides a reproducible integration environment. The host is a single failure domain and is not a production availability design.

## Consequences and review boundary

Confirm actual VM OCPUs, RAM, disk and ARM64 images before deploying. Production banking use requires a separate availability, backup, security and capacity review.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
