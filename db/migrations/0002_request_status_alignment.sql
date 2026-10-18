-- 0002_request_status_alignment.sql — align the request/operation status
-- vocabularies with the MVP OpenAPI contract (ticket B13b; fixes issue #19).
--
-- 0001 is applied and therefore immutable (db/migrations/README.md §Rules). Its
-- comment on `operational_request` claimed the status vocabulary "matches
-- OperationStatus in @tovaryn/contracts". It did not match the *contract*, and
-- three sources disagreed:
--
--   source               request status                      operation status
--   MVP OpenAPI          `status` (free-form) plus a        PENDING / RUNNING /
--                        separate `outcome_status`          SUCCEEDED / FAILED /
--                                                           CANCELLED / UNKNOWN
--   @tovaryn/contracts   PENDING / APPROVED / REJECTED /    (conflated with the
--                        EXECUTING / SUCCEEDED / FAILED /   request status)
--                        UNKNOWN
--   0001 (this schema)   same as contracts                  PENDING / EXECUTING /
--                                                           SUCCEEDED / FAILED /
--                                                           UNKNOWN
--
-- Two corrections follow, both contract-driven rather than invented:
--
--   1. The request's APPROVAL status and its EXECUTION OUTCOME are different
--      things. Approval "authorizes execution by the adapter. It does not assert
--      that the Fineract write has already succeeded"
--      (docs/06-API/13-Phone_Change_Contract.md), so they become separate
--      columns with separate constrained vocabularies. Conflating them made
--      "APPROVED" and "SUCCEEDED" the same axis, which is exactly the confusion
--      the contract rules out.
--   2. `operation.status` gains RUNNING and CANCELLED and loses the invented
--      EXECUTING.
--
-- The workflow status set is the reviewed pilot decision recorded in
-- docs/06-API/14-Request_Workflow_State_Machine.md (accepted 2026-10-18), and is
-- asserted against the OpenAPI by tests/contract/openapi.test.mjs.
--
-- Deliberately NOT added, although issue #19 listed them:
--   * `operation_id` — derivable from `operation.request_id`. Storing it both
--     ways would create a circular foreign key and two sources for one fact.
--   * `external_reference` on the request — `operation.external_reference`
--     already holds the CBA-side identifier confirmed by read-back. A second,
--     differently-sourced column with the same name would be ambiguous, and
--     inventing its semantics is not allowed (AGENTS.md).

-- ── 1. The execution outcome becomes its own column ──────────────────────────
ALTER TABLE operational_request
    ADD COLUMN outcome_status text NOT NULL DEFAULT 'NOT_ATTEMPTED';

-- ── 2. Drop the old vocabularies BEFORE migrating any data ───────────────────
-- Order matters, and getting it wrong is invisible on an empty database. The
-- data migration below writes the NEW vocabulary, which the OLD constraint
-- rejects, so the constraint must go first. `npm run db:verify` rebuilds from
-- empty and therefore runs the UPDATE over zero rows: it cannot see this.
-- tests/db/migrations.test.mjs seeds legacy rows precisely so that it can.
ALTER TABLE operational_request
    DROP CONSTRAINT operational_request_status_check;

ALTER TABLE operation
    DROP CONSTRAINT operation_status_check;

-- ── 3. Migrate existing data ────────────────────────────────────────────────
-- Existing rows are synthetic test data, but a migration must still be correct
-- on a database that already has rows, so the old vocabulary is migrated rather
-- than assumed away. The old execution-flavoured statuses implied approval
-- already happened: they become APPROVED with the outcome carried across.
UPDATE operational_request
   SET outcome_status = CASE status
                            WHEN 'EXECUTING' THEN 'PENDING'
                            WHEN 'SUCCEEDED' THEN 'SUCCEEDED'
                            WHEN 'FAILED'    THEN 'FAILED'
                            WHEN 'UNKNOWN'   THEN 'UNKNOWN'
                            ELSE 'NOT_ATTEMPTED'
                        END,
       status         = CASE status
                            WHEN 'PENDING'   THEN 'PENDING_APPROVAL'
                            WHEN 'EXECUTING' THEN 'APPROVED'
                            WHEN 'SUCCEEDED' THEN 'APPROVED'
                            WHEN 'FAILED'    THEN 'APPROVED'
                            WHEN 'UNKNOWN'   THEN 'APPROVED'
                            ELSE status
                        END;

UPDATE operation SET status = 'RUNNING' WHERE status = 'EXECUTING';

-- ── 4. Install the contract vocabularies ────────────────────────────────────
ALTER TABLE operational_request
    ALTER COLUMN status SET DEFAULT 'PENDING_APPROVAL',
    ADD CONSTRAINT operational_request_status_check
        CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED')),
    ADD CONSTRAINT operational_request_outcome_status_check
        CHECK (outcome_status IN ('NOT_ATTEMPTED', 'PENDING', 'SUCCEEDED', 'FAILED', 'UNKNOWN'));

ALTER TABLE operation
    ADD CONSTRAINT operation_status_check
        CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'UNKNOWN'));

-- ── 5. Remaining contract fields that have unambiguous meaning ──────────────
-- `evidence_reference` is an authorization-scoped reference, never raw evidence
-- (OpenAPI `OperationalRequest.evidence_reference`, Create.§22 example safety).
-- `resolved_at` is when the outcome became final, so UNKNOWN rows stay NULL.
ALTER TABLE operational_request
    ADD COLUMN evidence_reference text,
    ADD COLUMN resolved_at timestamptz;
