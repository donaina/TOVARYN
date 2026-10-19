---
id: BOS-ENG-EVT-001
title: Event Engineering Standards
version: 1.2.0-draft
status: Draft
owner: Engineering & Architecture
category: Engineering
parent: TOVARYN Event Architecture
last_updated: 2026-10-19
---

# TOVARYN Event Engineering Standards

## 1. Purpose

This document defines implementation standards for publishing and consuming TOVARYN events.

It covers:

- Event naming
- Event envelopes
- Schemas
- Versioning
- Publishing
- Consumption
- Deduplication
- Retry
- DLQ
- Ordering
- Replay
- Security
- Testing
- Observability

---

# 2. Event Philosophy

An event represents a fact that has already occurred.

Preferred:

```text
workflow.instance.approved
partner.application.activated
case.record.closed
```

Avoid events that are disguised commands unless the messaging pattern explicitly defines a command.

---

# 3. Event Ownership

Every event shall have one authoritative producer domain.

Multiple services shall not independently publish the same business fact unless explicitly coordinated.

---

# 4. Naming Convention

Recommended format:

```text
<domain>.<entity>.<past-tense-action>
```

Examples:

```text
workflow.task.assigned
document.file.verified
partner.application.suspended
```

---

# 5. Event Envelope

All governed events shall use a standard envelope.

Recommended conceptual schema:

```json
{
  "event_id": "uuid",
  "event_type": "workflow.instance.approved",
  "event_version": "1.0",
  "occurred_at": "2026-09-24T14:00:00Z",
  "producer": "workflow-service",
  "correlation_id": "...",
  "causation_id": "...",
  "tenant_id": "...",
  "institution_id": "...",
  "aggregate_type": "operational_request",
  "aggregate_id": "uuid",
  "data": {}
}
```

`aggregate_type` and `aggregate_id` are a reviewed extension of this envelope
(2026-10-19, §60.6). They are included because a consumer in another service
receives only this object and cannot otherwise order events for one entity (§37) or
use an aggregate version as a deduplication key (§12). Both values already exist on
the outbox row.

`institution_id` remains part of the documented envelope but is not emitted yet:
the platform models `tenant`, and no institution dimension exists (§60.6).

---

# 6. Required Metadata

At minimum:

- `event_id`
- `event_type`
- `event_version`
- `occurred_at`
- `producer`

Correlation and tenant fields are required where applicable.

---

# 7. Event IDs

Event IDs shall be globally or operationally unique enough to support deduplication.

---

# 8. Occurred At

`occurred_at` shall represent when the business fact occurred, not merely when a broker received it.

---

# 9. Published At

A separate publication timestamp may be included if useful.

---

# 10. Correlation ID

Correlation shall connect the event to the originating operation or journey.

---

# 11. Causation ID

When one event or command directly caused another event, `causation_id` may capture that relationship.

---

# 12. Tenant Context

Tenant-aware events shall contain trusted tenant context.

Consumers shall not infer tenant ownership from payload business data alone.

---

# 13. Event Payload

Payloads shall contain the minimum information required by intended consumers.

Avoid publishing entire database records.

---

# 14. Sensitive Data

Events should prefer identifiers over full sensitive values.

Example:

Prefer:

```json
{
  "customer_id": "..."
}
```

over broadcasting full identity details.

---

# 15. Schema Definitions

Each event shall have a machine-readable schema where platform tooling supports it.

Potential representations:

- JSON Schema
- Avro
- Protobuf

The technology choice requires an ADR if it becomes platform-standard.

---

# 16. Schema Registry

Published schemas shall be registered centrally.

Metadata should include:

- Producer
- Owner
- version
- lifecycle
- documentation
- examples

---

# 17. Versioning

Breaking schema changes require a new major event version.

---

# 18. Compatible Changes

Potential compatible changes include adding optional fields.

Consumers shall be designed to tolerate unknown optional fields where the serialization technology allows it.

---

# 19. Breaking Changes

Examples:

- Removing field
- Renaming field
- Changing type
- Changing meaning
- Changing requiredness incompatibly

---

# 20. Consumer Independence

A producer shall not require every consumer to deploy simultaneously for normal compatible event evolution.

---

# 21. Publishing Reliability

Business-critical events shall not rely on:

```text
save database
then try publish
```

without handling the failure gap.

Use a reliable pattern such as transactional outbox where required.

---

# 22. Transactional Outbox

Conceptual structure:

```text
BEGIN TRANSACTION
  update domain state
  insert outbox event
COMMIT

outbox publisher
  ↓
broker
```

---

# 23. Outbox Records

Outbox entries should contain:

- Event ID
- event type
- payload
- created time
- publication status/attempt metadata

---

# 24. Outbox Cleanup

Successfully published outbox records shall be retained or archived only as long as required.

---

# 25. Consumer Delivery Semantics

Consumers shall assume at-least-once delivery unless the platform contract explicitly guarantees something else.

---

# 26. Idempotent Consumers

Consumers creating side effects shall prevent duplicate business effects.

Common approaches:

- Event ID registry
- Business key uniqueness
- Idempotent downstream API

---

# 27. Consumer Inbox

Where required, maintain a processed-event/inbox record.

Conceptual:

```text
consumer_name
event_id
processed_at
result
```

---

# 28. Acknowledge After Durability

A message shall be acknowledged only after required state changes are durable.

---

# 29. Retry

Consumer retry shall be bounded.

Retryable conditions may include:

- Temporary DB failure
- transient external dependency failure

---

# 30. Non-Retryable Failures

Examples:

- Invalid schema
- unsupported event version
- permanent validation failure

These should transition to controlled failure handling rather than infinite retry.

---

# 31. Backoff

Retries should use backoff appropriate to expected recovery characteristics.

---

# 32. DLQ

Messages exceeding retry limits shall move to a DLQ or equivalent failure store.

---

# 33. DLQ Metadata

DLQ records should retain:

- Original event
- Consumer
- failure
- attempt count
- first failure
- latest failure

---

# 34. DLQ Replay

Replay shall require:

- Resolution of failure cause
- authorization where high-impact
- idempotency validation
- audit

---

# 35. Replay Safety

Replaying historical events for projections shall not unintentionally:

- Send notifications again
- trigger payments
- create duplicate cases
- call external providers again

Consumers shall distinguish rebuild/replay mode where necessary.

---

# 36. Ordering

Consumers shall not assume global order.

---

# 37. Aggregate Ordering

Where order matters for one entity, use an appropriate partition/ordering key.

Example:

```text
customer_id
workflow_instance_id
account_reference
```

depending on domain.

---

# 38. Sequence Numbers

Events for versioned aggregates may include an aggregate version.

Consumers can detect gaps or stale events.

---

# 39. Out-of-Order Events

Consumers shall define what happens when an older event arrives after a newer event.

Possible responses:

- Ignore
- reconcile
- buffer
- rebuild from source

---

# 40. Topic Strategy

Topics/streams shall map to clear ownership and operational boundaries.

Avoid one global topic containing all TOVARYN events without a strong reason.

---

# 41. Topic Naming

Recommended conceptual style:

```text
tovaryn.<domain>.<event-family>.v1
```

Exact naming shall be standardized with the selected broker.

---

# 42. Retention

Topic retention shall reflect:

- Replay needs
- recovery
- cost
- privacy

---

# 43. Event Broker Security

Broker access shall require:

- Authentication
- authorization
- network restriction
- environment separation

---

# 44. Producer Permissions

A service shall only publish to event families it owns or is explicitly authorized to publish.

---

# 45. Consumer Permissions

Consumers shall only subscribe to required topics.

---

# 46. Encryption

Broker connections shall use approved encrypted transport where required.

---

# 47. Event Documentation

Every event contract shall document:

- Purpose
- trigger
- producer
- schema
- examples
- consumers where known
- ordering assumption
- replay behavior
- sensitive fields

---

# 48. Contract Testing

Producer tests shall validate generated events against the registered schema.

Consumer tests shall validate expected event versions.

---

# 49. Event Integration Tests

Tests should cover:

- Normal event
- duplicate event
- malformed event
- unsupported version
- retryable failure
- DLQ transition
- replay

---

# 50. Observability

Producer metrics should include:

- Publish count
- publish failure
- outbox backlog

Consumer metrics should include:

- Consume rate
- processing latency
- failure rate
- retry
- lag
- DLQ

---

# 51. Correlation Logging

Consumer logs shall include:

- `event_id`
- `event_type`
- `correlation_id`
- consumer identity

where available.

---

# 52. Poison Payload Protection

Consumers shall validate schema before expensive or dangerous processing.

---

# 53. Large Payloads

Large documents or files shall not be embedded directly in events.

Publish a secure reference instead.

---

# 54. Event-Driven Workflow

Event consumers triggering workflows shall use stable correlation keys to prevent duplicate workflow creation.

---

# 55. Event-Driven Notifications

Notification consumers shall deduplicate events where duplicate messaging would create poor or unsafe customer experience.

---

# 56. Event-Driven Search

Search index consumers may support replay/rebuild independently from the producer.

---

# 57. Event-Driven Analytics

Analytics consumers shall be isolated so analytical failure does not slow critical domain event publication.

---

# 58. Event Deprecation

Before retiring an event:

1. Identify consumers.
2. provide replacement.
3. communicate migration.
4. verify no active consumers remain.
5. retire publisher.

---

# 59. Event Acceptance Criteria

Event Engineering Standards are adopted when:

1. Events have clear producers.
2. Names and envelopes are standardized.
3. schemas are versioned.
4. critical publishing uses reliable state/event consistency.
5. consumers tolerate duplicates.
6. retries are bounded.
7. DLQs are operationally managed.
8. replay is safe.
9. event access is permission-controlled.
10. producer and consumer telemetry exists.

---

# 60. Implementation Notes (ticket B14b)

This section records what the first reference implementation of the above actually
does, and — more importantly — where it is incomplete. It adds no rules; where it
and a numbered section above disagree, that section wins and the implementation is
wrong.

## 60.1 What exists

| Concern | Section | Where |
|---|---|---|
| Transactional outbox write | §21, §22 | `db/migrations/0005_outbox_envelope_and_inbox.sql`, `apps/api/src/persistence/outbox-store.ts` |
| Envelope assembly and event naming | §4, §5, §6, §8 | `apps/api/src/domain/outbox.ts` |
| Publisher: claim, lease, retry, DLQ | §23, §29–§33 | `apps/api/src/persistence/outbox-publisher.ts` |
| Consumer inbox | §26, §27 | `apps/api/src/persistence/consumer-inbox.ts` |

## 60.2 The guarantees, and what enforces them

- **§22 state/event consistency** is a transaction, not a convention.
  `enqueueEvent()` takes the caller's `PoolClient` rather than a `Pool`, so the
  event and the state change commit together or not at all.
- **§25 at-least-once** falls out of the ordering of side effects: the publisher
  delivers first and records the outcome second. Recording first would turn a
  worker crash into a *lost* event instead of a *duplicated* one.
- **§26 duplicate tolerance** is the consumer's inbox, keyed on
  `(consumer, event_id)`. The inbox row and the consumer's effect commit together,
  so a failed handler leaves no record and the redelivery processes normally.
- **§29/§32 bounded retry** is `maxAttempts`, shared by every failure path
  including an abandoned lease. Without that, an event that reliably kills its
  worker would retry for ever, which is §28's poison event.
- **§30 non-retryable failure** is a dispatcher reporting `retryable: false`; the
  event goes straight to `FAILED` regardless of remaining attempts.
- **§33 failure metadata** is `last_error`, `first_failed_at` and `last_failed_at`
  on the row. `status = 'FAILED'` is the "DLQ or equivalent failure store" of §32.

## 60.3 The lease

A claim is a temporary right to publish, not a fact. `leaseMs` bounds it, and a
worker that dies leaves `claimed_by`/`claimed_at` behind; the next claim pass past
the lease recovers the row. Consequences worth stating plainly:

- The lease is exclusive at the boundary: a row claimed at `t` is recoverable
  strictly after `t + leaseMs`, so `leaseMs` is a minimum, not a target.
- An abandoned lease counts as a failed attempt and is subject to `maxAttempts`.
- A worker whose lease is taken over cannot record an outcome for it. Both
  `markPublished` and `markFailed` are guarded by `claimed_by`, and a lost claim is
  reported as `superseded` rather than being counted as delivered.
- `leaseMs` must comfortably exceed a normal dispatch, or healthy work is
  duplicated. Choosing it is an operational decision and is not yet agreed.

## 60.4 Policy inputs with no institutional default

These are supplied by the caller because the standards fix no value and this
document does not invent one:

- `leaseMs`
- `maxAttempts`
- `retryDelayMs` — §31 ties the shape of the backoff to "expected recovery
  characteristics". `exponentialBackoff()` is an offered starting policy, not a
  contract; tests supply their own.

**Reviewed 2026-10-19: they stay caller-supplied.** No transport or worker runtime
exists yet, so any default would be arbitrary. The ticket that wires the publisher
into a worker must choose the values against operational evidence and record them;
this is not a decision that can be made from the standards alone.

## 60.5 Known gaps and deviations

1. **`institution_id` is not emitted.** §5 lists it in the envelope. The platform
   models `tenant`, and the LDM treats an institution as a possible regulated
   entity *under* a tenant, which no table represents yet. **Reviewed 2026-10-19:
   omit until modelled**, then add it as a compatible additive change. Emitting the
   tenant id under an institution name would assert something the LDM denies.
2. **Aggregate identifiers are now in the envelope.** §5 did not include them, so
   they were not added unilaterally: **reviewed and approved 2026-10-19** for the
   §37/§12 reasons given in §5. Nothing had been published to a broker, so this
   needed no version bump.
3. **No broker, and therefore no real publication yet.** The publisher is driven by
   an injected dispatcher and has been exercised against PostgreSQL only. No event
   has been published to a real broker.
4. **No replay path.** §34 replay, §35 replay safety and the DLQ operator
   operations of §32 (investigate, correct, replay, discard with authorization) are
   not implemented. `status = 'FAILED'` is where an operator would start, but there
   is no tooling.
5. **No retention or cleanup.** §24 covers purging published outbox rows; nothing
   does it yet, and the inbox has no counterpart guidance at all.
6. **No producer or consumer telemetry.** §29 and §50 list publish rate, retry
   count, DLQ count and outbox backlog as metrics. None are emitted; that is B28.
7. **The inbox key is global, not tenant-scoped.** `(consumer, event_id)` means an
   event id is unique platform-wide, which holds while event ids are UUIDs. A
   producer emitting guessable or reused ids would make two tenants collide, so
   this is safe only because of §7's uniqueness requirement, not by construction.
8. **Legacy rows carry inferred metadata.** 0005 backfills `event_version = '1.0'`
   and `occurred_at = created_at` for pre-existing rows, and `producer = 'unknown'`
   where nothing can be known. The defaults are then dropped so new writes cannot
   rely on them.

## 60.6 Reviewed decisions (2026-10-19)

Three questions left open in §60.4/§60.5 were reviewed and answered:

| # | Question | Decision |
|---|---|---|
| Q1 | Is `institution_id` emitted? | **Not yet.** Omit until an institution dimension is modelled, then add it additively. Conflating it with `tenant_id` would be wrong, and modelling institutions is a product/regulatory decision rather than an engineering one. |
| Q2 | Are aggregate identifiers part of the envelope? | **Yes.** `aggregate_type` and `aggregate_id` are added as a documented extension of §5, for ordering (§37) and aggregate-version deduplication (§12). Decided before first publication, so it required no version bump. |
| Q3 | Do the publisher's policy values get defaults? | **No.** `leaseMs`, `maxAttempts` and `retryDelayMs` stay caller-supplied until a worker exists and operational evidence is available. |

Still open, and not implied to be solved by the above:

1. Whether an institution dimension is needed at all, and under which tenant model.
2. The publisher's actual policy values, when the worker is wired.
3. Replay, retention and telemetry (§60.5 items 4–6).
