---
id: BOS-ENG-REVIEW-001
title: Code Review Standards
version: 1.0.0
status: Draft
owner: Engineering
category: Engineering
parent: TOVARYN Engineering Principles
last_updated: 2026-09-24
---

# TOVARYN Code Review Standards

## 1. Purpose

This document defines standards for reviewing TOVARYN source code and related engineering changes.

Code review exists to improve:

- Correctness
- Security
- Maintainability
- Architecture alignment
- Knowledge sharing
- Operational safety

Code review is not intended primarily as stylistic policing.

---

# 2. Review Principles

## REV-PRN-001 — Review the Change, Not the Author

Feedback shall focus on code, design, risk, and behavior.

## REV-PRN-002 — Correctness Before Style

Reviewers shall prioritize:

1. Correctness
2. Security
3. Data safety
4. Architecture
5. Reliability
6. Testing
7. Maintainability
8. Style

## REV-PRN-003 — Automate Style

Formatting and linting should be automated rather than debated repeatedly in review.

---

# 3. Changes Requiring Review

All non-trivial changes to protected branches shall receive review.

This includes:

- Application code
- Infrastructure
- database migrations
- API contracts
- events
- security configuration
- CI/CD
- architecture-sensitive configuration

---

# 4. Required Reviewers

Standard changes should require at least one qualified reviewer.

Higher-risk changes may require more.

---

# 5. Specialist Review

Additional specialist review shall be required where appropriate.

Examples:

| Change | Additional Review |
|---|---|
| Authentication | Identity/Security |
| Authorization | Security/Domain Owner |
| DB migration | Service/Data reviewer |
| Multi-tenancy | Architecture/Security |
| Payment execution | Domain/Architecture |
| Cryptography | Security |
| Deployment platform | Platform Engineering |
| Public API | API owner/Architecture |

---

# 6. Author Responsibility

Before requesting review, the author shall:

- Self-review
- run required local checks
- update documentation
- add tests
- explain the change
- identify known risks

---

# 7. PR Description

A good pull request should answer:

- What changed?
- Why?
- Which requirement/ticket?
- How was it tested?
- What could break?
- Does it require migration/configuration?
- Does it affect security?
- Does it affect deployment?

---

# 8. Review Scope

Reviewers shall understand the intended scope before reviewing implementation detail.

If the PR solves the wrong problem, perfect code style does not make it correct.

---

# 9. Requirement Alignment

For material functionality, verify the implementation maps to the relevant:

- Requirement
- Business rule
- ADR
- API/event contract

where applicable.

---

# 10. Architecture Review

Review for violations such as:

- UI directly calling CBA
- Cross-domain DB writes
- business logic in gateway
- duplicated shared service
- hidden synchronous dependency
- unmanaged external integration

---

# 11. Business Rule Review

Check whether domain invariants remain true.

Examples:

- Maker cannot self-approve.
- Partner cannot access another partner.
- Unknown transfer outcome isn't retried blindly.
- Retired product cannot accept new onboarding.

---

# 12. Security Review

Reviewers shall consider:

- Authentication
- authorization
- tenant isolation
- injection
- secrets
- logging
- input validation
- data exposure

---

# 13. Authorization Review

For protected endpoints, ask:

```text id="rev1"
Who can invoke this?
Which tenant?
Which resource?
Which partner?
What prevents access to another object's data?
```

---

# 14. Data Review

Review:

- Ownership
- retention
- sensitive fields
- nullability
- migrations
- concurrency
- transaction scope

---

# 15. Financial Safety Review

For financial operations, explicitly inspect:

- Idempotency
- duplicate submission
- timeout
- retries
- unknown outcome
- status enquiry
- reconciliation

---

# 16. External Integration Review

Check:

- Timeout
- retry
- error mapping
- correlation
- authentication
- provider-specific coupling

---

# 17. Retry Review

Ask:

```text id="rev2"
Can this retry produce a duplicate business side effect?
```

If yes, the change requires stronger review.

---

# 18. Error Handling Review

Verify:

- Errors are not swallowed.
- categories are preserved.
- client errors are safe.
- stack traces do not leak.
- unknown outcomes remain explicit.

---

# 19. Logging Review

Check whether logs:

- provide useful context
- contain correlation
- avoid secrets
- avoid excessive PII

---

# 20. Observability Review

New production functionality should include appropriate:

- metrics
- logs
- traces
- alerts
- health considerations

---

# 21. Test Review

Review whether tests cover actual risk.

Do not accept meaningless tests written only to increase coverage.

---

# 22. Happy Path

Every feature should normally test expected successful behavior.

---

# 23. Failure Paths

High-risk changes should include applicable:

- validation failure
- authorization failure
- provider timeout
- duplicate request
- concurrency
- recovery

---

# 24. Test Independence

Tests should not depend unnecessarily on order or external mutable state.

---

# 25. API Review

For API changes inspect:

- Compatibility
- naming
- error codes
- pagination
- idempotency
- authorization
- documentation

---

# 26. Event Review

For event changes inspect:

- Producer ownership
- schema version
- compatibility
- sensitive payload
- duplicate behavior
- replay behavior

---

# 27. Migration Review

Database migration review shall consider:

- Lock duration
- data loss
- rollback/forward recovery
- existing rows
- production volume
- mixed application versions

---

# 28. Query Review

New queries should be reviewed for:

- indexing
- N+1
- tenant filtering
- unbounded results
- concurrency

---

# 29. Performance Review

Reviewers should identify obvious performance hazards.

Performance concerns should be measured where material.

---

# 30. Concurrency Review

Ask whether code assumes:

- Single instance
- single thread
- no duplicate delivery
- sequential user actions

These assumptions are often unsafe.

---

# 31. Configuration Review

Check:

- Sensible defaults
- validation
- environment scope
- secret separation
- tenant scope

---

# 32. Feature Flag Review

For temporary flags, ask:

- Owner?
- default?
- cleanup plan?
- behavior when disabled?
- security impact?

---

# 33. Dependency Review

New third-party dependencies should be justified.

Review:

- necessity
- maintenance
- security
- license
- package weight
- transitive risk

---

# 34. Infrastructure Review

Infrastructure changes should inspect:

- Public exposure
- security groups/firewalls
- secrets
- persistence
- backup
- redundancy
- cost

---

# 35. Container Review

Check:

- Base image
- unnecessary packages
- root privileges
- exposed ports
- secret leakage
- health configuration

---

# 36. CI/CD Review

Pipeline changes shall not:

- expose production secrets
- remove required gates without approval
- allow untrusted code production access
- hide failed tests

---

# 37. Readability

Review code for:

- Clear names
- reasonable function size
- understandable state transitions
- unnecessary cleverness

---

# 38. Duplication

Reviewers should distinguish:

- Harmless local duplication
- duplicated business rules that may diverge

The latter should be addressed.

---

# 39. Comments

Comments should explain why unusual logic exists.

Reviewers should request comments where future maintainers would otherwise repeat a dangerous mistake.

---

# 40. Documentation

Changes to public behavior should update applicable:

- API docs
- event docs
- README
- runbook
- architecture docs

---

# 41. Review Comment Severity

Review teams should distinguish:

## Blocking

Must change before merge.

Examples:

- Security flaw
- correctness defect
- architectural violation
- data-loss risk

## Non-Blocking

Improvement suggestion.

Example:

- readability improvement
- optional refactor

---

# 42. Review Language

Feedback should be specific and actionable.

Prefer:

```text id="rev3"
This retry can duplicate the external transfer after a timeout. Can we first query status using the original reference?
```

rather than:

```text id="rev4"
This is bad.
```

---

# 43. Disagreement

Technical disagreement should be resolved through:

1. Requirement
2. documented standard
3. architecture
4. evidence/testing
5. ADR where necessary

rather than authority or personal preference alone.

---

# 44. Author Response

Authors should either:

- Apply feedback
- explain why not
- request architectural decision

Unresolved blocking comments shall prevent merge.

---

# 45. Approval

Approval means the reviewer believes the change is sufficiently safe and correct to merge.

Approval does not transfer ownership from the author.

---

# 46. Re-Review

Material changes after approval shall require re-review.

Minor formatting changes may not require full re-review depending on repository policy.

---

# 47. Stale Approvals

Repositories should dismiss approvals automatically when high-risk code changes substantially after review where platform tooling supports it.

---

# 48. Self-Approval

Authors shall not be the sole approver of their own protected-branch changes.

---

# 49. Emergency Review

Emergency fixes may use accelerated review but still require at least one independent qualified reviewer where technically possible.

---

# 50. Review SLA

Teams may define expected review response times to avoid PRs becoming stale.

No universal SLA is imposed here.

---

# 51. Large PRs

When a large PR cannot be avoided, the author should provide:

- Review order
- architecture summary
- key risk areas
- generated files to ignore

---

# 52. Generated Code Review

Review the source schema/generator rather than manually inspecting every generated line where practical.

---

# 53. AI-Generated Code

AI-generated code receives the same review standard as human-written code.

The author remains responsible for correctness and security.

---

# 54. Review Metrics

Engineering teams may monitor:

- Time to first review
- review cycle count
- escaped defects
- PR size
- approval-to-merge time

Metrics shall not incentivize superficial approval.

---

# 55. Review Checklist

For material backend changes:

```text id="rev5"
[ ] Requirement understood
[ ] Business rules correct
[ ] Authorization correct
[ ] Tenant/partner isolation correct
[ ] Data ownership respected
[ ] Error handling correct
[ ] Timeout/retry safe
[ ] Idempotency considered
[ ] Logs/metrics appropriate
[ ] Tests cover risk
[ ] Migration safe
[ ] Documentation updated
```

---

# 56. Code Review Acceptance Criteria

Code Review Standards are adopted when:

1. Protected changes require independent review.
2. Security-sensitive changes receive specialist review.
3. PRs explain purpose and verification.
4. Review includes business and architectural correctness.
5. Financial retry/idempotency risks are reviewed explicitly.
6. Database migrations receive production-impact review.
7. Unresolved blocking comments prevent merge.
8. Self-approval is insufficient.
9. AI-generated code receives normal review.
10. Review evidence remains traceable to the merged change.
