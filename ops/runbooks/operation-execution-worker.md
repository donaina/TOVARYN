# Operation execution worker runbook

Scope: the issue #126 process that executes **approved** phone-change,
onboarding (client create) and savings-application requests against the core
banking system (CBA) through the neutral adapter. It records SUCCEEDED, FAILED
or UNKNOWN. It never retries, never resolves an UNKNOWN outcome, never approves
or activates a savings account, and never moves funds.

Synthetic-data environments only. Never point it at a CBA holding real customer
data without the institution approvals listed in `BUILD_STATUS.md`.

## How an approval becomes a CBA write

1. The checker approves. In the same transaction TOVARYN creates one `PENDING`
   `operation`, sets the request's `outcome_status` to `PENDING`, and writes
   `operation.execution.created` audit and outbox evidence. The approval receipt's
   `operation_id` is this operation.
2. The worker claims the oldest `PENDING` operation for its tenant
   (`FOR UPDATE SKIP LOCKED`), marks it `RUNNING` with `attempt_count = 1`, and
   **commits before calling the adapter** (`operation.execution.started`).
3. **It re-checks the recorded approval (#153).** The worker holds no token, so it checks what the database recorded:
   - the request has a checker and a decision time;
   - the checker is not the maker, by staff record and by subject;
   - both are `ACTIVE` staff in this tenant;
   - a `request.approved` audit event by that checker exists for this request;
   - an `operation.execution.created` audit event by that checker exists for this operation;
   - the operation type matches the request type.

   If any check fails, nothing is sent.
4. It calls the adapter with the command stored on the request at creation.
5. It records the outcome, request `outcome_status`, external link (onboarding
   → `client`, savings → `savings_account`), audit and outbox in one transaction.

| Adapter result | Operation status | `failure_type` |
|---|---|---|
| Read-back confirmed | `SUCCEEDED` | — |
| Error `validation`, `authentication`, `authorization`, `not_found`, `conflict` | `FAILED` | the error type |
| Error `transport_error`, `server_error`, `rate_limited`, `unknown`, or any unrecognised error | `UNKNOWN` | the error type |
| Adapter `PENDING` / `UNKNOWN` | `UNKNOWN` | `pending_confirmation` / `unconfirmed` |
| Stored command missing or invalid | `FAILED` (nothing sent) | `missing_command` / `invalid_command` |
| Re-check: operation type ≠ request type | `FAILED` (nothing sent) | `authorization_operation_type_mismatch` |
| Re-check: no recorded checker or decision time | `FAILED` (nothing sent) | `authorization_approval_missing` |
| Re-check: checker is the maker | `FAILED` (nothing sent) | `authorization_self_approval` |
| Re-check: maker or checker not `ACTIVE` in this tenant | `FAILED` (nothing sent) | `authorization_actor_inactive` |
| Re-check: no approval audit by the checker | `FAILED` (nothing sent) | `authorization_evidence_missing` |
| Confirmed CBA entity already linked to another request | `UNKNOWN` | `external_link_conflict` |
| Worker died while `RUNNING`, lease expired | `UNKNOWN` | `lease_expired` |

Transport and server errors are UNKNOWN because the adapter cannot say whether
the write was sent before the error. Every UNKNOWN goes to the B17 operator
enquiry/resolution path; the operation-resolution worker alerts on them.

## Start

```bash
npm run build
DATABASE_URL='postgres://user@127.0.0.1:5432/tovaryn_test' \
OPERATION_EXECUTION_TENANT_ID='<tenant uuid>' \
CBA_ADAPTER=fineract \
FINERACT_BASE_URL='https://127.0.0.1:8443/fineract-provider/api/v1/' \
FINERACT_TENANT=default \
FINERACT_AUTH_HEADER='<synthetic test credential, never committed>' \
  npm run start:operation-execution-worker
```

Local source mode: `npm run dev:operation-execution-worker` with the same
environment. The process binds no port.

## Configuration

| Variable | Default | Bounds | Notes |
|---|---|---|---|
| `DATABASE_URL` | required | postgres:// | |
| `OPERATION_EXECUTION_TENANT_ID` | required | UUID | One tenant per process; the adapter is configured for one CBA tenant. |
| `CBA_ADAPTER` | required | adapter id | The adapter reads its own `FINERACT_*` settings. |
| `OPERATION_EXECUTION_WORKER_ID` | `operation-execution-<host>-<pid>` | safe id | Recorded as `claimed_by` and the audit actor. |
| `OPERATION_EXECUTION_WORKER_POLL_MS` | 5000 | 100–300000 | |
| `OPERATION_EXECUTION_WORKER_BATCH` | 10 | 1–100 | Executed sequentially. |
| `OPERATION_EXECUTION_LEASE_MS` | 300000 | 60000–3600000 | Must exceed the adapter's worst case (Fineract: up to three calls × `FINERACT_TIMEOUT_MS`). Too short turns a slow success into `lease_expired` UNKNOWN. |
| `OPERATION_EXECUTION_WORKER_ONCE` | false | boolean | One batch then exit; for smoke tests. |

Several instances may run for the same tenant: a claim is exclusive, so an
operation is executed at most once.

## Stop

Send `SIGTERM` or `SIGINT`. The worker stops scheduling, waits for the in-flight
batch, and closes its pool. If it is killed mid-call, the operation stays
`RUNNING` and is moved to UNKNOWN (`lease_expired`) by the next batch after the
lease. Do not reset it to `PENDING`; resolve it through the operator API.

## Triage

```sql
-- Live and stuck work for one tenant.
SELECT status, failure_type, count(*), min(created_at) AS oldest
  FROM operation WHERE tenant_id = '<tenant uuid>'
 GROUP BY 1, 2 ORDER BY 1, 2;

-- RUNNING older than the lease (should be empty while a worker is up).
SELECT id, claimed_by, claimed_at FROM operation
 WHERE tenant_id = '<tenant uuid>' AND status = 'RUNNING'
   AND claimed_at < now() - interval '5 minutes';
```

Logs carry counts only (`operation_execution_worker_batch`): claimed,
succeeded, failed, unknown, recovered, lost claims. They never include the
stored command, customer data or CBA responses.

An `authorization_*` failure means the approval did not hold at execution
time, and nothing reached the CBA:
- `actor_inactive` is the expected result after a user is disabled.
- Any other `authorization_*` code points at a write that bypassed the API,
  or at data corruption. Treat it as a security event, open a case, and check
  the audit trail for the request.

## Known limits

- The re-check cannot see the checker's **current** identity-provider roles or
  branch scope; the API checked those from the token at approval. Revocation
  between approval and execution is enforced only through
  `staff_user.status = 'DISABLED'`. No admin route sets it yet, so disabling a
  user is a controlled database change, recorded in a case. A live
  identity-provider check needs a service account and a decision.

- In Compose it is `tovaryn-operation-execution-worker`, behind the
  `cba-writes` profile: a plain `docker compose up` does not start it. Start it
  only after the deployed-version contract probes are recorded and writes are
  approved: `docker compose --profile cba-writes up -d tovaryn-operation-execution-worker`.
  On the reference VPS it runs against the synthetic Fineract (approved for
  synthetic data only, 2026-12-11, #140); that approval does not extend to any
  other CBA.
- An operator resolving an onboarding or savings UNKNOWN as SUCCEEDED (B17) does
  not create the external link or set the customer reference.
- The adapter reads its auth header from `FINERACT_AUTH_HEADER`, or from the
  file named by `FINERACT_AUTH_HEADER_FILE` (the Compose secret). A configured
  file that is missing or empty makes `health()` report a configuration error.
