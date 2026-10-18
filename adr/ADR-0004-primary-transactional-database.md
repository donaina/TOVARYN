---
id: ADR-0004
title: Primary transactional database
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0004: Primary transactional database

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Select storage for TOVARYN-owned operational transactions while respecting CBA financial ownership. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Relational database options and managed/self-hosted operations to be evaluated against requirements.

## Decision criteria

Consistency, availability, tenancy isolation, migration support, audit needs, recovery, cost, and team expertise.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Ownership of each persisted entity; schema migrations; backups; exact money representation; retention.

## Decision

PostgreSQL is the TOVARYN-owned transactional store for requests, approvals, idempotency records, audit references and durable work. Keycloak uses a separate PostgreSQL database and credentials. Fineract retains its own supported database.

## Rationale

TOVARYN needs atomic request/idempotency/outbox writes without owning the CBA financial ledger. A single PostgreSQL service can host isolated TOVARYN and Keycloak databases for the test environment.

## Consequences and review boundary

Separate users and backups by database. Fineract data is accessed only through its API. Production may split database infrastructure after capacity and isolation review.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
