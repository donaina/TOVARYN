-- 0015_operation_execution.sql — approval→execution path (issue #126).
--
-- Until this migration an approved request had nothing to execute: the
-- validated command parameters (new phone, onboarding fields, savings fields)
-- were never stored, and no `operation` row was ever created. This adds:
--
-- 1. `operational_request.command_payload` — the validated, CBA-bound command
--    parameters captured at creation. It can contain personal data (a phone
--    number, a name), so it is never copied into audit events, outbox payloads
--    or logs. Legacy rows keep NULL; the execution worker refuses (FAILED,
--    `missing_command`) rather than inventing parameters. Retention follows the
--    operational_request row; durations remain decision D15.
--
-- 2. At most one live execution per request. `operation` is one row per
--    attempt (0001), so history may hold several rows for a request; but a
--    partial unique index allows only one PENDING or RUNNING row at a time, so
--    a duplicate approval or a racing insert fails instead of queueing a second
--    write. (Approval is also terminal in the workflow state machine, so the
--    approve path itself creates exactly one.)
--
-- 3. Lifecycle evidence on `operation`: who claimed it and when, when the
--    adapter call started and finished, and the neutral classification of a
--    failure. `failure_type` is the neutral CbaErrorType (or a TOVARYN code such
--    as `missing_command`), never a vendor message or response body.
--
-- 4. Partial indexes for the worker: oldest PENDING first, and RUNNING rows for
--    lease recovery. A RUNNING row whose lease expired is moved to UNKNOWN by the
--    worker, never re-executed.
--
-- All new columns are nullable so this applies to a database that already
-- holds request and operation rows.

ALTER TABLE operational_request
    ADD COLUMN command_payload jsonb,
    ADD CONSTRAINT operational_request_command_payload_object_check
        CHECK (command_payload IS NULL OR jsonb_typeof(command_payload) = 'object');

ALTER TABLE operation
    ADD COLUMN claimed_by   text
        CHECK (claimed_by IS NULL OR claimed_by ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
    ADD COLUMN claimed_at   timestamptz,
    ADD COLUMN started_at   timestamptz,
    ADD COLUMN completed_at timestamptz,
    ADD COLUMN failure_type text
        CHECK (failure_type IS NULL OR failure_type ~ '^[a-z][a-z0-9_]{0,63}$');

CREATE UNIQUE INDEX operation_one_live_per_request_key
    ON operation (tenant_id, request_id)
    WHERE status IN ('PENDING', 'RUNNING');

CREATE INDEX operation_pending_idx
    ON operation (tenant_id, created_at)
    WHERE status = 'PENDING';

CREATE INDEX operation_running_idx
    ON operation (tenant_id, claimed_at)
    WHERE status = 'RUNNING';
