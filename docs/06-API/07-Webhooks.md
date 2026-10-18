---
id: BOS-API-WEBHOOK-001
title: Webhooks
version: 1.0.0
status: Draft
owner: API Platform & Integration
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Webhooks

## 1. Purpose

This document defines TOVARYN webhook contracts for:

- Delivering events to BaaS partners
- Receiving callbacks from external providers
- Managing retries
- Signing
- Replay
- Delivery history
- Endpoint lifecycle

The objective is to provide secure, reliable asynchronous HTTP integration.

---

# 2. Webhook Types

TOVARYN recognizes two main webhook directions.

## Outbound Webhook

TOVARYN sends an event to a partner/external consumer.

## Inbound Webhook

TOVARYN receives a callback from a provider/external system.

These have different trust and operational models.

---

# 3. Outbound Architecture

```text id="wh1"
Domain Event
   ↓
Webhook Dispatcher
   ↓
Subscription / Entitlement
   ↓
Signed HTTP Delivery
   ↓
Partner Endpoint
   ↓
Delivery Result
```

---

# 4. Webhook Subscription

A webhook subscription should contain:

- ID
- partner/application
- endpoint
- subscribed event types
- environment
- signing configuration
- status

---

# 5. Subscription Status

Recommended states:

```text id="wh2"
ACTIVE
DISABLED
SUSPENDED
DELETED
```

---

# 6. Environment Separation

Sandbox subscriptions shall not receive production events.

---

# 7. Endpoint Security

Webhook endpoints shall require HTTPS in production unless an explicitly controlled private integration uses another secure transport.

---

# 8. Endpoint Validation

Before activation, TOVARYN may verify endpoint ownership/reachability.

Potential methods:

- Challenge request
- verification token
- signed test event

---

# 9. SSRF Protection

Configured webhook endpoints shall be validated to prevent TOVARYN from becoming an SSRF mechanism.

Controls may include:

- Approved schemes
- DNS validation
- internal-range blocking
- metadata-endpoint blocking
- egress controls

---

# 10. Event Delivery ID

Every delivery shall have a unique delivery identifier.

Example:

```text id="wh3"
delivery_id
```

---

# 11. Event ID

The webhook payload shall identify the underlying event separately from the delivery attempt.

Conceptually:

```text id="wh4"
event_id
delivery_id
```

One event may have several delivery attempts.

---

# 12. Standard Webhook Envelope

Conceptual payload:

```json id="wh5"
{
  "id": "evt_123",
  "type": "transfer.completed",
  "version": "1.0",
  "created_at": "2026-09-24T20:15:00Z",
  "data": {
    "transfer_id": "trf_123",
    "status": "COMPLETED"
  }
}
```

---

# 13. Event Naming

Externally exposed webhook event names shall use stable documented naming.

Internal event names do not have to be exposed directly if doing so would couple partners to internal architecture.

---

# 14. Versioning

Webhook payloads shall be versioned.

Breaking payload changes require controlled version evolution.

---

# 15. Minimal Payloads

Webhook payloads shall contain only information appropriate for the consumer.

Sensitive details should often be retrieved through authenticated APIs rather than embedded in the webhook.

---

# 16. Signing

Outbound production webhooks should be cryptographically signed.

---

# 17. Signature Inputs

Signature generation should cover applicable:

- Raw body
- timestamp
- delivery ID

to prevent payload tampering and replay.

---

# 18. Signature Headers

Conceptual headers:

```text id="wh6"
TOVARYN-Webhook-ID: del_123
TOVARYN-Webhook-Timestamp: 1758744900
TOVARYN-Webhook-Signature: v1=<signature>
```

Exact naming shall be finalized as part of public API contract.

---

# 19. Secret Rotation

Webhook signing secrets shall support rotation.

A controlled overlap period may allow consumers to verify using:

- Current secret
- previous secret

during rotation.

---

# 20. Secret Visibility

Signing secrets shall be displayed only according to approved credential lifecycle policy.

TOVARYN should not continuously reveal stored secret plaintext after creation.

---

# 21. Replay Protection

Consumers should verify the webhook timestamp and reject excessively old signed requests according to their configured tolerance.

---

# 22. Constant-Time Comparison

Signature verification implementations should use appropriate constant-time comparison mechanisms where supported.

---

# 23. Delivery Timeout

Outbound webhook delivery shall have a finite connection/request timeout.

---

# 24. Success Response

A webhook delivery is typically considered accepted when the receiver returns an approved `2xx` response.

The exact accepted status range shall be documented.

---

# 25. Redirects

Webhook delivery should not blindly follow arbitrary redirects.

Redirect policy shall be restrictive and documented.

---

# 26. Retryable Delivery

Temporary delivery failures may be retried.

Examples:

- Connection failure
- timeout
- selected `5xx`
- `429`

---

# 27. Non-Retryable Responses

Some failures may disable or stop retrying immediately according to policy.

Examples may include repeated:

- Invalid endpoint
- authentication/signature configuration error
- permanently removed destination

Exact response handling shall be documented.

---

# 28. Retry Schedule

Retries shall use bounded backoff.

Example conceptual schedule:

```text id="wh7"
Initial
→ 1 minute
→ 5 minutes
→ 30 minutes
→ 2 hours
→ later retry
```

Actual schedule shall be configurable and documented rather than assumed from this example.

---

# 29. Maximum Retry

Every delivery shall have a maximum retry policy or expiry.

Infinite retry is prohibited.

---

# 30. Delivery State

Recommended states:

```text id="wh8"
PENDING
DELIVERING
DELIVERED
RETRYING
FAILED
DISCARDED
```

---

# 31. Delivery History

Partners and support staff should be able to inspect applicable:

- Event
- endpoint
- attempts
- status
- response status
- timing

Sensitive payload details may be redacted.

---

# 32. Manual Replay

Authorized users or partner admins may replay eligible failed webhook deliveries.

---

# 33. Replay Identity

Replay shall preserve the original event identity while generating a new delivery attempt identity.

---

# 34. Replay Safety

The consumer shall deduplicate using event/delivery semantics appropriate to the contract.

TOVARYN shall not modify the business event merely because delivery is retried.

---

# 35. Automatic Disablement

Repeated endpoint failure may cause a subscription to become:

```text id="wh9"
DISABLED
```

to prevent unlimited unsuccessful traffic.

---

# 36. Disablement Notification

Where practical, TOVARYN should notify the partner through another configured channel when a production webhook endpoint is automatically disabled.

---

# 37. Rate Limits

Webhook dispatch shall protect TOVARYN and receiver capacity.

High event volumes may use:

- Controlled worker concurrency
- rate limiting
- batching only if contract supports it

---

# 38. Ordering

Webhook consumers shall not assume global delivery order.

If order matters for a resource, the payload may expose:

- Object version
- sequence
- occurred timestamp

---

# 39. Duplicate Delivery

Partners shall assume a webhook event may be delivered more than once.

Webhook consumers must be idempotent.

---

# 40. Exactly-Once Disclaimer

TOVARYN shall not claim exactly-once webhook delivery over ordinary HTTP.

Reliable behavior comes from:

- Stable event IDs
- retry
- deduplication
- replay

---

# 41. Partner Entitlement

A partner shall receive only event types it is entitled and subscribed to receive.

---

# 42. Tenant Isolation

Webhook subscriptions and deliveries shall remain tenant/partner isolated.

---

# 43. Event Subscription Changes

Changes to event subscriptions shall be audited.

---

# 44. Endpoint Changes

Production webhook endpoint changes may require:

- Reauthentication
- approval
- verification

depending on partner/security policy.

---

# 45. Inbound Webhooks

Inbound provider callbacks shall have a dedicated endpoint or routing boundary appropriate to the provider.

---

# 46. Inbound Authentication

Inbound callbacks shall validate provider authenticity.

Possible methods:

- Signature
- mTLS
- OAuth
- provider token
- network restriction as supplementary control

---

# 47. Inbound Schema Validation

Provider payloads shall be validated before processing.

Malformed input shall not reach domain execution unchecked.

---

# 48. Inbound Deduplication

Inbound callbacks shall use provider-supported identifiers such as:

- Event ID
- delivery ID
- transaction reference

to prevent duplicate side effects.

---

# 49. Inbound Acknowledgement

TOVARYN should acknowledge callbacks quickly once the payload has been:

- Authenticated
- validated
- durably accepted

Long business processing should normally happen asynchronously.

---

# 50. Inbound Processing Pattern

```text id="wh10"
Provider Callback
      ↓
Authenticate
      ↓
Validate
      ↓
Persist / Enqueue
      ↓
2xx Acknowledge
      ↓
Async Domain Processing
```

---

# 51. Inbound Failure

If the callback cannot be safely accepted, TOVARYN shall return an appropriate failure status so the provider's retry semantics can apply.

---

# 52. Provider Retry Awareness

Inbound callback handling shall understand the provider's documented retry behavior.

---

# 53. Correlation

Inbound callbacks should correlate with the original request using:

- TOVARYN reference
- provider reference
- transaction reference

---

# 54. Unknown External Events

Unknown or unsupported callback event types shall be handled explicitly.

They shall not silently trigger arbitrary default behavior.

---

# 55. Webhook Payload Logging

Full payload logging shall be avoided when payloads contain sensitive data.

Safe metadata should be logged instead.

---

# 56. Audit

Material webhook actions to audit include:

- Subscription creation
- endpoint change
- secret rotation
- disablement
- manual replay
- deletion

---

# 57. Observability

Metrics shall include:

- Events queued
- delivery success
- failure
- latency
- retry
- disabled subscriptions
- inbound authentication failures
- inbound duplicates

---

# 58. Partner Portal

BaaS Partner Portal should provide applicable:

- Webhook configuration
- secret rotation
- test event
- delivery history
- manual replay
- failure diagnostics

---

# 59. Test Event

Partners should be able to trigger controlled test events without creating real financial business effects.

---

# 60. OpenAPI / Contract Documentation

Webhook docs shall specify:

- Event type
- payload schema
- signature verification
- retry behavior
- duplicate behavior
- ordering assumptions
- example

---

# 61. Acceptance Criteria

Webhook architecture is acceptable when:

1. Production outbound events are authenticated/signed.
2. Delivery IDs and event IDs are distinct.
3. Retry is bounded.
4. Duplicate delivery is explicitly supported.
5. Manual replay is controlled and audited.
6. Tenant and partner isolation are enforced.
7. Webhook endpoints are protected against SSRF risk.
8. Inbound callbacks authenticate providers.
9. Inbound callbacks are deduplicated.
10. Delivery history and operational telemetry are available.
