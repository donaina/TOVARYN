-- 0028_crm_contacts_timeline.sql — contacts, planned contacts and the timeline (ticket W5, CRM step 3).
--
-- Design: docs/11-Build-Packs/crm/r1/ (data.md, state-machine.md)
--
-- No contact method is supplied, and without one no contact can be recorded or planned.
-- The timeline is not a table: it is read from each source when asked.

ALTER TABLE crm_code DROP CONSTRAINT crm_code_list_check;
ALTER TABLE crm_code ADD CONSTRAINT crm_code_list_check CHECK (list IN ('NOTE_CATEGORY', 'CONTACT_METHOD'));

-- What staff say happened. TOVARYN sends nothing.
CREATE TABLE crm_contact (
    id              uuid           PRIMARY KEY,
    tenant_id       uuid           NOT NULL,
    customer_id     uuid           NOT NULL,
    method          text           NOT NULL,
    direction       text           NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    contacted_at    timestamptz(3) NOT NULL,
    body            text           NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    -- Where it was written. Empty only while the institution has no branches.
    branch_code     text,
    author_id       uuid           NOT NULL,
    created_at      timestamptz(3) NOT NULL,
    withdrawn_by    uuid,
    withdrawn_at    timestamptz(3),
    withdraw_reason text           CHECK (char_length(btrim(withdraw_reason)) BETWEEN 1 AND 1000),
    CHECK (contacted_at <= created_at),
    CHECK (num_nonnulls(withdrawn_by, withdrawn_at, withdraw_reason) IN (0, 3)),
    UNIQUE (tenant_id, customer_id, id),
    FOREIGN KEY (tenant_id, customer_id)  REFERENCES crm_customer (tenant_id, id),
    FOREIGN KEY (tenant_id, branch_code)  REFERENCES branch (tenant_id, code),
    FOREIGN KEY (tenant_id, author_id)    REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, withdrawn_by) REFERENCES staff_user (tenant_id, id)
);
CREATE INDEX crm_contact_customer_idx ON crm_contact (tenant_id, customer_id, contacted_at DESC, id DESC);

CREATE FUNCTION crm_contact_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.withdrawn_at IS NOT NULL THEN
        RAISE EXCEPTION 'a withdrawn contact cannot be changed'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF ROW(NEW.id, NEW.tenant_id, NEW.customer_id, NEW.method, NEW.direction, NEW.contacted_at, NEW.body, NEW.branch_code, NEW.author_id, NEW.created_at)
       IS DISTINCT FROM
       ROW(OLD.id, OLD.tenant_id, OLD.customer_id, OLD.method, OLD.direction, OLD.contacted_at, OLD.body, OLD.branch_code, OLD.author_id, OLD.created_at) THEN
        RAISE EXCEPTION 'a contact cannot be changed; withdraw it and record another'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_contact_update BEFORE UPDATE ON crm_contact
    FOR EACH ROW EXECUTE FUNCTION crm_contact_guard();
CREATE TRIGGER crm_contact_no_delete BEFORE DELETE ON crm_contact
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_contact_no_truncate BEFORE TRUNCATE ON crm_contact
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

CREATE TABLE crm_planned_contact (
    id            uuid           PRIMARY KEY,
    tenant_id     uuid           NOT NULL,
    customer_id   uuid           NOT NULL,
    assignee_id   uuid           NOT NULL,
    due_at        timestamptz(3) NOT NULL,
    method        text           NOT NULL,
    purpose       text           NOT NULL CHECK (char_length(btrim(purpose)) BETWEEN 1 AND 200),
    place         text           CHECK (char_length(btrim(place)) BETWEEN 1 AND 200),
    branch_code   text,
    planned_by    uuid           NOT NULL,
    created_at    timestamptz(3) NOT NULL,
    status        text           NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'DONE', 'MISSED', 'CANCELLED')),
    finished_by   uuid,
    finished_at   timestamptz(3),
    cancel_reason text           CHECK (char_length(btrim(cancel_reason)) BETWEEN 1 AND 1000),
    -- The contact it became.
    contact_id    uuid           UNIQUE,
    version       integer        NOT NULL DEFAULT 1 CHECK (version >= 1),
    CHECK (num_nonnulls(finished_by, finished_at) = CASE WHEN status = 'PLANNED' THEN 0 ELSE 2 END),
    CHECK ((cancel_reason IS NOT NULL) = (status = 'CANCELLED')),
    CHECK ((contact_id IS NOT NULL) = (status = 'DONE')),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES crm_customer (tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id, contact_id) REFERENCES crm_contact (tenant_id, customer_id, id),
    FOREIGN KEY (tenant_id, branch_code) REFERENCES branch (tenant_id, code),
    FOREIGN KEY (tenant_id, assignee_id) REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, planned_by)  REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, finished_by) REFERENCES staff_user (tenant_id, id)
);
CREATE INDEX crm_planned_contact_person_idx ON crm_planned_contact (tenant_id, assignee_id, due_at, id) WHERE status = 'PLANNED';
CREATE INDEX crm_planned_contact_open_idx ON crm_planned_contact (tenant_id, due_at, id) WHERE status = 'PLANNED';
CREATE INDEX crm_planned_contact_customer_idx ON crm_planned_contact (tenant_id, customer_id, due_at, id);

CREATE FUNCTION crm_planned_contact_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'PLANNED' THEN
        RAISE EXCEPTION 'a planned contact that has ended cannot be changed'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- Only the time and the person can move.
    IF ROW(NEW.id, NEW.tenant_id, NEW.customer_id, NEW.method, NEW.purpose, NEW.place, NEW.branch_code, NEW.planned_by, NEW.created_at)
       IS DISTINCT FROM
       ROW(OLD.id, OLD.tenant_id, OLD.customer_id, OLD.method, OLD.purpose, OLD.place, OLD.branch_code, OLD.planned_by, OLD.created_at) THEN
        RAISE EXCEPTION 'what was planned cannot be changed; cancel it and plan another'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_planned_contact_update BEFORE UPDATE ON crm_planned_contact
    FOR EACH ROW EXECUTE FUNCTION crm_planned_contact_guard();
CREATE TRIGGER crm_planned_contact_no_delete BEFORE DELETE ON crm_planned_contact
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_planned_contact_no_truncate BEFORE TRUNCATE ON crm_planned_contact
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- For the timeline and the request list by customer. Cases have theirs from 0016.
CREATE INDEX operational_request_customer_idx
    ON operational_request (tenant_id, customer_reference, created_at DESC, id DESC)
    WHERE customer_reference IS NOT NULL;
