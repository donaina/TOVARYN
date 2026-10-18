-- 0003_request_workflow_locking.sql — durable request/approval workflow state
-- with optimistic locking (ticket B13b).
--
-- B13a decided the rules (docs/06-API/14-Request_Workflow_State_Machine.md) and
-- they are pure: `apply()` never mutates and never reads a clock, so on its own
-- it cannot stop two checkers deciding the same request — the same immutable
-- snapshot legitimately yields two successes. Durability and exclusivity are
-- added here, and demonstrated against a real PostgreSQL by
-- tests/db/request-workflow-store.test.mjs.
--
--   * `version` is the optimistic lock. Every transition is written as
--     `UPDATE ... WHERE id = $1 AND tenant_id = $2 AND version = $3`; zero rows
--     updated means another writer won, and the caller re-reads and reports
--     BANKOS_RESOURCE_VERSION_CONFLICT rather than silently overwriting.
--   * the fields the state machine needs, so a request can be loaded, decided
--     and re-checked by the worker without recomputing anything from elsewhere.
--
-- All new columns except `version` are nullable: this migration must also apply
-- to a database that already holds rows, and a request genuinely may have no SLA
-- policy, no assignee and no decision yet.
--
-- `decided_by` references `staff_user`, matching `workflow_approval.actor_id`.
-- The protocol layer resolves the identity-provider subject to that row; the
-- domain keeps working in subjects, and the store is the single place that maps
-- between the two.

ALTER TABLE operational_request
    -- Optimistic lock. Defaulted so existing rows are immediately usable.
    -- Migration_Strategy §13 prefers "add nullable → backfill → NOT NULL" for a
    -- required column. That sequence exists to avoid requiring every historical
    -- row to be *supplied* a value; a constant server-side DEFAULT fills them in
    -- the same statement, and for an integer this is a metadata-only change in
    -- PostgreSQL 11+ (no table rewrite), so the direct form is safe here.
    ADD COLUMN version integer NOT NULL DEFAULT 0,
    -- Branch is not a TOVARYN table in this cut: the scope value arrives from the
    -- token and is stored as a non-authoritative reference, like
    -- `customer_reference`.
    ADD COLUMN branch_reference text,
    -- Assignment target. Kept as an identity subject because `workflow_task`
    -- already stores `assignee_id text` for the same reason: an assignee may be
    -- a person or a role.
    ADD COLUMN assignee_subject text,
    ADD COLUMN sla_due_at timestamptz,
    ADD COLUMN decided_at timestamptz,
    ADD COLUMN decided_by uuid REFERENCES staff_user (id),
    ADD COLUMN decision_note text;

-- §18: introduce the constraint only once the data already satisfies it. Every
-- row is 0 (the default above), so this validates trivially; it is kept as a
-- separate statement so the ordering the strategy asks for is visible.
ALTER TABLE operational_request
    ADD CONSTRAINT operational_request_version_check CHECK (version >= 0);

-- Queue scans read "what is still awaiting approval, oldest first", which the
-- existing operational_request_queue_idx already serves. No new index is added
-- until a query plan shows one is needed.
