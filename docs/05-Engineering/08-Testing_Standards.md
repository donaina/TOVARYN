---
id: BOS-ENG-TEST-001
title: Testing Standards
version: 1.0.0
status: Draft
owner: Quality Engineering & Engineering
category: Engineering
parent: TOVARYN Testing Platform
last_updated: 2026-09-24
---

# TOVARYN Testing Standards

## 1. Purpose

This document defines how TOVARYN software shall be verified before and after release.

Testing is intended to establish evidence that TOVARYN:

- Meets product requirements
- Preserves business invariants
- Enforces security boundaries
- Handles dependency failure
- Prevents unsafe duplicate financial effects
- Operates within expected performance limits

---

# 2. Testing Principles

## TEST-PRN-001 — Risk-Based Testing

The most critical and failure-sensitive behavior receives the strongest test coverage.

## TEST-PRN-002 — Test Business Behavior

Tests shall focus on meaningful outcomes rather than merely line coverage.

## TEST-PRN-003 — Test Failure Paths

A happy-path-only test suite is insufficient for banking infrastructure.

## TEST-PRN-004 — Deterministic Automation

Automated tests should produce repeatable results.

## TEST-PRN-005 — Production Isolation

Routine automated testing shall not depend on production systems or customer data.

---

# 3. Test Pyramid

Recommended model:

```text id="test1"
                 E2E
               /     \
          Integration
         /             \
        Component / API
       /                 \
              Unit
```

Most tests should exist below the expensive full E2E layer.

---

# 4. Unit Tests

Unit tests shall validate isolated logic such as:

- Business calculations
- Validation
- State transitions
- Mapping
- Authorization predicates

---

# 5. Unit Test Characteristics

Unit tests should be:

- Fast
- Isolated
- Deterministic
- Easy to run locally

---

# 6. Business Rule Coverage

Critical business rules shall have direct tests.

Example:

```text id="test2"
Maker cannot approve their own request.
```

Tests shall verify the actual rule, not merely controller behavior.

---

# 7. API Tests

API tests shall verify:

- Request validation
- HTTP status
- error codes
- response schemas
- authentication
- authorization
- pagination
- idempotency where applicable

---

# 8. Authorization Negative Tests

Critical APIs shall include tests for:

- Missing authentication
- Invalid authentication
- wrong tenant
- wrong partner
- insufficient permission
- inaccessible object

---

# 9. Integration Tests

Integration tests verify interaction with real or realistic infrastructure.

Examples:

- Database
- Message broker
- Cache
- object storage
- provider mock

---

# 10. Contract Tests

Contracts shall be verified between independently evolving services.

Areas include:

- Internal APIs
- CBA adapters
- BaaS APIs
- Events
- provider integrations

---

# 11. Provider Contract Tests

External-provider contract tests shall verify known:

- Success payload
- Business error
- technical error
- malformed response
- timeout behavior

---

# 12. Event Tests

Event producers shall verify:

- Schema
- required envelope
- correct event type
- version

Consumers shall verify:

- Valid event
- duplicate event
- invalid schema
- unsupported version
- out-of-order event where relevant

---

# 13. Database Tests

Database tests should cover:

- Migrations
- constraints
- repository behavior
- concurrency where critical
- unique keys
- tenant isolation

---

# 14. Migration Tests

Every database migration should be tested from the expected prior production schema.

High-risk migrations should additionally test:

- Large data volume
- rollback/forward recovery
- locking behavior

---

# 15. Workflow Tests

Workflow testing shall cover:

- Happy path
- rejection
- return
- escalation
- SLA breach
- invalid approver
- self-approval prevention
- dependency failure

---

# 16. Financial Operation Tests

Financially significant operations shall test:

- Successful execution
- validation failure
- business rejection
- timeout before execution
- timeout after possible execution
- duplicate request
- status enquiry
- reconciliation recovery

---

# 17. Unknown Outcome Tests

Explicit tests shall verify that ambiguous provider outcomes do **not** become false `FAILED` results or unsafe automatic retries.

---

# 18. Idempotency Tests

Idempotency tests shall cover:

1. Initial request
2. Same request + same key
3. Different request + same key
4. Concurrent duplicate request
5. Expired key where applicable

---

# 19. Retry Tests

Tests shall verify:

- Correct retryable errors
- correct non-retryable errors
- maximum attempts
- backoff where testable
- final failure state

---

# 20. Queue Tests

Consumers shall be tested for:

- Normal processing
- duplicate message
- transient failure
- permanent failure
- retry exhaustion
- DLQ
- replay

---

# 21. Cache Tests

Cache-dependent components shall verify:

- Cache hit
- cache miss
- cache unavailable
- stale value
- eviction/rebuild

Authoritative state shall remain safe when cache is lost.

---

# 22. E2E Tests

End-to-end tests shall target a limited set of critical journeys.

Examples:

```text id="test3"
Staff Login
→ Customer Search
→ Service Request
→ Approval
→ CBA Action
→ Audit
→ Notification
```

---

# 23. Digital Channel E2E

Channel journeys may include:

- Login
- balance enquiry
- beneficiary
- transfer initiation
- transaction status
- notification

using safe test infrastructure.

---

# 24. BaaS E2E

Partner journeys may include:

- Partner authentication
- entitlement
- API call
- CBA interaction
- webhook delivery
- replay

---

# 25. Test Data

Test data shall be:

- Synthetic
- approved masked data
- specifically approved fixtures

Production customer data shall not be copied casually into development.

---

# 26. Test Data Identity

Synthetic customers shall be clearly identifiable as test data.

---

# 27. Test Isolation

Tests shall not depend unnecessarily on order.

Each test should create or own the state it requires.

---

# 28. Cleanup

Automated tests shall clean up or use disposable environments where appropriate.

---

# 29. Mocking

Mock:

- Slow/unavailable external systems
- rare failure conditions
- non-deterministic provider behavior

Do not mock away the exact interaction being tested.

---

# 30. Service Virtualization

Provider/CBA simulators should reproduce important:

- Response structures
- latency
- errors
- callbacks
- ambiguous results

---

# 31. Time Testing

Features dependent on time shall use controllable clocks where possible.

Examples:

- SLA
- expiry
- scheduler
- retry delay

Avoid sleeping real minutes/hours in automated tests.

---

# 32. Performance Testing

Performance tests shall establish:

- Throughput
- latency
- capacity
- saturation behavior

for critical workloads.

---

# 33. Performance Baselines

Performance claims shall be based on measured results from documented environment profiles.

---

# 34. Load Tests

Load tests should include:

- Normal expected load
- peak load
- burst load
- sustained load

---

# 35. Stress Tests

Stress testing may identify:

- capacity limit
- degraded behavior
- recovery after overload

---

# 36. Soak Tests

Long-running workloads may be tested for:

- memory leaks
- connection leaks
- resource accumulation
- queue growth

---

# 37. Resilience Testing

Controlled tests should simulate:

- Database outage
- CBA outage
- broker outage
- Redis/cache failure
- provider latency
- network timeout

---

# 38. Recovery Testing

Tests shall verify not only failure detection but recovery.

Example:

```text id="test4"
Provider unavailable
→ circuit opens
→ provider recovers
→ probe succeeds
→ traffic resumes
```

---

# 39. Security Testing

Testing shall include applicable:

- SAST
- dependency scanning
- secret scanning
- DAST
- authorization testing
- security regression

---

# 40. Tenant Isolation Testing

Multi-tenant deployments shall include automated tests proving cross-tenant denial.

---

# 41. Partner Isolation Testing

Tests shall verify one BaaS partner cannot access another partner's:

- data
- credentials
- webhook history
- applications

---

# 42. AI Testing

AI capabilities shall include evaluation for:

- Grounding
- source attribution
- permission filtering
- hallucination
- prompt injection
- tool authorization
- high-impact action controls

---

# 43. Accessibility Testing

Staff and customer interfaces should include applicable automated and manual accessibility testing.

---

# 44. Browser Testing

Supported web applications shall define a browser support matrix.

Tests should cover supported major browsers as required.

---

# 45. Mobile Testing

Where native/mobile apps exist, supported device and OS versions shall be documented.

---

# 46. Regression Suite

Critical journeys shall belong to a release regression suite.

---

# 47. Flaky Tests

A flaky test shall be treated as a defect.

Repeated retries are not a long-term substitute for fixing unreliable tests.

---

# 48. Test Quarantine

Temporary quarantine may be used if:

- Test is tracked
- owner exists
- reason exists
- expiry/remediation exists

Critical tests should not remain silently quarantined.

---

# 49. Coverage

Code coverage is a diagnostic metric, not proof of correctness.

High criticality logic should have deliberate behavioral coverage even if overall repository coverage appears high.

---

# 50. Requirement Traceability

Critical test cases should reference the applicable requirement IDs.

Example:

```text id="test5"
TEST-WF-0042
→ BANKOS-WF-161
```

---

# 51. Test Result Evidence

CI shall retain applicable:

- Test result
- failure output
- coverage
- security scan
- performance result

for defined retention periods.

---

# 52. Release Gates

A production release should fail its quality gate when:

- Critical regression fails
- Critical security checks fail
- Required contract tests fail
- required migration tests fail

unless explicitly risk-accepted.

---

# 53. Manual Testing

Manual testing remains appropriate for:

- Exploratory testing
- usability
- complex visual behavior
- novel flows

but shall not substitute for automatable critical regression.

---

# 54. UAT

User Acceptance Testing verifies business suitability.

UAT does not replace engineering verification.

---

# 55. Production Verification

After deployment, controlled smoke tests shall verify critical service availability.

---

# 56. Synthetic Production Tests

Production synthetic tests shall use safe operations that cannot create unintended financial effects.

---

# 57. Test Environment Health

Tests should fail distinctly when the environment is broken versus when the product itself fails.

---

# 58. Test Ownership

Each automated suite shall have an identifiable owning team.

---

# 59. Acceptance Criteria

Testing Standards are adopted when:

1. Critical requirements have verification.
2. Authorization includes negative tests.
3. Unknown outcomes and retries are tested.
4. Idempotency tests exist for duplicate-sensitive operations.
5. Contract tests cover important boundaries.
6. Database migrations are tested.
7. Production data is unnecessary for routine automation.
8. Critical regression gates production releases.
9. Flaky tests are tracked and fixed.
10. Test evidence is traceable to releases and requirements.
