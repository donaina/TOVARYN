---
id: BOS-API-VERSION-001
title: API Versioning and Deprecation
version: 1.0.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Versioning and Deprecation

## 1. Purpose

This document defines how TOVARYN APIs evolve without creating uncontrolled breaking changes for:

- Internal services
- Staff applications
- Digital channels
- BaaS partners
- Administrative clients
- External integrations

The objective is to balance platform evolution with contract stability.

---

# 2. Core Principles

## API-VER-PRN-001 — Contracts Are Intentional

Published API behavior shall not change accidentally.

## API-VER-PRN-002 — Breaking Change Requires Control

A breaking API change shall require:

- New version
- coordinated migration
- or an explicitly approved exception

## API-VER-PRN-003 — External APIs Receive Stronger Stability

Partner and public APIs require stricter compatibility guarantees than private APIs.

## API-VER-PRN-004 — Deprecation Precedes Removal

Published API functionality shall not normally disappear without an announced migration path.

---

# 3. Version Scope

TOVARYN may version:

- Entire API family
- Individual resource family
- Endpoint contract
- Webhook payload
- SDK

depending on the integration model.

---

# 4. Major API Version

Recommended REST path:

```text id="ver1"
/api/v1/...
/api/v2/...
```

The path version represents a major compatibility boundary.

---

# 5. Minor Changes

Backward-compatible changes should remain within the same major API version.

Examples may include:

- New optional response field
- New optional request field
- New endpoint
- New optional filter
- New documented error code for a newly introduced condition

---

# 6. Breaking Changes

Typical breaking changes include:

- Removing endpoint
- removing response field
- renaming field
- changing field type
- making optional request field mandatory
- changing identifier meaning
- changing monetary semantics
- incompatible authentication change
- incompatible pagination behavior
- changing an existing error code's meaning

---

# 7. Conditional Breaking Changes

Changes such as adding enum values can break poorly implemented clients.

External API documentation shall require consumers to tolerate documented extensible enum evolution where that contract is intended.

---

# 8. Behavioral Breaking Change

A change may be breaking even if the JSON schema does not change.

Example:

```text id="ver2"
Before:
POST /cases/{id}/close
allows OPEN and RESOLVED cases.

After:
Only RESOLVED cases may close.
```

This changes client-observable behavior and requires product/API governance review.

---

# 9. Security Changes

A security fix may require behavior to tighten quickly.

Where backward compatibility conflicts with a critical security requirement, security takes precedence.

The change shall still be:

- Documented
- communicated
- traceable

---

# 10. Internal API Compatibility

Internal APIs may use shorter migration windows when:

- Consumers are known
- coordinated deployment is possible
- contract testing exists

---

# 11. External API Compatibility

BaaS and partner APIs shall avoid forced simultaneous upgrades.

Multiple major versions may coexist during migration.

---

# 12. Version Header Alternatives

Header-based versioning may be used only if adopted as a documented API family standard.

TOVARYN should avoid mixing arbitrary versioning styles across related APIs.

---

# 13. Resource Identifier Stability

A resource ID shall remain stable across API versions unless the resource itself changes fundamentally.

Clients should not require migration simply because a representation version changes.

---

# 14. Versioned Schemas

OpenAPI specifications shall be stored per major API version.

Example:

```text id="ver3"
schemas/openapi/
├── v1/
└── v2/
```

---

# 15. Version Lifecycle

Recommended lifecycle:

```text id="ver4"
Experimental
    ↓
Active
    ↓
Deprecated
    ↓
Retired
```

---

# 16. Experimental API

Experimental APIs may change more rapidly.

They shall be clearly marked and should not carry the same long-term compatibility expectation as Active APIs.

---

# 17. Active API

Active APIs are supported for approved production use.

---

# 18. Deprecated API

Deprecated means:

- Still operational
- no longer recommended for new integration
- replacement exists or is planned
- retirement may occur after the migration period

---

# 19. Retired API

Retired APIs no longer accept normal production traffic.

---

# 20. Deprecation Metadata

A deprecated API shall document applicable:

- Deprecated endpoint/version
- deprecation date
- replacement
- migration guide
- retirement date where approved
- support contact/path

---

# 21. Deprecation Header

TOVARYN may use standardized HTTP deprecation metadata where suitable.

If adopted, header behavior shall be applied consistently and documented.

---

# 22. Documentation Banner

Deprecated API documentation shall clearly show:

```text id="ver5"
DEPRECATED
```

with the recommended replacement.

---

# 23. Runtime Warning

For selected external APIs, responses may include non-breaking deprecation warning metadata.

Warnings shall not alter the primary business payload unexpectedly.

---

# 24. Migration Guide

Migration documentation should explain:

- Old endpoint
- new endpoint
- field mappings
- changed behavior
- authentication differences
- error changes
- example requests

---

# 25. Consumer Inventory

Before retiring a significant internal or external API, the owner should identify known active consumers where operationally possible.

---

# 26. Usage Telemetry

API gateway/observability data should help determine:

- Which versions remain active
- which applications call them
- traffic volume
- error rate

---

# 27. Retirement Gate

An API should not be retired merely because documentation changed.

Retirement should confirm:

- Replacement is available
- migration period completed
- major consumers migrated or explicitly accepted risk
- operational approval exists

---

# 28. Partner Communication

Partner API deprecation shall use an approved communication process.

Possible channels:

- Partner Portal
- Email
- release notes
- account-management communication

---

# 29. Emergency Retirement

A vulnerable or dangerous endpoint may require accelerated retirement.

This shall be handled as a security/incident exception rather than pretending normal deprecation occurred.

---

# 30. Version Routing

The API gateway shall route versions explicitly.

Example:

```text id="ver6"
/api/v1/transfers
→ Transfer API v1

/api/v2/transfers
→ Transfer API v2
```

Implementations may share underlying services.

---

# 31. Version Translation

Gateway-level translation between API versions should be limited.

Complex domain compatibility logic should live in maintained compatibility layers or service code rather than opaque gateway scripts.

---

# 32. Database Independence

API version does not require database version equivalence.

Several API versions may operate over the same domain model if compatibility logic is preserved.

---

# 33. Event Version Independence

API versioning and event versioning are separate concerns.

A new API major version does not automatically require new event versions.

---

# 34. Webhook Versioning

Partner webhook schemas shall have their own explicit versioning and deprecation policy.

---

# 35. SDK Versioning

Generated or maintained SDKs shall identify which API major versions they support.

---

# 36. Documentation Version

API documentation shall make current version context obvious.

---

# 37. Default Version

A request without an explicit required version shall not be silently routed to an arbitrary moving version unless the public API contract explicitly defines that behavior.

---

# 38. Compatibility Testing

Before releasing a non-breaking update, contract tests shall validate compatibility with the existing schema and known critical consumers where practical.

---

# 39. Breaking Change Detection

CI should use OpenAPI diff tooling or equivalent automated checks where practical to identify potential breaking contract changes.

---

# 40. Error Compatibility

Existing published error codes shall not be repurposed for different semantics.

---

# 41. Pagination Compatibility

Changing:

- Cursor meaning
- default sort
- page semantics

may be breaking and requires review.

---

# 42. Authentication Compatibility

Changing authentication or scope requirements on an existing external endpoint shall be treated as potentially breaking.

Security-driven exceptions remain possible.

---

# 43. API Owner

Each API version shall have a responsible owner.

---

# 44. Change Record

Material API contract changes shall be recorded in the API changelog.

---

# 45. Acceptance Criteria

API versioning and deprecation are acceptable when:

1. Major versions represent compatibility boundaries.
2. Breaking changes are reviewed explicitly.
3. Partner APIs receive controlled migration windows.
4. Deprecated APIs identify replacements.
5. Usage can be measured before retirement.
6. Emergency security changes have a defined exception path.
7. OpenAPI contracts exist per active major version.
8. Compatibility tests exist.
9. Error and pagination semantics are included in compatibility review.
10. Retired APIs have a traceable lifecycle history.
