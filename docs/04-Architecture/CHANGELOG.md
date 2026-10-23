# TOVARYN Architecture Changelog

## v1.1.0-draft — 2026-10-23

Added proposed ADR-0013, the audit retention deletion boundary. It frames the
choice between row-level controlled deletion and time-partition drop, requires a
dedicated retention role and function ownership, proposes `recorded_at` as the
deletion clock, and records that no deletion is approved. D15 remains open and
the B12.2b design stays Draft.

## v1.0.0-draft — 2026-09-21

Initial comprehensive architecture specification set established.

### System Context

Added:

- TOVARYN system boundary
- External actors
- Core Banking Application relationship
- External systems
- Trust boundaries
- System-of-record ownership principles

### Logical Architecture

Added:

- Experience layer
- Business capability layer
- Shared services
- Integration and messaging
- Data and intelligence
- Platform/security/operations layers

### Service Architecture

Added:

- Service categories
- Domain ownership
- API ownership
- persistence ownership
- synchronous communication
- asynchronous communication
- idempotency
- service security
- service readiness standards

### Integration Architecture

Added:

- Enterprise Integration Hub boundaries
- Core Banking adapters
- canonical banking model
- capability mapping
- error normalization
- unknown-outcome handling
- retry and DLQ
- webhooks
- file integration

### Data Architecture

Added:

- Data ownership classifications
- persistence strategy
- analytical copies
- cache/search distinctions
- business dates
- monetary representation
- data lineage
- backup and recovery

### Security Architecture

Added:

- Authentication
- authorization
- service identity
- API security
- network security
- secrets
- encryption
- application security
- administrative access
- third-party security
- AI security

### Event Architecture

Added:

- Domain events
- event envelopes
- event naming
- versioning
- delivery semantics
- deduplication
- ordering
- replay
- event security

### Deployment Architecture

Added:

- Reference topology
- production isolation
- container and VM deployment support
- stateful infrastructure
- scaling
- production access
- backup
- disaster recovery

### Multi-Tenancy Architecture

Added:

- Tenant model
- isolation strategies
- tenant context
- tenant routing
- partner isolation
- tenant provisioning
- tenant migration
- noisy-neighbor protections
- mandatory future ADR for default isolation model

### Resilience Architecture

Added:

- Failure classification
- unknown financial outcomes
- timeout/retry rules
- idempotency
- circuit breakers
- queue resilience
- CBA failure handling
- degraded operation
- recovery objectives

### Observability Architecture

Added:

- Logs
- metrics
- traces
- OpenTelemetry guidance
- correlation
- service health
- SLI/SLO
- alerting
- dependency visibility
- telemetry security

### AI Architecture

Added:

- AI Gateway
- provider abstraction
- model routing
- RAG
- authorization-aware retrieval
- AI tool execution
- guardrails
- human-in-the-loop
- model evaluation
- AI audit
- provider failure isolation

### Architecture Governance

Added:

- Architecture documentation index
- Architecture Decision Record framework
- Initial ADR backlog
- Architecture review triggers
- Architecture exception principles

---

## Foundational Architectural Decisions Established

The current draft establishes the following architecture constraints:

1. The Core Banking Application remains authoritative for financial domains it owns.
2. TOVARYN remains vendor-neutral.
3. External system differences are isolated through adapters/connectors.
4. Business domains retain explicit ownership.
5. Shared databases must not erase logical data ownership.
6. Distributed financial operations cannot rely on blind retries.
7. Unknown outcomes are first-class operational states.
8. Search, cache, analytics, and AI stores remain derived state.
9. Security authorization is enforced server-side.
10. Service-to-service identity shall use managed machine identities.
11. Production and non-production shall be isolated.
12. Events shall use governed contracts.
13. Multi-tenancy shall be supported architecturally but the default isolation model requires an ADR before production.
14. Non-essential AI shall degrade independently from core banking operations.
15. Critical services shall be observable and recoverable.

---

## Decisions Still Requiring ADRs

Major decisions intentionally remain open, including:

- Default multi-tenancy isolation model
- Primary deployment platform
- Primary transactional database
- Event broker
- Cache/Redis strategy
- API gateway technology
- identity-provider strategy
- object storage
- search engine
- observability backend
- AI gateway/provider strategy

These are implementation decisions, not facts that should be invented at product-documentation level.

---

## Next Documentation Stage

The next major repository section is:

```text id="archchangelog1"
docs/
└── 05-Engineering/
```

The Engineering layer shall convert these architecture rules into enforceable implementation standards for APIs, services, code, databases, events, security, testing, observability, Git, CI/CD, dependencies, configuration, and error handling.
