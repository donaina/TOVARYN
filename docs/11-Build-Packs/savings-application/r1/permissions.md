---
id: BOS-IMPL-BUILD-PACK-SAVINGS-APPLICATION-R1-PERMISSIONS
title: Savings application permissions matrix — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-06
---

# Savings application permissions — r1

## Actor-action-resource-tenant-branch matrix

| Actor | Action | Resource | Tenant | Branch | Notes |
|---|---|---|---|---|---|
| maker (staff) | request.create | savings application request | scoped | scoped | Creates PENDING_APPROVAL request; must differ from checker |
| checker (staff) | workflow.approve | savings application request | scoped | scoped | Approve/reject; must differ from maker (self-approval/self-rejection forbidden, 409) |
| any staff | request.assign | savings application request | scoped | scoped | Assign/reassign checker while PENDING_APPROVAL; never changes status |
| any staff | request.withdraw | savings application request | scoped | scoped | Maker only; only while PENDING_APPROVAL; CANCELLED terminal |
| any staff | request.view | savings application request/queue | scoped | scoped | Read-only queue and detail; never executes or replays CBA commands |
| any staff | operation.view | operation | scoped | scoped | Read operation status for UNKNOWN enquiry |
| any staff | request.read (read-only) | savings product catalogue | scoped | scoped | Read-only product/list/eligibility enquiries; no write, no reservation |

## Maker/checker conflict

- Approve and reject require `workflow.approve`; denied when the actor is the request's maker (self-approval forbidden, 409).
- Self-rejection is forbidden (409).
- Withdrawal is restricted to the maker of the request; only while PENDING_APPROVAL.
- A stale `expected_version` is a 409, not an overwrite.
- One durable compare-and-swap per transition; one eligible checker wins.

## Denial behavior

Validation failures return the standard TOVARYN error envelope (400/409/422) without leaking whether a referenced object exists (client, product, or office). Denials are audited where the durable request path writes audit (B13c).

## Service identity / delegated access

No service identity used. No delegated access.
