---
id: BOS-IMPL-ENV-001
title: Environment Strategy
version: 1.0.0
status: Draft
owner: Platform Engineering, DevOps & Security
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Environment Strategy

## 1. Purpose

This document defines how TOVARYN software and infrastructure should be separated across development, testing, pre-production, and production environments.

It covers:

- Environment purposes
- isolation
- configuration
- secrets
- data
- integrations
- deployment promotion
- access
- environment parity
- ephemeral environments

The exact infrastructure topology remains subject to the Deployment Architecture and relevant ADRs.

---

# 2. Core Principle

> Production is a separate trust boundary, not simply another configuration profile.

---

# 3. Conceptual Environment Model

A typical TOVARYN deployment may include:

```text id="env1"
Local
Development
Test / QA
Staging / Pre-Production
Production
```

Additional specialized environments may be introduced when justified.

---

# 4. Environment Count

TOVARYN does not mandate that every institution operate exactly five environments.

The minimum environment topology depends on:

- Risk
- organization size
- release process
- regulatory obligations
- infrastructure capability

Production separation remains mandatory as a security principle.

---

# 5. Local Development

Local environments exist for individual engineering work.

They may use:

- Local services
- containers
- simulators
- local databases
- shared development dependencies

depending on engineering tooling.

---

# 6. Local Data

Local development shall use:

- Synthetic data
- generated fixtures
- approved masked datasets

rather than uncontrolled production copies.

---

# 7. Local Secrets

Real production credentials shall not be required for normal local development.

---

# 8. External Integrations

Local environments should prefer:

- Simulator
- mock
- sandbox

for external systems.

---

# 9. Development Environment

The shared Development environment supports:

- Integrated development
- early service interaction
- feature validation
- shared dependency testing

---

# 10. Development Stability

Development may be less stable than staging or production.

It shall not be treated as a reliable customer-facing environment.

---

# 11. Test / QA

Test/QA supports structured:

- Functional testing
- integration testing
- regression
- exploratory testing

---

# 12. Test Data

QA datasets should cover:

- Typical records
- edge cases
- failures
- multi-tenant isolation
- high-volume scenarios

without requiring real production customer data.

---

# 13. Staging / Pre-Production

Staging should approximate production architecture closely enough to validate:

- Deployment
- configuration
- migrations
- integrations
- security controls
- observability
- operational procedures

---

# 14. Production-Like, Not Production

Staging should be structurally representative but does not necessarily require identical capacity.

---

# 15. Staging Integrations

Where possible, staging should use provider/CBA non-production environments.

If no external sandbox exists, the limitation shall be documented and compensated for with:

- Simulators
- controlled test windows
- contract testing
- production safeguards

---

# 16. Production

Production hosts live institutional workloads.

It requires the strongest controls for:

- Access
- data
- credentials
- deployment
- monitoring
- audit
- backup
- recovery

---

# 17. Environment Isolation

Production should be isolated from non-production across applicable:

- Compute
- network
- database
- cache
- broker
- object storage
- secrets
- identity
- observability access

according to approved architecture.

---

# 18. Separate Credentials

Production and non-production shall not share ordinary application credentials.

---

# 19. Database Isolation

Production databases shall not be used directly as development/test databases.

---

# 20. Cache Isolation

Cache keys and instances shall be environment-isolated.

A non-production service must never connect accidentally to production cache infrastructure.

---

# 21. Broker Isolation

Events from development/test shall not enter production topics/queues.

---

# 22. Object Storage Isolation

Non-production services shall not write into production document/object namespaces.

---

# 23. Search Isolation

Search indexes shall be environment-scoped.

---

# 24. Analytics Isolation

Non-production analytics shall not unintentionally query unrestricted production datasets.

---

# 25. AI Isolation

AI development/test environments shall not automatically gain access to production customer data.

---

# 26. Environment Identification

Every deployed application shall know its environment through trusted configuration.

---

# 27. User-Facing Environment Labels

Non-production user interfaces should clearly identify themselves.

Example:

```text id="env2"
DEVELOPMENT
TEST
STAGING
SANDBOX
```

---

# 28. Production Labeling

High-risk administrative/partner areas should explicitly identify production context.

---

# 29. Environment Colors

Visual differentiation may use semantic color, but environment identity shall not depend on color alone.

---

# 30. Configuration Model

Configuration should follow:

```text id="env3"
Application Defaults
+
Environment Configuration
+
Tenant Configuration
+
Secret References
```

where applicable.

---

# 31. Configuration Validation

Applications shall validate required configuration during startup or deployment.

Missing critical configuration should fail clearly rather than produce unpredictable runtime behavior.

---

# 32. Configuration Drift

Environment configuration should be version-controlled or otherwise centrally governed where possible.

---

# 33. Secrets Management

Each environment shall use appropriate secret separation.

Examples of secret classes:

- Database credentials
- API credentials
- signing keys
- encryption keys
- webhook secrets
- provider credentials

---

# 34. Production Secrets

Production secrets shall have stricter access than non-production secrets.

---

# 35. Secret Injection

Secrets should be injected at runtime/deployment using approved secret-management mechanisms.

---

# 36. Secret Rotation

Rotation processes should be testable in non-production before production use.

---

# 37. Key Separation

Encryption/signing keys should be separated between environments.

---

# 38. Identity Provider Environments

Identity configuration should prevent test identities or clients from authenticating directly into production unless explicitly authorized.

---

# 39. Service Identities

Each environment shall have separate service identities where practical.

---

# 40. Access Control

Environment access should follow least privilege.

Typical conceptual separation:

```text id="env4"
Developer
→ Local / Development

QA
→ Development / QA

Release / Platform
→ Staging

Restricted Operations
→ Production
```

Actual roles are organization-specific.

---

# 41. Production Developer Access

Developers should not receive permanent unrestricted production access merely because they maintain a service.

---

# 42. Break-Glass Access

Emergency production access should be:

- Explicit
- time-bound where supported
- strongly authenticated
- audited
- reviewed

---

# 43. Environment Promotion

Code should move through controlled promotion.

Conceptually:

```text id="env5"
Commit
→ Build
→ Test
→ Artifact
→ Development
→ QA
→ Staging
→ Production
```

The exact pipeline may vary.

---

# 44. Build Once

The preferred model is:

```text id="env6"
One Immutable Artifact
        ↓
Promoted Across Environments
```

rather than rebuilding separate binaries for each environment.

---

# 45. Environment Configuration

Environment differences should be external to the application artifact.

---

# 46. Artifact Identity

Every deployment should identify:

- Application/service
- version
- source revision
- build artifact

---

# 47. Database Migrations

Migrations should be validated progressively through lower environments before production.

---

# 48. Migration Parity

Staging should execute substantially the same migration path intended for production.

---

# 49. Production-Like Upgrade Testing

CI/staging should test upgrade from a representative previous schema version rather than only building an empty database.

---

# 50. Reference Data

Reference-data changes should move through controlled environments where practical.

---

# 51. Tenant Configuration

Tenant-specific production configuration shall not be automatically copied into non-production if it contains:

- Sensitive data
- real endpoints
- production credentials

---

# 52. External Endpoint Safety

Environment configuration shall prevent non-production TOVARYN from accidentally calling production external endpoints.

---

# 53. Allowlisting

Where feasible, network policy or provider configuration should reinforce environment endpoint separation.

---

# 54. CBA Environment

Production TOVARYN shall connect only to approved production CBA interfaces.

Non-production TOVARYN should use:

- CBA sandbox/test instance
- simulator

where available.

---

# 55. CBA Simulator

The simulator should support scenarios such as:

```text id="env7"
Success
Definitive Failure
Timeout
Slow Response
Duplicate Request
Malformed Response
Unknown Outcome
```

---

# 56. Payment Provider Environment

Sandbox and production payment credentials/endpoints shall remain separated.

---

# 57. Webhook Environment

Partner webhook subscriptions shall be environment-scoped.

A sandbox event shall not be delivered to a production subscription unless explicitly designed and authorized.

---

# 58. Email/SMS Safety

Non-production notification environments shall avoid sending messages to real customers accidentally.

Controls may include:

- Sink providers
- allowlisted recipients
- test prefixes
- disabled external delivery

---

# 59. Push Notifications

Non-production push credentials/app identifiers shall be isolated from production.

---

# 60. Test Payments

Non-production transaction flows shall not unintentionally create real financial movement.

---

# 61. Data Classification

Environment eligibility for data shall follow `BOS-DB-CLASS-001`.

---

# 62. Production Data in Non-Production

Production data shall not be copied into lower environments by default.

Any approved exception requires:

- Defined purpose
- authorization
- masking/minimization
- secure transfer
- retention controls
- deletion

---

# 63. Synthetic Data

TOVARYN should maintain reusable synthetic datasets representing:

- Customers
- accounts
- transactions
- cases
- approvals
- reconciliation records
- partners

---

# 64. Test Fixtures

Test fixtures should be deterministic where repeatability matters.

---

# 65. Seed Data

Seed data shall distinguish:

- Required platform reference data
- development fixtures
- tenant-specific data

---

# 66. Performance Environment

Large-scale performance testing may require a dedicated environment.

It should approximate:

- Production topology
- data distribution
- concurrency

without using unrestricted production data.

---

# 67. Security Testing Environment

Penetration/security testing may use a controlled environment designed to avoid impacting production.

---

# 68. Disaster Recovery Environment

DR infrastructure is part of production resilience, not ordinary non-production testing.

Its design belongs to deployment/resilience architecture and operations.

---

# 69. Sandbox

Partner sandbox is a product-facing environment and should not be confused with internal Development.

---

# 70. Partner Sandbox

Partner sandbox should provide:

- Stable test endpoints
- test credentials
- predictable test data
- safe simulated transactions

where applicable.

---

# 71. Sandbox Stability

Unlike internal development, partner sandbox should maintain reasonable compatibility and availability because external integrators depend on it.

---

# 72. Sandbox Data

Sandbox shall use synthetic/test data unless a specific approved model says otherwise.

---

# 73. Ephemeral Environments

TOVARYN may create temporary environments for:

- Pull requests
- feature testing
- demonstrations

where infrastructure permits.

---

# 74. Ephemeral Environment Benefits

They can improve:

- Review
- integration testing
- frontend validation

without destabilizing shared Development.

---

# 75. Ephemeral Environment Limits

Ephemeral environments should not receive:

- Production secrets
- unrestricted production data
- production provider access

---

# 76. Environment Lifecycle

Temporary environments shall expire automatically where possible.

---

# 77. Environment Naming

Use predictable names.

Conceptual:

```text id="env8"
local
dev
qa
staging
prod
sandbox
pr-1234
```

Exact naming conventions may vary.

---

# 78. Domain Names

Environment hostnames should make environment identity understandable.

Exact DNS patterns are deployment-specific.

---

# 79. Observability Separation

Logs, metrics, and traces should carry environment identity.

---

# 80. Production Telemetry Access

Production telemetry may contain sensitive metadata and shall have controlled access.

---

# 81. Alert Separation

Non-production alerts should not create the same operational escalation as production unless intentionally configured.

---

# 82. Production Monitoring

Production monitoring shall be continuous according to Operations standards.

---

# 83. Feature Flags

Feature flags shall support environment-specific state where required.

A feature enabled in Development shall not automatically become enabled in Production.

---

# 84. Release Validation

Before production promotion, staging should validate applicable:

- Deployment
- migrations
- health
- integration
- critical journeys
- observability

---

# 85. Production Smoke Test

Post-deployment smoke testing should use safe operations.

Financial smoke tests shall not create uncontrolled real transactions.

---

# 86. Environment Reset

Lower environments may support controlled reset/reseed.

Production shall not have equivalent destructive reset mechanisms.

---

# 87. Backup

Production backup requirements follow `BOS-DB-BACKUP-001`.

Lower-environment backup requirements may differ based on recovery value.

---

# 88. Environment Recovery

Development/QA may often be recreated.

Production requires formal recovery capability.

---

# 89. Infrastructure Parity

Prefer equivalent infrastructure patterns between staging and production where practical.

Avoid staging architectures so different that they cannot validate production deployment.

---

# 90. Capacity Difference

Staging may use lower capacity while retaining comparable architecture.

---

# 91. Configuration Comparison

Release tooling should make important configuration differences between staging and production reviewable without exposing secrets.

---

# 92. Environment Drift Detection

Where possible, infrastructure/configuration drift should be detected automatically.

---

# 93. Manual Changes

Manual production infrastructure/configuration changes should be minimized.

Emergency changes must be reconciled back into the managed source of truth.

---

# 94. Environment Audit

Production access and material configuration changes shall generate audit evidence.

---

# 95. Acceptance Criteria

Environment Strategy is acceptable when:

1. Production is a distinct trust boundary.
2. production and non-production data, credentials, and infrastructure are isolated.
3. immutable artifacts can be promoted across environments.
4. environment-specific configuration remains external to builds.
5. staging validates production deployment patterns.
6. production data is not casually copied to lower environments.
7. external integrations cannot accidentally cross environment boundaries.
8. partner sandbox remains distinct from internal Development.
9. production access is restricted and auditable.
10. environment identity is visible in telemetry and high-risk user interfaces.
