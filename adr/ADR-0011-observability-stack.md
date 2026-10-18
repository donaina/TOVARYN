---
id: ADR-0011
title: Observability stack
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0011: Observability stack

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Choose logs, metrics, traces, alerting, and retention architecture. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Managed observability platform; self-hosted stack; hybrid with institution tooling.

## Decision criteria

Coverage, sensitive-data handling, retention, support workload, cost, and incident usefulness.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Correlation IDs; audit-log separation; alert ownership; SLO measurement; access and retention.

## Decision

Use structured application logs, correlation IDs, health endpoints, basic metrics and OCI host monitoring for the reference deployment. Retain separate audit records in TOVARYN PostgreSQL.

## Rationale

Covers the first pilot investigation path with modest VPS overhead. Audit evidence must not depend on ordinary log retention.

## Consequences and review boundary

Define log redaction, rotation and off-host backup. Add distributed tracing and an external telemetry backend when service count or incident evidence requires them.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
