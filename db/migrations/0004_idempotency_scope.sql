-- 0004_idempotency_scope.sql — complete the idempotency key scope and record
-- lifecycle (ticket B14a).
--
-- Grounded in docs/06-API/05-Idempotency.md, which is the authoritative
-- definition. Nothing here is invented; each change cites the section it
-- implements.
--
-- §7 defines the effective key scope as
--
--     tenant + client/application + operation + idempotency_key
--
-- while 0001's constraint was only `(tenant_id, scope, idempotency_key)`. The
-- `operation` component was missing, so the same key used for two different
-- operations against the same client would have collided. `scope` is kept (it
-- carries the client/application component) and `operation` is added, so the
-- boundary becomes exactly the documented four-part tuple.
--
-- §10 names the conceptual record:
--
--     key, operation, scope, request_hash, status, response_reference,
--     created_at, expires_at
--
-- `key`, `scope`, `request_hash` (request_fingerprint) and `created_at` already
-- existed. This migration adds `operation`, `status` and `expires_at`.
-- `response_reference` is already covered by `request_id`: an operation is
-- reached from its request via `operation.request_id`, so no second reference
-- column is added (same reasoning as 0002's decision not to duplicate
-- `operation_id`).

-- No BEGIN/COMMIT: the runner already applies each migration with `psql -1`
-- (single transaction) and records the checksum in the same stream. An explicit
-- COMMIT would end that transaction early and leave the checksum write outside it.

-- ── §10: the operation component of the scope ────────────────────────────────
-- Migration_Strategy §13 prescribes a default-then-tighten path for a required
-- column on a populated table. A sentinel is used rather than a guess, and the
-- default is dropped immediately so every new write must supply a real operation
-- name. 'unspecified' cannot collide with a real operation name.
ALTER TABLE idempotency_record
    ADD COLUMN operation text NOT NULL DEFAULT 'unspecified';

ALTER TABLE idempotency_record
    ALTER COLUMN operation DROP DEFAULT;

-- ── §10 + §12/§13/§16: record status ─────────────────────────────────────────
-- Deliberately only three states.
--
-- §13 successful      -> COMPLETED
-- §12 still processing-> IN_PROGRESS
-- §16 unknown outcome -> UNKNOWN  (the ambiguity must be preserved, and the same
--                                  key must never start a fresh financial
--                                  operation)
--
-- §14's three-way distinction between a definitive failure, a retryable
-- technical failure and an unknown outcome is honoured in the operation/error
-- model, not here: because the claim and the business state are written in one
-- transaction (§32), a failed attempt rolls back and leaves no record at all, so
-- there is nothing to replay and a retry is simply a fresh claim (§15 permits
-- controlled retry). Only the genuinely ambiguous case has to survive a
-- rollback, which is why UNKNOWN exists as a row and the two failure kinds do
-- not.
ALTER TABLE idempotency_record
    ADD COLUMN status text NOT NULL DEFAULT 'IN_PROGRESS';

-- A legacy row that already carries a request reference had completed; one that
-- does not is unknowable and stays IN_PROGRESS.
UPDATE idempotency_record
   SET status = 'COMPLETED'
 WHERE request_id IS NOT NULL;

-- §18: constrain only data that already satisfies the constraint.
ALTER TABLE idempotency_record
    ADD CONSTRAINT idempotency_record_status_check
        CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'UNKNOWN'));

-- ── §20/§21: retention window ────────────────────────────────────────────────
-- §20 imposes no universal duration: the window is an institution/client policy,
-- so the caller supplies it, exactly as the workflow SLA duration is supplied.
-- Left nullable because a pre-existing row has no known window; the store
-- requires one for every row it writes.
ALTER TABLE idempotency_record
    ADD COLUMN expires_at timestamptz;

-- ── §7: the uniqueness boundary becomes the documented four-part tuple ───────
ALTER TABLE idempotency_record
    DROP CONSTRAINT idempotency_record_scope_key;

ALTER TABLE idempotency_record
    ADD CONSTRAINT idempotency_record_scope_key
        UNIQUE (tenant_id, scope, operation, idempotency_key);
