---
id: BOS-ENG-CODE-001
title: Coding Standards
version: 1.0.0
status: Draft
owner: Engineering
category: Engineering
parent: TOVARYN Engineering Principles
last_updated: 2026-09-21
---

# TOVARYN Coding Standards

## 1. Purpose

This document defines language-independent coding standards for TOVARYN.

Language-specific supplements may later define conventions for:

- TypeScript
- Java
- Kotlin
- Python
- Go
- SQL
- Frontend frameworks

These standards apply regardless of implementation language unless explicitly overridden by an approved language standard.

---

# 2. General Rule

Code shall prioritize:

1. Correctness
2. Clarity
3. Safety
4. Maintainability
5. Performance

in that order unless performance requirements materially require another tradeoff.

---

# 3. Formatting

All supported repositories shall use automated formatting.

Formatting shall not rely primarily on reviewer preference.

Preferred approach:

```text id="code1"
Developer writes code
      ↓
Formatter
      ↓
Linter
      ↓
Tests
      ↓
Code Review
```

---

# 4. Linting

Repositories shall use appropriate static linting.

Lint rules should enforce meaningful quality and consistency rather than produce excessive noise.

---

# 5. Naming

Names shall communicate intent.

Prefer:

```text id="code2"
transactionReference
approvalStatus
retryAttempt
```

over:

```text id="code3"
tr
st
val1
```

except for conventional narrow-scope names.

---

# 6. Domain Language

Code shall use established TOVARYN domain terminology.

If the product calls something a `Case`, implementation should not arbitrarily call the same concept an `IssueRecord` without reason.

---

# 7. Boolean Naming

Boolean names should read naturally.

Prefer:

```text id="code4"
isActive
hasPermission
requiresApproval
```

---

# 8. Function Design

Functions should have one cohesive responsibility.

Long functions with multiple unrelated responsibilities should be decomposed.

---

# 9. Side Effects

Functions causing side effects should make that behavior clear.

Examples:

```text id="code5"
sendNotification()
createTransfer()
saveWorkflow()
```

rather than misleading names such as:

```text id="code6"
getTransferStatus()
```

that unexpectedly mutate state.

---

# 10. Pure Logic

Business calculations should be implemented as deterministic pure logic where practical.

This makes them easier to:

- Test
- Review
- Reuse
- Reason about

---

# 11. Control Flow

Prefer simple early validation and guard clauses over deeply nested control flow.

---

# 12. Magic Values

Avoid unexplained magic:

- Numbers
- Strings
- Status codes
- Durations

Use named constants or configuration where meaning matters.

---

# 13. Status Values

Business states shall use explicit enums or equivalent constrained types where practical.

Avoid arbitrary free-form status strings.

---

# 14. Monetary Values

Never represent exact money using binary floating-point types where rounding errors are possible.

Use:

- Decimal type
- Integer minor units

depending on domain requirements.

Currency shall be explicit.

---

# 15. Date and Time

Persist machine timestamps using an unambiguous representation.

Do not mix:

- Timestamp
- Business date
- Value date
- Local display time

as though they were equivalent.

---

# 16. IDs

Technical identifiers shall not derive from mutable display fields.

Prefer immutable IDs.

---

# 17. Nullability

Null shall have clear meaning.

Avoid one nullable field representing multiple different business states.

Prefer explicit states where ambiguity exists.

---

# 18. Immutability

Prefer immutable values for:

- IDs
- Event records
- Value objects
- Historical facts

where practical.

---

# 19. Domain Validation

Business invariants shall live close to the domain logic that owns them.

Do not rely only on database or UI validation.

---

# 20. Input DTOs

Transport-layer request objects should be distinct from core persistence models where coupling creates risk.

---

# 21. Persistence Models

Database models shall not automatically become public API response models.

This prevents accidental exposure of internal fields.

---

# 22. Error Classes

Applications should use typed/classified errors.

Typical categories:

- Validation
- Not Found
- Conflict
- Unauthorized
- Forbidden
- Business Rejection
- Dependency Failure
- Timeout
- Unknown Outcome

---

# 23. Exception Handling

Do not use broad exception catching that silently suppresses errors.

Bad:

```text id="code7"
try
  ...
catch
  return null
```

unless null is explicitly the correct modeled outcome.

---

# 24. Stack Traces

Internal stack traces shall be logged appropriately but not returned to ordinary external clients.

---

# 25. Logging

Use structured logging.

Avoid concatenated logs where structured fields are available.

Preferred conceptual example:

```text id="code8"
message: "CBA request failed"
operation: "create_account"
provider: "fineract"
correlation_id: "..."
error_category: "timeout"
```

---

# 26. Sensitive Logging

Do not log:

- Passwords
- Tokens
- API secrets
- PIN
- CVV
- private keys
- unmasked sensitive credentials

---

# 27. Correlation

Pass correlation context through supported calls and asynchronous work.

---

# 28. Configuration

Configuration values shall not be hardcoded when they vary by:

- Environment
- institution
- tenant
- provider

---

# 29. Environment Variables

Environment variables may reference runtime settings and secret references.

Avoid large uncontrolled configuration blobs where typed configuration is possible.

---

# 30. Secrets

Secrets shall be retrieved from approved secret-management mechanisms.

---

# 31. External HTTP Calls

Every HTTP client shall define:

- Timeout
- connection behavior
- TLS
- retry policy
- error handling
- correlation

---

# 32. Retries

Do not hide retry loops inside generic helpers without exposing:

- Maximum attempts
- retryable conditions
- backoff

---

# 33. Database Queries

Queries should:

- Use indexes appropriate to expected access
- Avoid uncontrolled full scans
- Use transactions where consistency requires
- Prevent injection

---

# 34. N+1 Queries

Repositories shall monitor for unnecessary N+1 access patterns.

---

# 35. Transactions

Database transactions should remain as short as practical.

Do not hold a database transaction open while waiting on slow remote APIs unless architecture explicitly requires it.

---

# 36. External Calls Inside Transactions

Prefer:

```text id="code9"
Validate
↓
Commit local state
↓
Publish / invoke safely
```

over long-lived DB transactions spanning external systems.

Use appropriate orchestration and compensation.

---

# 37. Async Code

Async operations shall handle:

- Cancellation
- timeout
- errors
- context propagation

where supported by the language/runtime.

---

# 38. Concurrency

Shared-state concurrency shall use clear locking or optimistic concurrency strategies.

Do not assume single-threaded or single-instance execution in scalable services.

---

# 39. Optimistic Locking

Version numbers or equivalent concurrency controls should be considered for records where lost updates are unacceptable.

---

# 40. Idempotency

Idempotency implementation shall distinguish between:

- Same request repeated
- Different request reusing a key
- Expired key
- In-progress original request

---

# 41. Randomness

Security-sensitive randomness shall use cryptographically secure random generators.

---

# 42. Cryptography

Developers shall not design custom cryptographic algorithms.

Use approved, reviewed libraries and platform primitives.

---

# 43. File Handling

Uploaded filenames shall not be blindly trusted for filesystem paths.

Validate:

- path
- extension
- size
- content

---

# 44. Serialization

Serialization shall use explicit schemas where practical.

Avoid unsafe object deserialization mechanisms.

---

# 45. API Responses

Responses shall not expose internal database or framework structures unintentionally.

---

# 46. Comments

Avoid comments such as:

```text id="code10"
// increment counter
counter++;
```

Prefer comments explaining non-obvious constraints:

```text id="code11"
// Provider may have completed the transfer before timeout;
// do not retry until status enquiry confirms outcome.
```

---

# 47. TODOs

Production TODOs shall not become permanent hidden requirements.

Material TODOs should reference:

- Issue
- ticket
- requirement
- owner

---

# 48. Dead Code

Unused code shall be removed rather than left indefinitely commented out.

Git provides history.

---

# 49. Feature Flags

Feature-flagged code shall include a cleanup plan where the flag is temporary.

---

# 50. Dependency Wrappers

External providers should be wrapped behind domain-appropriate interfaces to reduce vendor coupling.

---

# 51. Tests Near Code

Unit and component tests should remain close enough to implementation that developers naturally maintain them.

---

# 52. Determinism

Business rules should not read current clock time directly throughout code.

Inject clock/time abstractions where deterministic testing matters.

---

# 53. Locale

Formatting of:

- Date
- currency
- number

shall not be embedded into domain calculations.

---

# 54. Accessibility

Frontend code shall follow accessibility standards defined in UX/engineering guidance.

---

# 55. Code Generation

Generated code shall be clearly distinguishable from manually maintained code.

Avoid manual edits to generated files unless the generation process explicitly permits it.

---

# 56. Code Review Size

Changes should be reasonably reviewable.

Large unrelated refactors and feature changes should not be mixed without need.

---

# 57. Suppressions

Lint, security, and type-check suppressions shall include justification where the reason is not obvious.

---

# 58. Deprecated Code

Deprecated APIs shall identify:

- Replacement
- migration guidance
- expected removal

where appropriate.

---

# 59. Coding Standard Enforcement

Repositories should automate:

- Formatting
- linting
- type checking
- tests
- secret scanning
- dependency checks

through local tooling and CI.

---

# 60. Acceptance Criteria

Coding Standards are adopted when:

1. Formatting is automated.
2. Domain terminology is consistent.
3. Money uses exact representation.
4. Errors are classified.
5. Remote calls define timeouts.
6. Sensitive values are excluded from logs.
7. Database ownership is respected.
8. Business invariants are server-side.
9. Static quality checks run in CI.
10. Critical code paths remain testable.
