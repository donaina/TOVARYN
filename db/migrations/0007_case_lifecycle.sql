-- 0007_case_lifecycle.sql — case lifecycle and the fields the minimal case API
-- needs (ticket B25a).
--
-- Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md
-- (BANKOS-CASE-101, 102, 110, 111, 120, 130, 131, 150, 230, 240, 241) and
-- docs/07-Database/03-Logical_Data_Model.md §23-§25.
--
-- 0001 created `case_record` with a deliberately minimal shape: a three-state
-- vocabulary (OPEN/PENDING/CLOSED) and no owner, priority or SLA. This migration
-- completes it for the MVP case API. Two rules from db/migrations/README.md drive
-- the ordering:
--
--   * the old status constraint is dropped BEFORE rows are migrated, then the new
--     one is added (adding it first works on an empty database and fails on a
--     populated one — the 0002 lesson);
--   * every added column is either nullable or carries a documented default, so
--     the migration applies to a database that already holds case rows.
--
-- Deliberate scope limits, so the absences are visible rather than accidental:
--
--   * No PENDING_APPROVAL state. BANKOS-CASE-110 lists it, but closure approval
--     uses the shared Workflow module (BANKOS-CASE-220) and no approval path
--     exists to enter that state contractually. Adding a state nothing can reach
--     would be a lie in the vocabulary.
--   * No `severity` column. BANKOS-CASE-110's escalation work (156/152) needs a
--     control design; the MVP records `priority` only.
--   * No owner_type/owner_id. Assignment is to one staff identity-provider
--     subject here; team/queue assignment (§9/§10) has no directory to reference.
--   * No comments or evidence tables. Those are B25b.
--   * No SLA warning threshold. Warning and Paused (BANKOS-CASE-151) are policy;
--     only On track / Breached / Completed are derivable without inventing one.

-- ── 1. Drop the 0001 vocabulary before touching rows (README rule) ────────────
ALTER TABLE case_record DROP CONSTRAINT case_record_status_check;

-- ── 2. New columns ────────────────────────────────────────────────────────────
ALTER TABLE case_record
    -- §7 Properties. Constrained text, not an enum type (Migration_Strategy §17).
    ADD COLUMN priority            text        NOT NULL DEFAULT 'NORMAL',
    -- §9 Assignment. The authenticated subject, kept as text so a case does not
    -- depend on a staff_user row existing in this tenant at write time. The API
    -- resolves and audits the actor; this is who it is assigned to.
    ADD COLUMN assignee_subject    text,
    -- §7 Customer / §8 linkage. A CBA-side reference, never copied authoritative
    -- state (Data_Ownership_Model §3), matching operational_request.customer_reference.
    ADD COLUMN customer_reference  text,
    -- §17 Resolution. Required by the API when a case is resolved; kept so
    -- closure history remains readable after reopening (§241). It is an
    -- application rule, not a database check, because the requirement is tied to
    -- the command that produced the state rather than to the column.
    ADD COLUMN resolution_note     text,
    -- §11 SLA. Policy-supplied. Null means no SLA policy applied to this case;
    -- the API never invents a duration.
    ADD COLUMN sla_due_at          timestamptz,
    ADD COLUMN resolved_at         timestamptz,
    -- Optimistic lock, matching operational_request.version (B13b). Defaulted so
    -- existing rows are immediately writable.
    ADD COLUMN version             integer     NOT NULL DEFAULT 0,
    ADD COLUMN updated_at          timestamptz NOT NULL DEFAULT now();

-- ── 3. Migrate the pre-existing vocabulary, then constrain it ─────────────────
-- OPEN  → NEW          (created, nothing done yet)
-- PENDING → IN_PROGRESS (work had started)
-- CLOSED → CLOSED       (unchanged)
UPDATE case_record SET status = 'NEW'         WHERE status = 'OPEN';
UPDATE case_record SET status = 'IN_PROGRESS' WHERE status = 'PENDING';

-- A CLOSED row may predate the timestamps (0001 allowed a null closed_at). Fill
-- them from the strongest evidence available so the invariants below can hold
-- rather than being weakened to accommodate a legacy gap.
UPDATE case_record
   SET closed_at   = COALESCE(closed_at, opened_at),
       resolved_at = COALESCE(resolved_at, closed_at, opened_at)
 WHERE status = 'CLOSED';

ALTER TABLE case_record
    ADD CONSTRAINT case_record_status_check
        CHECK (status IN ('NEW', 'ASSIGNED', 'IN_PROGRESS',
                          'PENDING_EXTERNAL_INPUT', 'RESOLVED', 'CLOSED')),
    ADD CONSTRAINT case_record_priority_check
        CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
    ADD CONSTRAINT case_record_version_check
        CHECK (version >= 0),
    -- The timestamps are derived from the status, so they cannot disagree with it:
    -- resolved_at exists exactly for RESOLVED and CLOSED; closed_at exactly for
    -- CLOSED. A row that violates this is a bug, not a state to tolerate.
    ADD CONSTRAINT case_record_resolved_at_check
        CHECK ((status IN ('RESOLVED', 'CLOSED')) = (resolved_at IS NOT NULL)),
    ADD CONSTRAINT case_record_closed_at_check
        CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL));

-- ── 4. Indexes for the queue and list queries (BANKOS-CASE-140) ───────────────
-- Every list starts with the tenant and is ordered by opened_at, so those lead.
CREATE INDEX case_record_queue_idx
    ON case_record (tenant_id, status, opened_at DESC, id DESC);

CREATE INDEX case_record_type_idx
    ON case_record (tenant_id, case_type, opened_at DESC);

CREATE INDEX case_record_assignee_idx
    ON case_record (tenant_id, assignee_subject, opened_at DESC)
    WHERE assignee_subject IS NOT NULL;
