---
id: BOS-ENG-CICD-001
title: CI/CD Standards
version: 1.0.0
status: Draft
owner: Engineering & Platform Engineering
category: Engineering
parent: TOVARYN DevOps Platform
last_updated: 2026-09-24
---

# TOVARYN CI/CD Standards

## 1. Purpose

This document defines how TOVARYN code progresses from commit to production.

The CI/CD system shall provide:

- Automated validation
- Reproducible builds
- Security checks
- Artifact provenance
- Controlled environment promotion
- Deployment evidence
- Safe rollback or forward recovery

---

# 2. Delivery Principle

Preferred delivery flow:

```text id="ci1"
Commit
  ↓
Continuous Integration
  ↓
Build Immutable Artifact
  ↓
Automated Tests
  ↓
Security Checks
  ↓
Deploy Non-Production
  ↓
Qualification
  ↓
Approved Promotion
  ↓
Production
  ↓
Post-Deployment Verification
```

---

# 3. Pipeline as Code

CI/CD definitions shall be stored in version control.

Material pipeline changes shall receive review.

---

# 4. Triggering

CI shall run automatically for:

- Pull requests
- relevant branch updates
- release candidates

as appropriate.

---

# 5. Fast Feedback

Cheap checks should run early.

Suggested order:

```text id="ci2"
Formatting
↓
Lint
↓
Type Check
↓
Unit Tests
↓
Build
↓
Security Scans
↓
Integration / Contract Tests
```

Exact order may be optimized per repository.

---

# 6. Required PR Checks

Before merge, applicable checks shall include:

- Formatting
- linting
- type checking
- unit tests
- build
- secret scan
- dependency scan

Critical repositories may additionally require:

- contract tests
- migration tests
- SAST

---

# 7. Pipeline Failure

A failed required check shall block normal merge.

Bypassing a failed gate requires an approved exception.

---

# 8. Deterministic Builds

Given the same:

- Source revision
- dependency lock
- build configuration

the pipeline should produce equivalent artifacts where tooling permits.

---

# 9. Dependency Locking

Production builds shall use locked dependency versions where the ecosystem supports it.

---

# 10. Build Artifact

The pipeline shall build an immutable deployable artifact.

Examples:

- Container image
- package
- compiled binary
- frontend bundle

---

# 11. Build Once, Promote

Preferred pattern:

```text id="ci3"
Build Artifact
     ↓
DEV
     ↓
QA
     ↓
UAT
     ↓
PROD
```

The same artifact should be promoted rather than rebuilt differently for production.

Environment-specific configuration shall be external.

---

# 12. Artifact Identification

Each artifact shall be identifiable by:

- Service
- Version
- Source commit
- Build ID

---

# 13. Container Images

Container image tags shall not be the sole immutable identity.

Production systems should support immutable digests or equivalent artifact identifiers.

---

# 14. Latest Tag

The `latest` tag shall not be used as the sole production release reference.

---

# 15. Artifact Registry

Production artifacts shall reside in an approved registry.

Access shall be permission-controlled.

---

# 16. Artifact Retention

Release artifacts shall be retained long enough to support rollback and audit requirements.

---

# 17. Supply Chain Integrity

Pipelines should support:

- provenance
- signing/verification where adopted
- dependency inventory
- vulnerability scanning

---

# 18. Secret Handling

CI/CD secrets shall use the pipeline's approved secret mechanism.

Secrets shall not be printed into build logs.

---

# 19. Environment Separation

Each environment shall have separate deployment configuration and credentials.

---

# 20. Production Credentials

Production credentials shall only be available to production deployment steps and identities that require them.

---

# 21. Deployment Identity

Production deployment shall use a dedicated machine identity rather than a developer's personal credentials where practical.

---

# 22. CI Environment

Pull-request code from untrusted sources shall not automatically gain access to production secrets.

---

# 23. Database Migration Stage

Database migrations shall have a controlled pipeline stage.

High-risk migrations may require manual approval.

---

# 24. Migration Validation

CI should validate:

- Migration syntax
- migration sequence
- expected prior schema
- application compatibility

---

# 25. Destructive Migration Gate

Destructive schema migrations shall require explicit review.

---

# 26. Security Scans

Applicable pipeline scans include:

- SAST
- dependency vulnerability
- secret scan
- container scan
- infrastructure-as-code scan

---

# 27. Critical Security Findings

Known unresolved critical findings shall block production unless formally risk-accepted.

---

# 28. Contract Tests

Service and integration contract tests shall execute before deployment where applicable.

---

# 29. Integration Tests

Integration tests shall run against disposable or controlled infrastructure where practical.

---

# 30. E2E Gate

Critical E2E journeys should run before production promotion.

Not every test needs to execute on every small commit if runtime cost is high; staging/release pipelines may own broader suites.

---

# 31. Performance Tests

Performance regression checks should run for high-risk changes or release candidates where performance requirements exist.

---

# 32. Deployment Environments

Pipeline environment progression may include:

```text id="ci4"
DEV
→ Integration
→ QA
→ UAT
→ PROD
```

Actual environments depend on implementation maturity.

---

# 33. Deployment Approval

Production deployment may require approval based on:

- Risk
- service criticality
- deployment type
- institution policy

---

# 34. Separation of Duties

High-risk production environments may require separation between:

- Change author
- reviewer
- deploy approver

---

# 35. Automated Deployment

Normal deployments should be automated.

Manual SSH-based source-code deployment should not be the standard production mechanism.

---

# 36. Deployment Strategy

Services may use:

- Rolling
- blue/green
- canary

based on architecture.

---

# 37. Health Gates

Automated deployment should verify:

- Readiness
- expected replicas/instances
- dependency status where relevant

before declaring deployment successful.

---

# 38. Post-Deployment Smoke Tests

Production deployment should run controlled smoke tests.

Examples:

- Health
- authentication
- safe read operation
- basic critical route

---

# 39. Deployment Failure

The pipeline shall mark a release failed when deployment or required verification fails.

A failed deployment shall not appear successful merely because the deployment command returned.

---

# 40. Rollback

Services supporting safe rollback shall maintain:

- previous artifact
- configuration
- deployment procedure

---

# 41. Forward Recovery

When rollback is unsafe due to schema/data changes, the service shall use a documented forward-recovery plan.

---

# 42. Database Compatibility

Deployment pipelines shall coordinate application/database versions so rolling deployment does not introduce incompatible mixed versions.

---

# 43. Feature Flags

Feature flags may separate:

```text id="ci5"
Deployment
≠
Feature Release
```

This enables code to deploy before feature exposure where appropriate.

---

# 44. Feature Flag Safety

A disabled feature shall not accidentally process hidden production side effects.

---

# 45. Config Promotion

Configuration changes should use controlled promotion comparable to code changes.

---

# 46. Infrastructure as Code

Infrastructure changes shall normally flow through:

```text id="ci6"
Change
↓
Review
↓
Plan
↓
Approval
↓
Apply
```

---

# 47. Plan Review

Infrastructure pipelines should display planned changes before high-impact production application where tooling supports it.

---

# 48. Manual Pipeline Inputs

Manual production inputs shall be:

- Typed
- validated
- audited

Avoid arbitrary shell-command input fields.

---

# 49. Emergency Deployment

Emergency deployment may use an expedited path.

It shall still preserve:

- Identity
- artifact
- change
- deployment evidence
- post-deployment review

---

# 50. Release Metadata

Every production deployment shall record:

- Service
- artifact version
- commit
- deployer/pipeline
- start/end
- result
- environment

---

# 51. Deployment Events

Deployment events should be emitted to observability systems.

---

# 52. Release Notes

Release pipelines may generate notes from:

- PR metadata
- requirement IDs
- commits
- changelog

---

# 53. Pipeline Observability

Metrics should include:

- Pipeline success rate
- duration
- deployment success
- rollback rate
- test failure
- scan failure

---

# 54. Pipeline Logs

Pipeline logs shall avoid exposing secrets.

---

# 55. Pipeline Retention

Build and release evidence shall be retained according to engineering/audit policy.

---

# 56. Dependency Cache

CI may cache dependencies for performance.

Cache integrity shall not bypass lockfile or dependency-verification controls.

---

# 57. Build Isolation

Production builds should use clean or isolated environments to prevent contamination by a developer's workstation state.

---

# 58. Reproducible Local Commands

Where practical, developers should be able to run the same core:

- lint
- test
- build

commands locally as CI.

---

# 59. Release Freeze

Production pipelines may support release-freeze controls.

Emergency exceptions shall require authorization.

---

# 60. Branch Deployment

Arbitrary developer branches shall not automatically deploy to production.

---

# 61. Preview Environments

Temporary preview environments may be used for UI and service review.

They shall:

- Use non-production data
- use non-production credentials
- expire automatically where possible

---

# 62. Production Data Migration

Data migrations shall use controlled scripts/jobs with:

- progress
- restartability
- logging
- validation

---

# 63. Deployment Concurrency

Pipelines shall prevent unsafe simultaneous deployments of the same service/environment where ordering matters.

---

# 64. Pipeline Permissions

Users shall only be allowed to trigger or approve deployments appropriate to their role.

---

# 65. CI/CD Acceptance Criteria

CI/CD Standards are adopted when:

1. Required PR checks run automatically.
2. Builds are reproducible and immutable.
3. The same artifact is promoted between environments where practical.
4. Production secrets are isolated.
5. Security scans are integrated.
6. Migrations are controlled.
7. Production deployment is automated.
8. Release metadata is traceable to source.
9. Rollback or forward-recovery procedures exist.
10. Post-deployment validation occurs.
