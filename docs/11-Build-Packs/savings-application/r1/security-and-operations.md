---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1-SECURITY
title: Savings application security and operations — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application security and operations — r1

## Assets

Savings application request metadata, evidence reference, decision notes, audit/outbox events, product catalogue data (read-only, sourced from Fineract).

## Attackers

Unauthorized staff, cross-tenant callers, maker attempting self-approval, replay attackers, actors probing for product/client existence.

## Trust boundaries

- API boundary: validate untrusted input at entry.
- CBA adapter seam: no bypass; business apps call only the neutral `CbaAdapter`.
- Product catalogue boundary: read-only enquiry, no write, no reservation.

## Threat mitigations

- Deny-by-default authorization (B08a); tenant and branch scoping; object-level re-check before execution.
- Maker/checker separation; self-approval forbidden (409); self-rejection forbidden (409).
- Idempotency + optimistic locking defeat duplicate submissions and lost updates.
- `additionalProperties: false` and strict field validation reject unknown fields.
- No funds movement, no ledger posting, no automatic activation, no KYC approval, no compliance conclusion in this slice.

## Dependency outages

Fineract outage:
- Expected-state product lookup fails → transport_error, no write sent (timeout-before-send).
- Write succeeds but read-back times out → UNKNOWN, operator resolution, never blind replay.
- Product not found → not_found error, no write sent.

## Partial success

Write accepted by Fineract but read-back contradictory → UNKNOWN, audited, no blind retry.

## Operator path

B17 operator enquiry/resolution for UNKNOWN operations; B15 operation read.

## Nonfunctional

- Expected peak volume: not measured (contract-only; no mounted routes yet).
- p95/p99 target: N/A.
- Availability: N/A.
- RPO/RTO: N/A (no persistent state introduced beyond reused tables).
- Audit/retention: audit events from durable request path (B13c/B12); retention per B12.2a.
- Accessibility: N/A (no UI).
- Resource budget: minimal; pure validation plus adapter write calls.

## Observability/operations

Logs/metrics/traces: validation outcomes logged at the API boundary through the standard redacted access log; adapter outcomes logged with correlation id and source attribution; no secrets or full sensitive fields.

Alert thresholds: none introduced.
Dashboards: none introduced.
Runbooks: none introduced (operator runbook for UNKNOWN resolution is B17/B28).
Release/rollback: code + OpenAPI contract change; rollback = redeploy previous version. No migration, no data change.
Feature flag: none.
Support owner: Engineering Lead.
Drill: not applicable (no live path).

## Release/rollback

Code-only + OpenAPI contract change. Rollback = redeploy previous version. No migration, no data change.
