-- 0024_case_deadlines_tasks_links.sql — deadline policy, tasks and linked records (ticket W5.3).
--
-- Design: docs/11-Build-Packs/case-management/r1/ (data.md, state-machine.md)
--
-- No period is supplied. Each is the institution's decision, and an empty one
-- means the type has no deadline policy.

ALTER TABLE case_type
    -- Hours on the clock, weekends and holidays included (owner's decision 2). Ten years at most.
    ADD COLUMN due_hours     integer CHECK (due_hours BETWEEN 1 AND 87600),
    ADD COLUMN warning_hours integer CHECK (warning_hours >= 1),
    ADD COLUMN pause_allowed boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT case_type_warning_check
        CHECK (warning_hours IS NULL OR (due_hours IS NOT NULL AND warning_hours < due_hours));

-- Copied from the type when a case is opened, so a later change of policy does
-- not move open cases.
ALTER TABLE case_record
    ADD COLUMN warning_hours integer CHECK (warning_hours >= 1),
    ADD COLUMN pause_allowed boolean        NOT NULL DEFAULT false,
    ADD COLUMN first_due_at  timestamptz(3),
    ADD COLUMN paused_at     timestamptz(3);

-- Nothing could move a deadline before this release, so the present one is the first.
UPDATE case_record SET first_due_at = sla_due_at WHERE sla_due_at IS NOT NULL;

ALTER TABLE case_record
    -- So that tasks and links can only point at a case in their own institution.
    ADD CONSTRAINT case_record_tenant_id_key UNIQUE (tenant_id, id),
    ADD CONSTRAINT case_record_first_due_check CHECK (sla_due_at IS NULL OR first_due_at IS NOT NULL),
    ADD CONSTRAINT case_record_paused_check
        CHECK (paused_at IS NULL OR (status = 'PENDING_EXTERNAL_INPUT' AND sla_due_at IS NOT NULL AND pause_allowed));

-- Filled in when missing, so that the previous release can still open a case with a deadline.
CREATE FUNCTION case_first_due_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.first_due_at IS NOT NULL AND NEW.first_due_at IS DISTINCT FROM OLD.first_due_at THEN
        RAISE EXCEPTION 'the first deadline of a case cannot be changed'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    NEW.first_due_at := coalesce(NEW.first_due_at, NEW.sla_due_at);
    RETURN NEW;
END;
$$;
CREATE TRIGGER case_record_first_due BEFORE INSERT OR UPDATE ON case_record
    FOR EACH ROW EXECUTE FUNCTION case_first_due_guard();

-- How a case was resolved is kept as a comment too, because reopening clears it.
ALTER TABLE case_comment DROP CONSTRAINT case_comment_purpose_check;
ALTER TABLE case_comment ADD CONSTRAINT case_comment_purpose_check
    CHECK (purpose IN ('COMMENT', 'ESCALATED', 'DEADLINE_MOVED', 'BRANCH_MOVED', 'SENT_BACK', 'REOPENED', 'RESOLVED'));

CREATE TABLE case_task (
    id            uuid           PRIMARY KEY,
    tenant_id     uuid           NOT NULL REFERENCES tenant (id),
    case_id       uuid           NOT NULL,
    title         text           NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    assignee_id   uuid,
    due_at        timestamptz(3),
    -- A required task must be finished before the case closes (W5.4).
    required      boolean        NOT NULL,
    status        text           NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE', 'CANCELLED')),
    created_by    uuid           NOT NULL,
    created_at    timestamptz(3) NOT NULL,
    finished_by   uuid,
    finished_at   timestamptz(3),
    cancel_reason text           CHECK (char_length(btrim(cancel_reason)) BETWEEN 1 AND 1000),
    FOREIGN KEY (tenant_id, case_id)     REFERENCES case_record (tenant_id, id),
    FOREIGN KEY (tenant_id, assignee_id) REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, created_by)  REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, finished_by) REFERENCES staff_user (tenant_id, id),
    CONSTRAINT case_task_finished_check
        CHECK ((status = 'OPEN') = (finished_at IS NULL) AND (finished_at IS NULL) = (finished_by IS NULL)),
    CONSTRAINT case_task_reason_check CHECK ((status = 'CANCELLED') = (cancel_reason IS NOT NULL))
);

CREATE INDEX case_task_case_idx ON case_task (tenant_id, case_id, created_at, id);
CREATE INDEX case_task_person_idx ON case_task (tenant_id, assignee_id, due_at) WHERE status = 'OPEN';

CREATE FUNCTION case_task_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'OPEN'
       OR ROW(OLD.id, OLD.tenant_id, OLD.case_id, OLD.title, OLD.assignee_id, OLD.due_at, OLD.required, OLD.created_by, OLD.created_at)
          IS DISTINCT FROM
          ROW(NEW.id, NEW.tenant_id, NEW.case_id, NEW.title, NEW.assignee_id, NEW.due_at, NEW.required, NEW.created_by, NEW.created_at) THEN
        RAISE EXCEPTION 'a case task can only be finished, once'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TABLE case_link (
    id             uuid           PRIMARY KEY,
    tenant_id      uuid           NOT NULL REFERENCES tenant (id),
    case_id        uuid           NOT NULL,
    linked_type    text           NOT NULL CHECK (linked_type IN ('CASE', 'ACCOUNT', 'TRANSACTION')),
    -- One row serves both cases.
    linked_case_id uuid           CHECK (linked_case_id <> case_id),
    -- Typed by staff and never checked against the core banking system.
    reference      text           CHECK (reference = btrim(reference) AND char_length(reference) BETWEEN 1 AND 100),
    added_by       uuid           NOT NULL,
    added_at       timestamptz(3) NOT NULL,
    removed_by     uuid,
    removed_at     timestamptz(3),
    FOREIGN KEY (tenant_id, case_id)        REFERENCES case_record (tenant_id, id),
    FOREIGN KEY (tenant_id, linked_case_id) REFERENCES case_record (tenant_id, id),
    FOREIGN KEY (tenant_id, added_by)   REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, removed_by) REFERENCES staff_user (tenant_id, id),
    CONSTRAINT case_link_target_check
        CHECK ((linked_type = 'CASE') = (linked_case_id IS NOT NULL) AND (linked_type = 'CASE') = (reference IS NULL)),
    CONSTRAINT case_link_removed_check CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);

CREATE UNIQUE INDEX case_link_pair_idx
    ON case_link (tenant_id, least(case_id, linked_case_id), greatest(case_id, linked_case_id))
 WHERE linked_type = 'CASE' AND removed_at IS NULL;
CREATE UNIQUE INDEX case_link_reference_idx
    ON case_link (tenant_id, linked_type, reference, case_id)
 WHERE linked_type <> 'CASE' AND removed_at IS NULL;
CREATE INDEX case_link_case_idx ON case_link (tenant_id, case_id, added_at, id);
CREATE INDEX case_link_other_idx ON case_link (tenant_id, linked_case_id, added_at, id) WHERE linked_case_id IS NOT NULL;

CREATE FUNCTION case_link_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.removed_at IS NOT NULL
       OR ROW(OLD.id, OLD.tenant_id, OLD.case_id, OLD.linked_type, OLD.linked_case_id, OLD.reference, OLD.added_by, OLD.added_at)
          IS DISTINCT FROM
          ROW(NEW.id, NEW.tenant_id, NEW.case_id, NEW.linked_type, NEW.linked_case_id, NEW.reference, NEW.added_by, NEW.added_at) THEN
        RAISE EXCEPTION 'a case link can only be removed, once'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER case_task_update BEFORE UPDATE ON case_task
    FOR EACH ROW EXECUTE FUNCTION case_task_guard();
CREATE TRIGGER case_task_no_delete BEFORE DELETE ON case_task
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_task_no_truncate BEFORE TRUNCATE ON case_task
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_link_update BEFORE UPDATE ON case_link
    FOR EACH ROW EXECUTE FUNCTION case_link_guard();
CREATE TRIGGER case_link_no_delete BEFORE DELETE ON case_link
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_link_no_truncate BEFORE TRUNCATE ON case_link
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
