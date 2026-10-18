---
id: ADR-0008
title: Identity provider strategy
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# ADR-0008: Identity provider strategy

## Status

**Accepted for the TOVARYN reference MVP on 2026-09-27.** This does not authorize a production bank deployment.

## Context

Choose identity integration for staff, partners, machines, and tenant boundaries. The TOVARYN CBA boundary, financial safety rules, tenant controls, and operational responsibilities apply regardless of the eventual choice.

## Options to evaluate

Institution identity federation; platform-managed identity; hybrid with explicit lifecycle ownership.

## Decision criteria

MFA, provisioning, revocation, segregation of duties, tenant isolation, support, and regulatory context.

## Verification before reference deployment

- Confirm the actual VPS capacity, ARM64 images and selected Fineract version.
- Test the chosen option against the reference journey, including failure and recovery behavior.
- Record configuration, ownership, backup and rollback evidence.
- Review any change to this scoped decision before production use.

## Cross-layer impact to review

Token trust and claims; server-side permissions; service identities; emergency access; session controls.

## Decision

Use OIDC with Keycloak as the reference test identity provider on the VPS. TOVARYN owns roles, permissions, maker-checker constraints and object-level authorization; it does not treat Keycloak groups alone as approval authority.

## Rationale

Provides a concrete test identity service while keeping TOVARYN able to federate with an institution identity provider later.

## Consequences and review boundary

Keycloak has its own database, restricted admin surface and backup. Production identity federation, MFA and account lifecycle must be reviewed with each bank.

This decision is scoped to the reference MVP. Material changes or a production bank deployment require a new review of the actual institution's policies and infrastructure.
