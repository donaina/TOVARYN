---
id: BOS-API-NOTIFICATION-001
title: Notification API
version: 1.3.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-10-21
---

# TOVARYN Notification API

## 1. Purpose

This document defines the notification contract delivered by tickets B27a,
B27b.1 and B28a. It implements the reference-sandbox parts of
`docs/03-Modules/Notification_Platform_PRD.md`:

- **BANKOS-NOT-101/102** — modules submit a notification intent; every
  notification has its own identity.
- **BANKOS-NOT-120/121/122** — templates are governed, versioned and validated.
- **BANKOS-NOT-130/131** — variables are resolved from approved data; a missing
  variable never produces malformed content.
- **BANKOS-NOT-170/171** — delivery state is explicit; provider acceptance is not
  recipient delivery.
- **BANKOS-NOT-180/181/182** — retries are bounded and permanent failures are
  distinguishable.

The API is a **sandbox contract**. Decision register **D16** (production
channels, consent, provisional wording, provider) is still open, so the only
transport enabled is a deterministic local email adapter and the only accepted
recipients are synthetic addresses under `example.test`.

---

## 2. Scope

Implemented by B27a, B27b.1 and B28a:

- submit a notification intent (`POST`);
- read one notification with its immutable delivery attempts and latest receipt
  (`GET`);
- governed, seeded, versioned templates;
- the notification request, its `notification.request.created` outbox event and
  its audit event in one transaction;
- bounded retries through the existing outbox publisher;
- a provider seam and a deterministic sandbox email adapter;
- a staff-only path for provisional/unknown outcomes;
- an internal receipt seam proving acceptance is not delivery;
- the deployable worker process loop, strict policy configuration and graceful
  shutdown (B27b.1);
- a read-only backlog/failure status snapshot with optional threshold exits
  (B28a).

Deliberately absent, with the reason:

| Absent | Reason |
| --- | --- |
| Business-event wiring (request approved/rejected, operation succeeded/failed/unknown) | **B27b.2**, still blocked. B13c now emits request workflow audit/outbox events, and B04a specifies the request command/queue contract, but no HTTP command route is mounted, there is no operation lifecycle, and recipient/consent policy is **D16**. None of those facts is invented here. |
| Template administration | B27a seeds governed reference templates by migration. Runtime authoring needs a separate governed contract. |
| Preferences, opt-out and mandatory-notification policy | **D16** owns consent and eligibility. B27a must not invent a preference model. |
| In-app, SMS, push, bulk, localization and provider failover | **D16** and later slices. BANKOS-NOT-110 permits them; B27a does not claim them. |
| Real SMTP/SMS/API provider and provider callbacks | **D16**. A real adapter is a provider-boundary change, not a dispatcher change. |
| Public receipt webhook | **D16** must settle callback authentication and replay rules. `recordReceipt` is an internal test seam only. |
| Notification history listing and search | No bounded query has been approved yet. A caller can read a notification by id. |
| Retention and deletion | **D15**. No duration is invented; idempotency records and notification history are retained. |
| Scheduled delivery | BANKOS-NOT-240 is deferred. `scheduled_at` exists in the table but the API rejects it. |
| Cancel endpoint | `CANCELLED` is in the vocabulary and state machine, but no command is exposed in B27a. |
| Metrics endpoint, dashboards, alert routing, worker-liveness storage, auth-denial/unknown-outcome signals and Fineract health | **B28b**, blocked on B17/B26 and a CBA health source. B28a is a one-shot read-only snapshot, not those systems. |

---

## 3. Reviewed decisions (2026-10-20)

1. **Split B27a/B27b.** B27a is the notification core; B27b owns the deployable
   worker loop, business-event triggers and the known-vs-provisional timing.
2. **Email sandbox first.** The adapter is deterministic, has no network client
   and no credentials, and accepts only `@example.test`.
3. **No customer contact for a provisional outcome.** A `PROVISIONAL` request
   must target `STAFF`. The staff message tells the operator to resolve the
   outcome by enquiry before contacting the customer. A definitive customer
   message is only for a `KNOWN` outcome.
4. **Seeded templates.** The five reference templates are inserted by migration
   and versioned. There is no runtime template editor in B27a.
5. **Split B27b again.** B27b.1 is the deployable worker loop. B27b.2 is the
   business-event wiring and remains blocked on producers, recipient/consent
   policy (**D16**) and the operation lifecycle. B27b.1 does not manufacture
   those facts to make a trigger test pass.

Implementation decisions recorded for institutional review:

- **One primary resource.** The notification is the aggregate; delivery attempts
  and receipts are its append-only history.
- **Version pinning.** A request stores the exact `template_version_id` it
  rendered. Publishing a new version cannot change an existing request.
- **No second content store.** The request stores the variables but not the
  rendered subject/body. The dispatcher re-renders from the pinned version.
- **Masked recipient only.** The raw recipient is stored for the provider but is
  masked in every API response. It never appears in an event or audit metadata.
- **Acceptance and delivery are separate rows.** `notification_delivery` records
  what the provider accepted or refused; `notification_receipt` records what the
  provider later said reached the recipient.

---

## 4. Authorization

Deny by default (`docs/06-API/02` §2, §17–§22). Every route requires a bearer
token, a tenant match and one capability:

| Operation | Capability |
| --- | --- |
| submit a notification | `notification.send` |
| read a notification | `notification.view` |
| list notifications | `notification.view` |

Provisional role grants (subject to the institutional role-matrix review):

| Role | `notification.send` | `notification.view` |
| --- | --- | --- |
| `staff.operations_officer` | yes | yes |
| `staff.operations_manager` | yes | yes |
| `staff.compliance_officer` | no | yes |
| `staff.platform_administrator` | all permissions | all permissions |

A compliance officer can inspect delivery evidence without gaining the ability
to contact a customer. The store re-checks `notification.send` and the tenant, so
a future worker or internal caller cannot bypass the boundary. A subject with no
`staff_user` row in the tenant cannot create a notification (`unknown_actor`).

---

## 5. Request shape

`POST /api/v1/tenants/{tenantId}/notifications` requires an
`Idempotency-Key`.

```json
{
  "template_key": "request.decision.approved",
  "channel": "EMAIL",
  "audience": "CUSTOMER",
  "outcome_basis": "KNOWN",
  "locale": "en",
  "recipient_reference": "synthetic.customer@example.test",
  "variables": {
    "request_reference": "REQ-1001",
    "customer_reference": "CUST-1001"
  },
  "business_reference_type": "OPERATIONAL_REQUEST",
  "business_reference_id": "33333333-3333-3333-3333-333333333333",
  "priority": "NORMAL",
  "expires_at": null
}
```

- `template_key` must name a published template for the supplied channel,
  audience, outcome basis and locale.
- `channel` is `EMAIL` in B27a.
- `audience` is `CUSTOMER` or `STAFF`.
- `outcome_basis` is `KNOWN` or `PROVISIONAL`. A `CUSTOMER` + `PROVISIONAL`
  combination is refused.
- `locale` defaults to `en`; a missing locale does not silently fall back to
  another language (BANKOS-NOT-261 is deferred).
- `recipient_reference` is 3–254 characters. In B27a it must match the synthetic
  `.test` policy; a non-sandbox address is refused before any write.
- `variables` must be exactly the names the pinned template declares. Missing,
  unknown, non-string, over-long or control-character values are refused; no
  placeholder is ever left blank.
- `business_reference_type` is a TOVARYN-owned uppercase code such as
  `OPERATIONAL_REQUEST`; `business_reference_id` is a UUID.
- `priority` is `LOW`, `NORMAL` or `HIGH`.
- `expires_at` must be in the future when supplied. Omit or send `null` for no
  deadline. A notification past its deadline becomes `EXPIRED` without a provider
  attempt.
- The **correlation id is server-derived** from `x-correlation-id` (or a generated
  one). A body field named `correlation_id` is rejected as unknown. The caller
  cannot spoof it.
- `scheduled_at` is not accepted in B27a.

Unknown body fields are rejected rather than ignored.

---

## 6. Response shape

```json
{
  "id": "66666666-0000-0000-0000-000000000006",
  "tenant_id": "11111111-1111-1111-1111-111111111111",
  "channel": "EMAIL",
  "audience": "CUSTOMER",
  "outcome_basis": "KNOWN",
  "recipient_masked": "s***@example.test",
  "template_key": "request.decision.approved",
  "template_version": 1,
  "status": "QUEUED",
  "priority": "NORMAL",
  "business_reference": {
    "type": "OPERATIONAL_REQUEST",
    "id": "33333333-3333-3333-3333-333333333333"
  },
  "expires_at": null,
  "attempt_count": 0,
  "last_error": null,
  "correlation_id": "corr-notification-1",
  "created_by_subject": "user:staff-1",
  "created_at": "2026-10-21T10:00:00.000Z",
  "updated_at": "2026-10-21T10:00:00.000Z",
  "accepted_at": null,
  "delivered_at": null,
  "failed_at": null,
  "expired_at": null,
  "cancelled_at": null,
  "deliveries": [],
  "receipt": null
}
```

The response **never** contains `recipient_reference`, `variables`, the rendered
subject or the rendered body. The raw recipient is needed by the provider; it is
not needed by a reader, and returning it would turn a notification query into a
contact-data query.

`deliveries` is oldest attempt first. Each entry has `attempt`, `provider`,
`status` (`ACCEPTED`/`FAILED`), an optional `provider_reference`, an optional
error, and the attempt timestamps. `receipt` is the latest provider statement, or
`null`.

### 6.1 Seeded templates

| `template_key` | Audience | Outcome | Variables |
| --- | --- | --- | --- |
| `request.decision.approved` | `CUSTOMER` | `KNOWN` | `request_reference`, `customer_reference` |
| `request.decision.rejected` | `CUSTOMER` | `KNOWN` | `request_reference`, `customer_reference` |
| `operation.result.succeeded` | `CUSTOMER` | `KNOWN` | `operation_reference`, `customer_reference` |
| `operation.result.failed` | `CUSTOMER` | `KNOWN` | `operation_reference`, `customer_reference` |
| `operation.result.unknown` | `STAFF` | `PROVISIONAL` | `operation_reference`, `customer_reference` |

The wording is reference content, not institution-approved copy. No amount,
balance, phone number, credential or free-form narrative is a template variable.
A production template set needs **D16**.

### List

`GET /api/v1/tenants/{tenantId}/notifications?status=&business_reference_id=&limit=&cursor=`
returns `{data, page}`, newest first, with the same body as above for each item.
`limit` is 1–200, 50 when omitted. The staff screen reads this list and cannot
send; recipient and consent policy stays with D16.

---

## 7. Delivery state

```text
QUEUED ──► SENDING ──► PROVIDER_ACCEPTED ──► DELIVERED
   │           │                 │
   │           ├──► QUEUED       └──► FAILED (receipt)
   │           ├──► FAILED
   │           └──► EXPIRED
   ├──► EXPIRED
   └──► CANCELLED
```

- `QUEUED` is the creation state. The durable outbox event is the queue.
- `SENDING` is set before the provider call. A stale `SENDING` row is returned to
  `QUEUED` only after the configured stale interval, which must be at least the
  outbox lease.
- `PROVIDER_ACCEPTED` means the provider took responsibility for the message.
  **It is not delivery.** It is deliberately not terminal; a receipt can still
  arrive.
- `DELIVERED` requires a `DELIVERED` receipt.
- `FAILED` is terminal for the attempt chain. A later correction is a new
  notification, not a mutation of history.
- `EXPIRED` is terminal and is decided before a provider attempt.
- `CANCELLED` is defined but no cancel command exists in B27a.

The dispatcher is at-least-once. A crash after provider acceptance and before the
state update can produce a duplicate provider call. The notification id is the
stable provider idempotency key, and the history records one row per completed
attempt number; it does not claim that the provider received exactly one call.
Exactly-once delivery is not claimed.

---

## 8. Retry policy

Retries reuse the outbox publisher (`docs/06-API/06-Async_Operations.md`):

- each claim is one attempt, numbered from 1;
- a retryable provider failure returns the notification to `QUEUED` and the outbox
  schedules the next attempt;
- a permanent failure, or the final permitted attempt, sets `FAILED`;
- the interruptible provider call is outside a database transaction;
- the state update is conditional, so a lease takeover cannot overwrite a newer
  outcome.

The sandbox provider is deterministic and does not simulate transient failures.
The retry, permanent-failure and attempt-bound paths are proven with a scripted
provider in the database tests.

### 8.1 Worker process (B27b.1)

The dispatcher runs in a separate process, never inside the API listener:

```bash
npm run build
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run start:notification-worker
```

For local development, `npm run dev:notification-worker` uses the TypeScript
source. The process binds no port and exposes no public endpoint.

| Variable | Default | Bound / rule |
| --- | --- | --- |
| `DATABASE_URL` | required | `postgres://` or `postgresql://` |
| `NOTIFICATION_WORKER_ID` | `notification-<host>-<pid>` | 1–128 safe characters |
| `NOTIFICATION_WORKER_POLL_MS` | `5000` | 100–300000 |
| `NOTIFICATION_WORKER_BATCH` | `50` | 1–200 |
| `NOTIFICATION_WORKER_LEASE_MS` | `30000` | 1000–3600000 |
| `NOTIFICATION_WORKER_MAX_ATTEMPTS` | `5` | 1–20 |
| `NOTIFICATION_WORKER_STALE_SENDING_MS` | `300000` | ≥ lease, ≤ 3600000 |
| `NOTIFICATION_WORKER_RETRY_BASE_MS` | `1000` | 100–600000 |
| `NOTIFICATION_WORKER_RETRY_FACTOR` | `2` | 1–10 |
| `NOTIFICATION_WORKER_RETRY_MAX_MS` | `60000` | ≥ base, ≤ 3600000 |
| `NOTIFICATION_WORKER_DB_POOL_MAX` | `4` | 1–20 |
| `NOTIFICATION_WORKER_ONCE` | `false` | one controlled batch, then exit |

Behaviour:

- Configuration is validated before a pool is created. An invalid value refuses
  to start rather than running with an unintended retry or lease policy.
- Ticks never overlap. A second caller during a batch receives the same
  in-flight result; it does not start a second provider attempt.
- Only batches that claimed or recovered an event are logged. Failure logs carry
  the worker id, timestamp, duration, error name and a bounded driver code, never
  the error message, recipient, variables, template body or connection string.
- `SIGINT`/`SIGTERM` stop scheduling, wait for the in-flight batch to record its
  outcome, then close the pool. A signal does not forcibly abandon a provider
  call that may already have been accepted.
- `NOTIFICATION_WORKER_ONCE=true` runs one tick and exits. A failed tick exits
  non-zero, so a smoke test cannot look successful when the batch could not run.
  It is a smoke-test aid, not a scheduling mode.
- The loop claims only `notification.request.created`; an unrelated business
  event remains `PENDING` for its own consumer.
- At-least-once remains the guarantee. A crash after provider acceptance and
  before the state update can duplicate the provider call.
- A separate read-only status command (§8.2) reports backlog and failures without
  requiring the worker process to be reachable.

**Not wired:** B13c now emits audit/outbox events from the durable request
workflow, and B04a specifies the request command/queue contract, but there is
still no mounted HTTP command route and B27b.2 has not wired a consumer.
Operation outcomes still have no producer (B15), and the recipient/consent path
is **D16**. The worker loop does not inspect `operational_request` or `operation`
and does not infer a recipient.

### 8.2 Worker status snapshot (B28a)

The worker has a read-only status command for backlog and failure triage:

```bash
npm run build
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run notification-worker:status -- --json
```

It opens a `REPEATABLE READ READ ONLY` transaction, selects counts and ages only,
writes nothing and binds no port. It is not a metrics endpoint or a dashboard.

The snapshot reports:

- `notification.request.created` outbox counts by `PENDING`, `CLAIMED`,
  `PUBLISHED` and `FAILED`, plus the oldest pending/claimed age (pending age is
  measured from `created_at`, claimed age from `claimed_at`);
- notification request counts by status and the retrying count
  (`QUEUED` with `attempt_count > 0`);
- `SENDING` requests older than the stale threshold;
- accepted/failed delivery attempts and delivered/failed receipts in a bounded
  recent window;
- failed outbox events in the same window.

Optional thresholds produce exit code `1`:

```bash
npm run notification-worker:status -- \
  --fail-if-pending-over=100 \
  --fail-if-oldest-pending-seconds-over=900 \
  --fail-if-stale-sending-over=0 \
  --fail-if-recent-failures-over=5
```

The human output is a compact summary; `--json` is for a scheduled check or
external monitor. Exit code `2` means usage, configuration or query failure.
The command never selects a recipient, variables, template body, error message
or connection string.

The stale threshold must be at least the worker's stale-`SENDING` interval if the
snapshot is meant to match dispatch recovery. The status defaults are local
operating defaults, not an institutional SLA, and full B28 alert routing remains
blocked on B17/B26 and a CBA health source.

---

## 9. Idempotency

`Idempotency-Key` is required. The key is scoped to the tenant, the authenticated
OIDC client (`azp`, with the subject as a fallback when `azp` is absent), the
operation `notification.send` and a fingerprint of the tenant and body.

- A same-key replay with the same fingerprint returns `200` and the original
  notification.
- A same-key request with a changed fingerprint is
  `BANKOS_IDEMPOTENCY_KEY_REUSED` (`409`).
- The notification, outbox event, audit event and idempotency record commit
  together. If the effect is refused, the claim is rolled back, so the caller can
  correct the request and retry with the same key.
- The retention window is not set here; **D11/D15** own it. A record that is still
  retained blocks reuse.

---

## 10. Audit and events

The write path is one transaction:

```text
INSERT notification_request       (QUEUED)
INSERT outbox_event               (notification.request.created)
INSERT audit_event                (notification.requested)
COMMIT
```

- The event payload carries the notification id, channel, audience, outcome
  basis, template key and business reference. It does **not** carry the recipient
  or the variables.
- Audit metadata carries the template key, template version, channel, audience,
  outcome basis and priority. It does **not** carry the recipient, variables or
  rendered content.
- The dispatcher claims only `notification.request.created` events, using the
  optional `eventTypes` filter added to the outbox publisher. Without the filter a
  notification worker could claim unrelated business events.
- A receipt recorded internally is not itself audited in B27a. A public receipt
  path needs a contract and audit design under **D16**.

---

## 11. Errors

The standard envelope is in `docs/06-API/03-Error_Model.md`.

| HTTP | Code | When |
| --- | --- | --- |
| 400 | `BANKOS_VALIDATION_ERROR` | Unknown field, malformed enum, missing/unknown/unsafe variable, bad UUID, past expiry. |
| 400 | `BANKOS_NOTIFICATION_TEMPLATE_NOT_FOUND` | No published template matches the intent. |
| 400 | `BANKOS_IDEMPOTENCY_KEY_REQUIRED` / `..._INVALID` | Missing or malformed key. |
| 403 | `BANKOS_AUTH_PERMISSION_DENIED` | Missing capability, or no staff record in the tenant. |
| 403 | `BANKOS_AUTH_TENANT_MISMATCH` | Path tenant is not the caller's tenant. |
| 404 | `BANKOS_NOTIFICATION_NOT_FOUND` | The notification does not exist in this tenant. |
| 409 | `BANKOS_NOTIFICATION_RECIPIENT_BLOCKED` | The recipient is outside the `example.test` sandbox (D16 open). |
| 409 | `BANKOS_NOTIFICATION_PROVISIONAL_CONTACT_REFUSED` | A provisional outcome targets a customer. |
| 409 | `BANKOS_NOTIFICATION_TEMPLATE_INVALID` | A stored template is structurally invalid (configuration defect). |
| 409 | `BANKOS_IDEMPOTENCY_KEY_REUSED` | The key was used for a different payload. |
| 409 | `BANKOS_IDEMPOTENCY_RECORD_EXPIRED` | The retained key is past its window. |
| 409 | `BANKOS_INVALID_STATE` | An internal receipt arrives outside `PROVIDER_ACCEPTED`, or the original outcome is unknown. |

---

## 12. Data protection and limits

- Recipients are masked in the API (`s***@example.test`). The raw value is stored
  once, only because the provider needs it.
- Delivery attempts and receipts are append-only. PostgreSQL triggers reject
  `UPDATE`/`DELETE`/`TRUNCATE`; deployment must also withhold those privileges
  from the application role. This is mutation resistance, not cryptography.
- Template version content is immutable. A draft may change status to
  `PUBLISHED`; a correction is a new version. `DELETE`/`TRUNCATE` are rejected.
- No rendered body is stored a second time.
- Notification history retention, recipient classification and deletion are
  **D15**. No duration or anonymisation rule is invented here.
- Production channels, consent, provisional customer wording and provider
  selection are **D16**. Until then, the sandbox is the only enabled transport.
- The API is internal. There is no partner-facing notification contract in B27a.

---

## 13. Tests

The contract is covered by:

- `tests/api/notification.test.mjs` — authorization, sandbox recipient policy,
  provisional gate, template validation/rendering, masking and state transitions.
- `tests/api/notification-route.test.mjs` — capability and tenant denial, required
  idempotency, allowlisted bodies, correlation propagation, error mapping, masked
  responses and delivery history.
- `tests/db/notification-store.test.mjs` — same-transaction request/outbox/audit,
  no contact data in events or audit, keyed replay and rollback, template
  version pinning, dispatch, acceptance vs delivery, retries, permanent failure,
  expiry, duplicate-event safety, append-only guards and the event-type filter.
- `tests/api/notification-worker.test.mjs` — configuration bounds, immediate and
  interval scheduling, concurrent tick sharing, idle-log suppression, failure
  logging without the message, and shutdown during a batch.
- `tests/db/notification-worker.test.mjs` — the loop drives the real dispatcher,
  accepts through the sandbox provider, and leaves an unrelated business event
  `PENDING`.
- `tests/api/notification-worker-status.test.mjs` — argument bounds, environment
  defaults, help without a database, strict threshold evaluation and human output.
- `tests/db/notification-worker-status.test.mjs` — zero and populated snapshots,
  stale-`SENDING` thresholds, recent-window bounds, and the absence of recipient,
  variable and error-message text.
- `tests/contract/openapi.test.mjs` — enum drift, operation ids, keyed create and
  the absence of raw contact fields from the response schema.

`npm run test:db` requires `DATABASE_URL`. The database tests were run against
PostgreSQL 18.6 locally; the production-compatible target remains PostgreSQL 16
(decision **D1**).
