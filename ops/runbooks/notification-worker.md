# Notification worker runbook

Scope: the B27b.1 notification dispatcher process and the B28a read-only status
snapshot. The worker drains `notification.request.created` events through the
B27a sandbox email adapter. It does **not** create notifications from request or
operation outcomes; that is B27b.2 and is still blocked (see
`docs/06-API/18-Notifications.md` §8.1).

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

## Status snapshot (B28a)

The status command is read-only and does not need the worker process to be
reachable:

```bash
npm run build
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
  npm run notification-worker:status
```

Add `-- --json` for a machine-readable snapshot. It opens a
`REPEATABLE READ READ ONLY` transaction and selects counts and ages only. It does
not select a recipient, variables, template content, error message or connection
string.

It reports:

- outbox counts for `notification.request.created` and the oldest `PENDING` /
  `CLAIMED` age;
- notification counts by status and the retrying count
  (`QUEUED` with `attempt_count > 0`);
- `SENDING` rows older than the stale threshold;
- accepted/failed attempts and delivered/failed receipts, plus failed outbox
  rows, in a bounded recent window.

Local defaults are `NOTIFICATION_STATUS_STALE_SENDING_SECONDS=300` and
`NOTIFICATION_STATUS_RECENT_HOURS=24`. They are operating defaults, not an
institutional SLA.

For a scheduled check, use thresholds:

```bash
DATABASE_URL='...' npm run notification-worker:status -- \
  --fail-if-pending-over=100 \
  --fail-if-oldest-pending-seconds-over=900 \
  --fail-if-stale-sending-over=0 \
  --fail-if-recent-failures-over=5
```

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | snapshot read; no requested threshold breached |
| 1 | snapshot read; at least one requested threshold breached |
| 2 | usage, configuration or query failure |

This is a snapshot command, not a Prometheus endpoint, dashboard or alert router.
Full B28 remains blocked on B17/B26 and a CBA health source.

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
- It does not expose metrics, dashboards, alert routing or a health endpoint. The
  B28a status command is a one-shot snapshot only; full B28 is still blocked.

If a notification is not being created, check the producer path, not this worker.
