---
id: ADR-0007
title: API gateway
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0007: API gateway

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Choose how external and internal API traffic is authenticated, routed, limited, and observed. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Managed gateway; self-hosted gateway; separate ingress plus service-level controls.

## Decision criteria

Partner isolation, policy enforcement, auditability, latency, resilience, and operating cost.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Trust boundaries; rate limits; API versioning; correlation; edge and service authorization responsibilities.

## Decision

Caddy provides TLS termination and routing for the reference VPS; TOVARYN API enforces authentication, authorization, request size and rate controls. No separate API gateway is deployed for the first internal staff journey.

## Rationale

The reference workload is a small internal pilot without external partner APIs; a dedicated gateway would add resource and operational cost.

## Consequences and review boundary

External BaaS and multi-institution APIs require a new gateway review. Caddy is not a substitute for server-side object authorization.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
