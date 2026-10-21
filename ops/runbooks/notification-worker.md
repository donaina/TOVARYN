# Notification worker runbook

Scope: the B27b.1 notification dispatcher process. It drains
`notification.request.created` events through the B27a sandbox email adapter. It
does **not** create notifications from request or operation outcomes; that is
B27b.2 and is still blocked (see `docs/06-API/18-Notifications.md` §8.1).

This runbook is for a controlled, synthetic-data environment. No production
provider, consent policy or customer contact is enabled (**D16**).

## Start

```bash
npm run build
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run start:notification-worker
```

Local source mode:

```bash
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run dev:notification-worker
```

The process binds no port. Start one or more instances; the outbox claim uses
`FOR UPDATE SKIP LOCKED` and a lease, so instances do not claim the same row.

## Configuration

All values are validated before a pool is created. The full table is in
`docs/06-API/18-Notifications.md` §8.1. The safe defaults are:

```text
poll 5000 ms, batch 50, lease 30000 ms, attempts 5,
stale SENDING 300000 ms, retry 1000 ms × 2 (max 60000 ms), pool 4
```

`NOTIFICATION_WORKER_STALE_SENDING_MS` must be at least the outbox lease. A
shorter value lets a healthy in-flight send be recovered and duplicated.

## Stop

Send `SIGTERM` or `SIGINT`. The process:

1. stops scheduling new ticks;
2. waits for the in-flight batch to record its provider outcome;
3. closes the database pool;
4. logs `notification_worker_stopped`.

Do not `SIGKILL` during a provider call unless the process is unrecoverable. A
killed claim is recovered after the lease expires and counts as a failed attempt;
if the provider had already accepted, the call can be duplicated. At-least-once
is the guarantee.

## One-shot smoke test

```bash
DATABASE_URL='...' NOTIFICATION_WORKER_ONCE=true \
  npm run start:notification-worker
```

This runs one batch and exits. It is useful after a deployment or migration. It
is not a scheduler.

## Logs and triage

Structured JSON on stdout. Relevant events:

| Event | Meaning |
| --- | --- |
| `notification_worker_started` | policy in effect; no database proof yet |
| `notification_worker_batch` | a batch claimed or recovered work |
| `notification_worker_tick_failed` | the batch failed; polling continues |
| `notification_worker_stopping` / `_stopped` | signal handling |
| `notification_worker_once_complete` | one-shot summary |

An idle poll is not logged. Failure logs intentionally omit the error message,
recipient, variables, template content and connection string. Use the worker id
and timestamp to correlate with the database.

Useful queries (read-only, synthetic data only):

```sql
-- Backlog by status
SELECT status, count(*) FROM outbox_event
 WHERE event_type = 'notification.request.created'
 GROUP BY status;

-- Notifications stuck in SENDING (compare updated_at with the stale interval)
SELECT id, tenant_id, updated_at, attempt_count
  FROM notification_request
 WHERE status = 'SENDING'
 ORDER BY updated_at;

-- Attempt history for one notification
SELECT attempt_number, provider, status, error_code, created_at
  FROM notification_delivery
 WHERE notification_id = $1
 ORDER BY attempt_number;
```

Never paste recipient addresses, rendered bodies or production rows into an
incident channel or an AI prompt.

## What this process does not do

- It does not turn `operational_request` or `operation` rows into notifications.
- It does not resolve a customer or staff recipient.
- It does not send real email, SMS or push messages.
- It does not provide a public receipt callback.
- It does not delete or anonymise notification history (**D15**).
- It does not expose metrics or a health endpoint (B28).

If a notification is not being created, check the producer path, not this worker.
