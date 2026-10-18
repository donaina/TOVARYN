---
id: BOS-API-MVP-CONTRACT-001
title: TOVARYN MVP Contract Baseline
version: 0.2.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-27
---

# MVP Contract Baseline

## Included draft contracts

- [MVP OpenAPI](../../schemas/openapi/mvp-read-and-status.openapi.json): authorized customer search and overview, CBA-sourced account overview, operational request status, asynchronous operation status, and the reference phone-change request and approval.
- [Operational outcome event schema](../../schemas/events/operational-request-outcome.v0.1.schema.json): an internal observation of a request outcome, including `UNKNOWN`.

These are proposed contracts for design and review. No endpoint is claimed to be implemented or approved. The reference environment uses Keycloak OIDC bearer tokens under ADR-0008 and a PostgreSQL outbox under ADR-0005. Real bank identity federation and transport choices require review.

## Boundary rules

1. The server derives tenant and authorization scope from trusted identity; a client-supplied tenant value alone never grants access.
2. Customer and account responses attribute the source and freshness of data. An account overview is not an authoritative TOVARYN ledger.
3. Customer identifiers and account numbers are masked according to institution policy. Financial balances are omitted from this first contract until source, freshness and authorization semantics are agreed.
4. A request's workflow `status` is distinct from its downstream `outcome_status`. `UNKNOWN` cannot be silently converted to `FAILED` because of a timeout.
5. An event reports observed evidence and references; it does not create financial finality by itself.

## Reference CBA write contract

The [reference pilot](../02-Product/07-Reference_Pilot.md) selects a
maker-checker customer phone number change. Its detailed contract is in the
[Phone Change Pilot Contract](13-Phone_Change_Contract.md). It specifies:

- Resource path, command name, request fields and validation.
- Actor and object-level authorization, maker-checker rules, and the exact approval state required before execution.
- `Idempotency-Key` scope, retention, same-key replay and mismatched-payload behavior.
- Canonical CBA reference, correlation ID and outcome states.
- Accepted response and operation status resource for asynchronous execution.
- Timeout handling, status enquiry, targeted reconciliation, evidence and manual resolution ownership.
- Safe redaction, audit and monitoring fields.
- Whether the command moves money or changes a financial contract, with additional control evidence if it does.

No generic command endpoint or untyped payload is included. See [MVP Scope Traceability](../02-Product/06-Scope_Traceability.md).

## Review and acceptance

| Review item | Current state |
|---|---|
| Reference bank profile, first CBA and operation | Configurable test profile, Fineract, phone change selected |
| Real deployment institution and its CBA configuration | Pending selection |
| Identity scheme and claims | Keycloak OIDC selected for reference; claim mapping and bank federation pending |
| Adapter boundary and outcome ownership | Integration Hub adapter boundary selected; Fineract behavior verification pending |
| Event transport and delivery guarantees | PostgreSQL outbox selected for reference; delivery tests pending |
| API gateway policy | Caddy ingress selected for reference; production gateway review pending |
| Source attribution, masking and freshness policy | Pending pilot review |
| Contract tests against selected CBA adapter | Not implemented |
| Security, Operations and Product approval | Pending |
