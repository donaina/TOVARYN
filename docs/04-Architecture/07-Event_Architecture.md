---
id: BOS-ARCH-EVT-001
title: Event Architecture
version: 1.0.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-09-21
---

# TOVARYN Event Architecture

## 1. Purpose

This document defines how TOVARYN uses events to communicate material state changes across domains.

Event architecture supports:

- Loose coupling
- Asynchronous processing
- Integration
- Auditability
- Analytics
- Notifications
- Workflow triggers
- Search indexing
- Data-platform ingestion

Events are not intended to replace every synchronous API or to become a hidden business-workflow engine.

---

# 2. Event Principles

## EVT-PRN-001 — Domain Ownership

An event shall be published by the domain that owns the state change.

## EVT-PRN-002 — Fact, Not Command

A domain event normally describes something that has happened.

Example:

```text id="evtp1"
partner.activated
document.verified
workflow.approved
```

rather than:

```text id="evtp2"
pleaseActivatePartner
```

Commands and events shall remain conceptually distinct.

## EVT-PRN-003 — Stable Contracts

Published event schemas shall be governed and versioned.

## EVT-PRN-004 — Duplicate Tolerance

Consumers shall assume an event may be delivered more than once unless stronger delivery semantics are explicitly guaranteed.

## EVT-PRN-005 — Traceability

Events shall carry enough metadata to correlate them to the originating business operation.

## EVT-PRN-006 — No Hidden Authority

An event consumer shall not infer stronger business authority than the producing domain intended.

---

# 3. Event Types

TOVARYN may use several event classes.

## Domain Events

Represent business state changes.

Examples:

- Customer service request created
- Workflow approved
- Case closed
- Partner activated
- Document verified

## Integration Events

Represent cross-system events intended for wider consumption.

## Technical Events

Represent platform or infrastructure conditions.

Examples:

- Connector degraded
- Scheduled job failed
- Cache unavailable

## Audit Events

Represent security or control evidence.

Audit architecture may persist these differently from ordinary domain events.

---

# 4. High-Level Flow

```text id="evtflow1"
Domain Service
     ↓
Local State Change
     ↓
Event Publication
     ↓
Event Bus / Broker
     ├──→ Notification
     ├──→ Search Indexer
     ├──→ Data Platform
     ├──→ Reporting
     ├──→ Risk
     └──→ Other Domain Consumers
```

---

# 5. Event Envelope

Every governed event should include a standard envelope.

Example conceptual structure:

```yaml id="evtenv1"
event_id: "uuid"
event_type: "workflow.approved"
event_version: "1.0"
occurred_at: "2026-09-21T18:30:00Z"
producer: "workflow-service"
correlation_id: "..."
causation_id: "..."
tenant_id: "..."
institution_id: "..."
data:
  ...
```

Exact field naming belongs to Event Standards.

---

# 6. Event Identity

## BANKOS-EVT-101 — Event ID

Every published event shall have a unique event identifier.

---

## BANKOS-EVT-102 — Correlation

Where an event results from a broader operation, it shall preserve correlation context.

---

## BANKOS-EVT-103 — Causation

Where useful, an event may identify the event or request that caused it.

---

# 7. Event Naming

Event names should use stable domain-oriented naming.

Recommended conceptual pattern:

```text id="evtname1"
<domain>.<entity-or-capability>.<past-tense-action>
```

Examples:

```text id="evtname2"
workflow.instance.approved
case.record.closed
partner.application.activated
document.file.verified
```

Exact naming conventions shall be standardized globally.

---

# 8. Event Versioning

## BANKOS-EVT-110 — Schema Version

Published event contracts shall be versioned.

---

## BANKOS-EVT-111 — Compatibility

Additive compatible changes are preferred where practical.

Breaking changes should produce a new major schema version or a new event contract.

---

# 9. Schema Registry

TOVARYN should maintain a governed event schema registry.

The registry should provide:

- Event name
- Version
- Producer
- Schema
- Owner
- Example payload
- Compatibility status
- Consumers where known

---

# 10. Delivery Semantics

TOVARYN should assume at-least-once delivery for most asynchronous business events unless explicitly stated otherwise.

This means consumers must be prepared for duplicate delivery.

Exactly-once business effects shall be achieved through application-level idempotency rather than assumed from transport alone.

---

# 11. Ordering

Event order shall not be assumed globally.

Where ordering matters, architecture shall define:

- Partitioning key
- Aggregate key
- Sequence number
- Version number
- Conflict handling

---

# 12. Duplicate Handling

## BANKOS-EVT-120 — Deduplication

Consumers performing non-idempotent operations shall support duplicate detection.

Possible keys include:

- Event ID
- Business operation ID
- Aggregate version

---

# 13. Transactional Publication

## BANKOS-EVT-130 — State/Event Consistency

Where publication must remain consistent with local state changes, services should use a reliable mechanism such as the transactional outbox pattern.

---

# 14. Event Consumer State

Consumers may maintain an inbox or processed-event registry where required for safe deduplication.

---

# 15. Event Retention

Retention shall be defined per stream/topic based on:

- Replay needs
- Recovery
- Audit
- Analytics
- Storage cost
- Privacy

Event-bus retention is not a replacement for domain persistence or permanent audit storage.

---

# 16. Replay

## BANKOS-EVT-140 — Replay

Event replay may be used for:

- Rebuilding read models
- Re-indexing search
- Rebuilding analytical projections
- Recovery

Replay shall not automatically re-execute external financial side effects.

---

# 17. Business Side Effects

Consumers creating external side effects shall protect against replay.

Examples:

- Send money
- Issue card
- Send external webhook
- Generate customer notification

The consumer must define replay safety.

---

# 18. Event-Driven Notifications

A business event may trigger notification.

Example:

```text id="evtnot1"
document.expiring
      ↓
Notification Platform
      ↓
Email / SMS / In-App
```

Notification failure shall not mutate the original business event.

---

# 19. Event-Driven Search

Search indexing may consume domain events.

Example:

```text id="evtsearch1"
customer.updated
      ↓
Search Indexer
      ↓
Enterprise Search
```

The index remains derived state.

---

# 20. Event-Driven Analytics

The Enterprise Data Platform may consume events for near-real-time analytical ingestion.

Analytical consumers shall not interfere with critical business processing.

---

# 21. Event-Driven Risk

Risk services may consume operational events to generate alerts.

A risk alert generated from an event remains distinct from the original business fact.

---

# 22. Event-Driven Workflow

Workflow may consume events to advance waiting workflows.

The consumed event shall be correlated to the specific workflow instance or business context.

---

# 23. External Events

External systems may provide events through:

- Webhooks
- Message queues
- Streaming platforms
- File feeds

External events shall be normalized before broad internal consumption where practical.

---

# 24. Partner Events

BaaS partners may receive selected externalized TOVARYN events.

Partner event contracts shall:

- Be explicitly versioned
- Respect entitlement
- Avoid internal-only data
- Use secure delivery
- Preserve partner isolation

---

# 25. Sensitive Data in Events

Events shall minimize sensitive payloads.

An event should often carry identifiers rather than full customer records.

Consumers needing full details should retrieve them through authorized domain APIs.

---

# 26. Event Security

Event infrastructure shall enforce:

- Producer authentication
- Consumer authentication
- Topic/stream authorization
- Environment isolation
- Encryption where appropriate
- Administrative audit

---

# 27. Dead-Letter Handling

Consumer processing failures may move messages to a dead-letter queue after bounded retry.

DLQ handling shall support:

- Investigation
- Correction
- Replay
- Discard with authorization
- Audit

---

# 28. Poison Events

Malformed or repeatedly failing events shall not indefinitely block healthy event processing.

---

# 29. Event Monitoring

Metrics shall include:

- Publish rate
- Consumption rate
- Consumer lag
- Retry count
- DLQ count
- Processing latency
- Schema failures
- Duplicate detection

---

# 30. Event Backpressure

Consumers falling behind shall expose measurable lag.

The platform should support capacity scaling, throttling, or workload isolation as appropriate.

---

# 31. Event Ownership

Every event shall have:

- Domain owner
- Technical owner
- Schema owner
- Compatibility policy

---

# 32. Event Documentation

Each public internal event shall document:

- Meaning
- Trigger
- Producer
- Schema
- Version
- Ordering assumptions
- Idempotency considerations
- Sensitive fields
- Example

---

# 33. Event Acceptance Criteria

Event Architecture is acceptable when:

1. Events represent clear domain facts.
2. Event ownership is explicit.
3. Duplicate delivery is safely handled.
4. Schemas are versioned.
5. Sensitive payloads are minimized.
6. Replay cannot silently duplicate financial side effects.
7. Correlation information is preserved.
8. Consumer lag and DLQ are observable.
9. Partner events are isolated from internal-only events.
10. Event contracts are documented.
