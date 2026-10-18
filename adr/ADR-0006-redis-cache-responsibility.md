---
id: ADR-0006
title: Redis and cache responsibility
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0006: Redis and cache responsibility

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Set boundaries for caching, ephemeral coordination, and durable work. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Dedicated cache service; cache plus noncritical ephemeral coordination; alternate coordination service.

## Decision criteria

Data loss impact, recovery, consistency, security, scaling, and supportability.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

No unreviewed use of cache as the sole durable record for financial commands; expiry rules; invalidation; outage behavior.

## Decision

Do not deploy Redis for the reference MVP. Persistent requests, idempotency and work queues belong in PostgreSQL.

## Rationale

Avoid mistaking an ephemeral cache for durable financial or customer-change work and reduce VPS memory pressure.

## Consequences and review boundary

Short-lived in-process caches may be used only for non-authoritative data with safe invalidation. Revisit Redis when measured needs justify it.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
