---
id: ADR-0010
title: Search platform
version: 0.1.0
status: Proposed
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0010: Search platform

## Status

**Proposed — decision pending.** This record frames the decision. It does not select a technology or approve an implementation.

## Context

Choose indexing and query architecture for permission-aware enterprise search. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Database-backed search; dedicated search engine; staged hybrid approach.

## Decision criteria

Access control, freshness, exact identifier lookup, relevance, cost, and operations.

## Evidence required before acceptance

- Confirm requirements and constraints with Product, Architecture, Security, and Operations owners.
- Document the evaluated alternatives and tradeoffs with measurable evidence where possible.
- Define ownership, failure behavior, migration/rollback, and impact on existing contracts.
- Record the accepted choice, approvers, date, and consequences in this ADR.

## Cross-layer impact to review

Indexing ownership; deletion and revocation propagation; cross-tenant isolation; source-of-truth links.

## Decision

**Pending.** No preferred option has been approved.
