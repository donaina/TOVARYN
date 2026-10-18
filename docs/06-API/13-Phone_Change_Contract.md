---
id: BOS-API-PHONE-001
title: TOVARYN Phone Change Pilot Contract
version: 0.1.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN MVP Contract Baseline
last_updated: 2026-09-27
---

# Phone Change Pilot Contract

The [reference pilot](../02-Product/07-Reference_Pilot.md) selects a maker-checker customer phone change as the first controlled CBA write. The proposed [OpenAPI contract](../../schemas/openapi/mvp-read-and-status.openapi.json) now includes request creation and approval. Neither endpoint is implemented or approved for production.

## Public TOVARYN flow

- `POST /api/v1/customers/{customerId}/phone-change-requests` creates a pending request; requires an `Idempotency-Key` and returns a request ID.
- `POST /api/v1/phone-change-requests/{requestId}/approve` is restricted to an eligible checker other than the maker; requires an `Idempotency-Key` and returns an operation reference.
- `GET /api/v1/operational-requests/{requestId}` and `GET /api/v1/operations/{operationId}` expose workflow and downstream outcome separately.

A rejection path and broader workflow API remain to be specified before production use. The initial reference flow can demonstrate rejection through the governed workflow service, but an external API client must not assume an undocumented rejection endpoint.

## Adapter mapping

The first adapter candidate reads `GET /api/v1/clients/{clientId}` and updates a basic client attribute through Fineract's `PUT /api/v1/clients/{clientId}`. The proposed field is `mobileNo`. The adapter must prove the exact deployed version's support, tenant header handling, permissions and maker-checker behavior. This is a mapping, not permission for staff clients to call Fineract directly.

## Safety rules

- Store the idempotency key durably with the request scope and payload fingerprint.
- Prevent self-approval and enforce tenant, branch, customer and action scope server-side.
- Detect changed prior state before writing; send only the approved field.
- Do not retry an ambiguous Fineract write blindly. Read back or investigate; retain `UNKNOWN` until evidence resolves it.
- Do not store the complete phone value in ordinary application or audit logs. Mask UI and API responses according to bank policy.
- A Fineract response indicating its own pending maker-checker state is not final success. Resolve that state through the institution's approved workflow.

## Still to decide

Exact phone validation and verification, notification triggers, evidence requirements, Fineract version, bank policy profiles, rejection API, production identity federation, and production deployment remain open. These are not silently settled by this draft contract.
