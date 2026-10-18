---
id: ADR-0005
title: Event broker
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0005: Event broker

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Select event transport and delivery guarantees for asynchronous workflows. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Broker or queue technologies and managed/self-hosted choices to be evaluated.

## Decision criteria

Durability, ordering, replay, operational burden, throughput, dead-letter handling, and security.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Outbox/inbox strategy; message IDs; retry and poison-message handling; financial command safety.

## Decision

No separate event broker for the reference MVP. Use a PostgreSQL transactional outbox and durable worker with explicit retry and dead-letter states.

## Rationale

The first journey has low event volume; the database outbox avoids another service on a small VPS while preserving durable handoff.

## Consequences and review boundary

Workers must be idempotent. Ambiguous Fineract writes are not blindly retried. A broker can be introduced through a later ADR if throughput or integration needs justify it.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
