---
id: BOS-API-OAS-001
title: OpenAPI Governance
version: 1.0.0
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN OpenAPI Governance

## 1. Purpose

This document defines how TOVARYN uses OpenAPI specifications as governed API contracts.

OpenAPI shall support:

- Documentation
- Contract review
- Client generation
- Mocking
- Testing
- Compatibility analysis
- API cataloging

---

# 2. Core Principle

> The OpenAPI specification is part of the API contract, not documentation generated as an afterthought.

---

# 3. Applicability

Reusable HTTP APIs shall maintain OpenAPI specifications.

This includes:

- Partner APIs
- Staff APIs
- Customer-channel APIs
- Internal domain APIs
- Administrative APIs

where HTTP/REST is used.

---

# 4. Source of Truth

Each API shall define whether the contract is:

- Design-first
- Code-first with governed generation

Regardless of workflow, there shall be one authoritative contract artifact.

---

# 5. Design-First Preference

Partner/public APIs should generally favor contract-first review before implementation.

---

# 6. OpenAPI Version

TOVARYN shall use an organization-approved supported OpenAPI specification version.

Version selection should be managed centrally rather than varied casually per service.

---

# 7. Specification Location

Recommended repository structure:

```text id="oas1"
schemas/
└── openapi/
    └── <domain>/
        └── v1/
            └── openapi.yaml
```

---

# 8. Modular Specifications

Large specifications may use referenced components.

Example:

```text id="oas2"
openapi.yaml
components/
├── errors.yaml
├── money.yaml
├── pagination.yaml
└── common.yaml
```

---

# 9. Common Schemas

TOVARYN should centrally define reusable schemas for common concepts including:

- Error
- Money
- Pagination
- Correlation metadata
- Async operation
- identifiers where standardized

---

# 10. Domain Schemas

Domain-specific resources remain owned by their domain.

Avoid placing every resource in one giant universal schema repository.

---

# 11. Metadata

Each OpenAPI contract shall define:

- API title
- version
- description
- owner/contact mechanism where appropriate
- server/environment semantics
- security schemes

---

# 12. Operation ID

Every operation shall have a stable unique `operationId`.

Example:

```text id="oas3"
getCustomer
createCase
approveWorkflow
```

Operation IDs are especially important for:

- SDK generation
- testing
- documentation

---

# 13. Operation ID Stability

Changing an externally published `operationId` may break generated SDKs and shall be treated as a compatibility consideration.

---

# 14. Tags

Operations should be grouped by domain capability.

Example tags:

```text id="oas4"
Customers
Cases
Workflows
Documents
```

---

# 15. Request Schemas

Request bodies shall define:

- Required properties
- types
- format
- enum values
- constraints
- descriptions

---

# 16. Response Schemas

Successful and failure responses shall be explicitly represented.

Avoid undocumented:

```text id="oas5"
200: anything
```

---

# 17. Error Schema

TOVARYN APIs shall reference the standard error schema.

---

# 18. Validation Constraints

OpenAPI shall represent constraints such as:

- Min/max
- pattern
- max length
- enum
- date/time format

where these are part of the API contract.

---

# 19. Monetary Fields

Money shall use the TOVARYN standard representation rather than unstructured numbers.

---

# 20. Date/Time Fields

Date and timestamp formats shall use applicable OpenAPI formats and descriptive semantics.

---

# 21. Examples

Important endpoints should include valid example:

- Requests
- success responses
- failure responses

---

# 22. Example Safety

Examples shall not contain:

- Real customer data
- real credentials
- production secrets

---

# 23. Security Schemes

OpenAPI shall define applicable:

- OAuth
- bearer token
- mTLS
- API key

security mechanisms.

---

# 24. Endpoint Security

Each protected endpoint shall declare its security requirement.

---

# 25. Permission Documentation

Where practical, endpoint descriptions should identify required TOVARYN permission/scope.

---

# 26. Pagination

Collection APIs shall reference the standard pagination parameters/schema appropriate to their model.

---

# 27. Idempotency

Endpoints requiring idempotency shall explicitly document the header and semantics.

---

# 28. Correlation

Correlation header behavior should be included in shared API components.

---

# 29. Async APIs

Async endpoints shall document:

- `202`
- operation resource
- status retrieval
- final outcomes

---

# 30. File Operations

Upload/download endpoints shall document:

- MIME/content types
- limits
- security expectations
- async behavior where applicable

---

# 31. Webhook Documentation

Webhook contracts may use OpenAPI callback/webhook constructs or companion schemas depending on tooling.

The contract shall still remain machine-readable.

---

# 32. Schema Reuse

Reuse common components where they represent the same contract.

Do not reuse a schema merely because two payloads currently look similar when their future semantics differ.

---

# 33. Nullable vs Optional

Specifications shall correctly distinguish:

- Property may be absent
- property may be present as null

---

# 34. Additional Properties

Object schemas shall define whether unknown fields are allowed.

Security-sensitive command APIs should prefer strict contracts where practical.

---

# 35. Compatibility Checks

CI should compare proposed OpenAPI changes against the current published version.

Potential breaking changes include:

- Removed path
- removed operation
- required field added
- property removed
- type changed
- enum narrowed
- response removed

---

# 36. Linting

OpenAPI specifications shall pass automated lint rules.

Linting should check:

- Naming
- operation IDs
- descriptions
- security
- errors
- schema quality
- examples

---

# 37. Style Guide

API Platform should maintain a reusable style configuration so standards are enforced consistently.

---

# 38. Contract Tests

Implementation shall be tested against the OpenAPI contract.

This may include:

- Request validation
- response validation
- generated tests
- contract-based mock tests

---

# 39. Mocking

OpenAPI contracts may be used to generate mock APIs for:

- Frontend development
- partner testing
- integration testing

Mocks shall not be mistaken for actual implementation behavior beyond the contract examples.

---

# 40. SDK Generation

Partner SDKs may be generated from approved OpenAPI contracts.

Generated SDKs shall be versioned and tested.

---

# 41. SDK Customization

Custom SDK behavior should be implemented through controlled templates/extensions rather than manual changes overwritten on regeneration.

---

# 42. Documentation Portal

Approved OpenAPI contracts may feed:

- Developer Portal
- BaaS Partner Portal
- internal API catalog

---

# 43. Public vs Internal Contracts

Internal-only fields/endpoints shall not accidentally appear in published partner specifications.

---

# 44. Contract Segmentation

Where the same service supports internal and external endpoints, separate published specifications may be generated.

---

# 45. Ownership Metadata

Each specification shall identify:

- Domain owner
- engineering owner
- lifecycle status
- major version

through repository metadata or API catalog.

---

# 46. Review

OpenAPI changes shall be reviewed alongside implementation.

For public APIs, contract review should happen before final implementation where practical.

---

# 47. Documentation Completeness

A production endpoint is incomplete if its OpenAPI contract omits important:

- Error cases
- authentication
- pagination
- idempotency
- async behavior

---

# 48. Deployment Validation

CI/CD may validate that deployed routes conform to an approved contract.

---

# 49. Contract Publication

Only approved Active/Experimental contracts shall be published to relevant developer portals.

Draft internal work shall remain separate.

---

# 50. Deprecated Contracts

Deprecated endpoints shall remain visible with clear status during migration.

---

# 51. Contract Archival

Retired API specifications shall remain archived for historical reference and incident investigation.

---

# 52. OpenAPI Acceptance Criteria

OpenAPI Governance is acceptable when:

1. Every reusable HTTP API has an authoritative specification.
2. Common schemas are reused intentionally.
3. Security requirements are explicit.
4. Errors, idempotency, pagination, and async behavior are modeled.
5. Specifications are linted in CI.
6. Breaking changes are detected.
7. Implementations are contract-tested.
8. Published specs exclude internal-only surfaces.
9. Developer documentation is generated from approved contracts where useful.
10. Retired contracts remain historically accessible.
