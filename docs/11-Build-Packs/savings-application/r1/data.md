---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1-DATA
title: Savings application data design — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application data design — r1

## Entities reused (TOVARYN-owned)

- `operational_request` / request rows (B05a/B13): request id, version, status, maker subject, requested_by, tenant_id, branch_id, request_type (`savings_application`).
- `idempotency` (B14a): `(institution, actor, operation, key)` + payload fingerprint.
- `outbox_event` / `consumer_inbox` (B14b).
- `audit_event` (B12): append-only, write-time redaction.

## New entities

None introduced by this slice. Product catalogue reads are sourced from Fineract (GET /api/v1/savingsproducts) at request time and are not persisted as TOVARYN-owned product definitions.

## CBA-owned fields

Marked `x-cba-owned: true` in the OpenAPI contract: clientId, productId, dateFormat, locale, submittedOnDate. TOVARYN stores them as request input only, never as authoritative core-banking copies. Field mapping and durable external links deferred to B05b/B19.

## Migrations

No new migration in this slice. Existing migrations through `0014_operation_resolution.sql` cover the reused tables. If a persisted product catalogue table is added later, it requires its own migration and data-owner review.

## Classification/encryption/retention

No secrets, full identity numbers or unnecessary PII in logs/events. Retention per B12 (audit) and B12.2a (policy categories); no duration seeded here; no deletion path.
