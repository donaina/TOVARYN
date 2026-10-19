# TOVARYN Engineering Changelog

## v1.2.0-draft — 2026-10-19

Recorded the reviewed decisions from the B14b review and applied the one that
changed the contract (`docs/05-Engineering/06-Event_Engineering_Standards.md` §5,
§60).

Changed:

- The event envelope now includes **`aggregate_type` and `aggregate_id`** as a
  documented extension of §5. Reviewed and added because a consumer in another
  service receives only the envelope and could not otherwise order events for one
  entity (§37) or use an aggregate version as a deduplication key (§12). Both values
  already existed on the outbox row. Decided before first publication, so no version
  bump was required.

Added §60.6 "Reviewed decisions (2026-10-19)":

- `institution_id` **stays omitted** until an institution dimension is modelled.
  The platform models `tenant`; the LDM allows an institution to differ, so
  conflating them would assert something untrue.
- Aggregate identifiers **are** part of the envelope (above).
- The publisher's `leaseMs`, `maxAttempts` and `retryDelayMs` **stay
  caller-supplied**; no worker runtime exists, so a default would be arbitrary.

§60.5 was updated so gaps 1 and 2 read as decisions rather than open questions, and
the three remaining open items are listed explicitly.

## v1.1.0-draft — 2026-10-19

Recorded the first reference implementation of the event standards, without
changing any rule (`docs/05-Engineering/06-Event_Engineering_Standards.md` §60,
ticket B14b).

Added §60 "Implementation Notes (ticket B14b)": what exists, what enforces each
guarantee, how the publisher lease works, which inputs are caller-supplied policy,
and — as a numbered list — eight known gaps and deviations.

The two deviations that need a decision rather than a fix:

- `institution_id` (§5) is not emitted, because the platform has no institution
  dimension yet; it models `tenant`.
- Aggregate identifiers are not added to the envelope, because §5 does not list
  them and extending a published contract is not a unilateral change.

Nothing in §1–§59 was altered. §60 is explicitly subordinate to those sections and
adds no rules.

## v1.0.0-draft — 2026-09-24

Initial comprehensive TOVARYN engineering standards established.

### Engineering Principles

Added guidance covering:

- Financial safety
- Explicit state
- Domain ownership
- server-side enforcement
- configuration
- failure handling
- testing
- observability
- production ownership

### Coding Standards

Added standards for:

- Naming
- functions
- state
- money
- time
- IDs
- nullability
- error handling
- logging
- databases
- concurrency
- file handling
- code generation

### API Engineering

Added:

- REST conventions
- OpenAPI
- versioning
- status codes
- standard error envelopes
- pagination
- filtering
- idempotency
- authorization
- async APIs
- compatibility policy

### Service Development

Added:

- Layered service structure
- startup validation
- graceful shutdown
- health checks
- transactions
- remote calls
- workers
- queue handling
- caching
- service readiness checklist

### Database Engineering

Added:

- Schema ownership
- primary keys
- exact monetary representation
- indexing
- transactions
- concurrency
- migrations
- backup and restore
- tenant isolation
- human database access policy

### Event Engineering

Added:

- Event naming
- standard event envelope
- schema versioning
- transactional outbox
- idempotent consumers
- DLQ
- replay safety
- topic security
- event observability

### Security Engineering

Added:

- Authentication validation
- object authorization
- service identity
- secrets
- TLS
- input validation
- SSRF protection
- file-upload safety
- dependency security
- production access
- incident controls

### Testing

Added:

- Unit
- API
- integration
- contract
- event
- database
- workflow
- financial-operation
- idempotency
- resilience
- performance
- security
- AI testing
- release gates

### Observability

Added:

- Structured logs
- redaction
- correlation
- metrics
- queues
- workers
- integration metrics
- health
- traces
- SLI/SLO
- alerting
- runbooks

### Git & Branching

Added:

- Protected `main`
- short-lived branches
- branch naming
- commit conventions
- PR standards
- CODEOWNERS
- release tags
- hotfix rules

### CI/CD

Added:

- Pipeline-as-code
- required checks
- immutable artifacts
- build-once/promote
- security scanning
- environment isolation
- migrations
- deployment approval
- rollback/forward recovery
- production smoke tests

### Code Review

Added:

- Independent review
- specialist review
- architecture review
- authorization review
- financial safety review
- migration review
- review severity
- emergency review

### Dependency Management

Added:

- Version pinning
- lockfiles
- vulnerability scanning
- dependency ownership
- licensing
- package integrity
- base images
- shared-library guidance
- SBOM foundation

### Error Handling

Added:

- Error taxonomy
- stable codes
- provider normalization
- timeout semantics
- unknown outcomes
- retry decisions
- partial failures
- safe user-facing errors

### Configuration

Added:

- Typed configuration
- startup validation
- environment scope
- tenant scope
- precedence
- schema
- feature flags
- versioning
- promotion
- rollback
- secret references
- drift detection

---

## Key Engineering Constraints Established

1. Critical business rules are enforced server-side.
2. Financially ambiguous external outcomes are never blindly retried.
3. Remote calls require timeouts.
4. Retry behavior is bounded and classified.
5. Production artifacts are immutable and traceable.
6. Database migrations are version-controlled.
7. Events are schema-governed.
8. Authentication does not replace authorization.
9. Secrets are excluded from code, logs, and ordinary configuration.
10. Production services require logs, metrics, health, tests, and runbooks.
11. Critical changes require independent review.
12. Production deployment flows through automated pipelines.
13. Third-party dependencies remain actively governed.
14. Configuration is treated as production state.
15. Errors preserve actual business meaning.

---

## Next Documentation Stage

The next repository section is:

```text id="engchange1"
docs/
└── 06-API/
    ├── README.md
    ├── 01-API_Conventions.md
    ├── 02-Authentication_and_Authorization.md
    ├── 03-Error_Model.md
    ├── 04-Pagination_Filtering_and_Sorting.md
    ├── 05-Idempotency.md
    ├── 06-Async_Operations.md
    ├── 07-Webhooks.md
    ├── 08-API_Versioning_and_Deprecation.md
    ├── 09-OpenAPI_Governance.md
    ├── 10-Internal_API_Catalog.md
    ├── 11-Partner_API_Catalog.md
    └── CHANGELOG.md
```
