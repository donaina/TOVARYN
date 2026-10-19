-- 0008_idempotency_response_reference.sql — a produced-record reference that is
-- not necessarily an operational request (ticket B25a).
--
-- docs/06-API/05-Idempotency.md §10 names the conceptual record as
--
--     key, operation, scope, request_hash, status, response_reference,
--     created_at, expires_at
--
-- 0004 deliberately reused `request_id` for `response_reference` because the only
-- keyed operation at the time produced an operational request:
--
--     "`response_reference` is already covered by `request_id`: an operation is
--      reached from its request via `operation.request_id`."
--
-- B25a is the first keyed operation that produces a different resource — a case.
-- `request_id` is a foreign key to `operational_request`, so storing a case id
-- there would be both a lie and a constraint violation. The premise of the 0004
-- decision no longer holds, so the generic reference is added now rather than
-- overloading a column that means something narrower.
--
-- `request_id` is kept and remains the authoritative operational-request link
-- (operations are still reached through it). `response_reference` is the §10
-- field: the record the key produced, whatever its type. It carries no FK because
-- it can point at more than one table; the producing module owns the resolution.

ALTER TABLE idempotency_record
    ADD COLUMN response_reference uuid;

-- Existing records produced an operational request, so the backfill is exact
-- rather than a guess.
UPDATE idempotency_record
   SET response_reference = request_id
 WHERE request_id IS NOT NULL;

-- A COMPLETED record must name what it produced, otherwise a replay cannot return
-- the original result and would have to guess. IN_PROGRESS has no result yet.
ALTER TABLE idempotency_record
    ADD CONSTRAINT idempotency_record_response_reference_check
        CHECK (status <> 'COMPLETED' OR response_reference IS NOT NULL);
