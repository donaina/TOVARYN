-- 0027_crm_relationship_manager.sql — who looks after a customer (ticket W5, CRM step 2).
--
-- Design: docs/11-Build-Packs/crm/r1/ (data.md, state-machine.md)
--
-- crm_customer says who looks after them now; crm_assignment keeps who did, when and why.

ALTER TABLE crm_customer
    ADD COLUMN manager_id   uuid,
    -- A copy of the name only, for lists and for when the core banking system is down.
    -- It decides nothing and is never sent back.
    ADD COLUMN name         text CHECK (char_length(btrim(name)) BETWEEN 1 AND 500),
    ADD COLUMN name_read_at timestamptz(3),
    ADD CHECK ((name IS NULL) = (name_read_at IS NULL)),
    ADD FOREIGN KEY (tenant_id, manager_id) REFERENCES staff_user (tenant_id, id);
CREATE INDEX crm_customer_manager_idx ON crm_customer (tenant_id, manager_id) WHERE manager_id IS NOT NULL;
CREATE INDEX crm_customer_branch_idx ON crm_customer (tenant_id, branch_code) WHERE branch_code IS NOT NULL;

CREATE TABLE crm_assignment (
    id          uuid           PRIMARY KEY,
    tenant_id   uuid           NOT NULL,
    customer_id uuid           NOT NULL,
    -- Empty while only a branch looks after them.
    manager_id  uuid,
    -- Empty only while the institution has no branches.
    branch_code text,
    started_at  timestamptz(3) NOT NULL,
    ended_at    timestamptz(3) CHECK (ended_at >= started_at),
    reason      text           NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
    assigned_by uuid           NOT NULL,
    FOREIGN KEY (tenant_id, customer_id) REFERENCES crm_customer (tenant_id, id),
    FOREIGN KEY (tenant_id, branch_code) REFERENCES branch (tenant_id, code),
    FOREIGN KEY (tenant_id, manager_id)  REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, assigned_by) REFERENCES staff_user (tenant_id, id)
);
CREATE UNIQUE INDEX crm_assignment_current_idx ON crm_assignment (tenant_id, customer_id) WHERE ended_at IS NULL;
CREATE INDEX crm_assignment_customer_idx ON crm_assignment (tenant_id, customer_id, started_at DESC, id DESC);

CREATE FUNCTION crm_assignment_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
       OR ROW(NEW.id, NEW.tenant_id, NEW.customer_id, NEW.manager_id, NEW.branch_code, NEW.started_at, NEW.reason, NEW.assigned_by)
          IS DISTINCT FROM
          ROW(OLD.id, OLD.tenant_id, OLD.customer_id, OLD.manager_id, OLD.branch_code, OLD.started_at, OLD.reason, OLD.assigned_by) THEN
        RAISE EXCEPTION 'who looked after a customer cannot be rewritten; it can only end, once'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_assignment_update BEFORE UPDATE ON crm_assignment
    FOR EACH ROW EXECUTE FUNCTION crm_assignment_guard();
CREATE TRIGGER crm_assignment_no_delete BEFORE DELETE ON crm_assignment
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_assignment_no_truncate BEFORE TRUNCATE ON crm_assignment
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
