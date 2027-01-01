-- 0026_crm_notes.sql — the customer record and notes about a customer (ticket W5, CRM step 1).
--
-- Design: docs/11-Build-Packs/crm/r1/ (data.md, permissions.md)
--
-- No category is supplied: they differ by institution, so the list is created empty.
-- Each later step adds the lists and columns it enforces.

CREATE TABLE crm_code (
    tenant_id  uuid           NOT NULL REFERENCES tenant (id),
    list       text           NOT NULL CHECK (list IN ('NOTE_CATEGORY')),
    code       text           NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    label      text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    position   integer        NOT NULL DEFAULT 0,
    status     text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, list, code)
);

CREATE FUNCTION crm_code_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(NEW.tenant_id, NEW.list, NEW.code) IS DISTINCT FROM ROW(OLD.tenant_id, OLD.list, OLD.code) THEN
        RAISE EXCEPTION 'a code cannot be renamed; retire it and add another'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_code_update BEFORE UPDATE ON crm_code
    FOR EACH ROW EXECUTE FUNCTION crm_code_guard();
CREATE TRIGGER crm_code_no_delete BEFORE DELETE ON crm_code
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_code_no_truncate BEFORE TRUNCATE ON crm_code
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- What TOVARYN knows about a customer of the core banking system. Created with the
-- first record about them. It holds no name and no account.
CREATE TABLE crm_customer (
    id              uuid           PRIMARY KEY,
    tenant_id       uuid           NOT NULL REFERENCES tenant (id),
    source_system   text           NOT NULL CHECK (char_length(source_system) BETWEEN 1 AND 100),
    customer_number text           NOT NULL CHECK (customer_number ~ '^[A-Za-z0-9._:-]{1,100}$'),
    -- The branch that looks after them. Nobody does until a manager says so (step 2):
    -- writing the first note must not give the writer's branch every other branch's notes.
    branch_code     text,
    version         integer        NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at      timestamptz(3) NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, source_system, customer_number),
    FOREIGN KEY (tenant_id, branch_code) REFERENCES branch (tenant_id, code)
);

CREATE FUNCTION crm_customer_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(NEW.id, NEW.tenant_id, NEW.source_system, NEW.customer_number, NEW.created_at)
       IS DISTINCT FROM ROW(OLD.id, OLD.tenant_id, OLD.source_system, OLD.customer_number, OLD.created_at) THEN
        RAISE EXCEPTION 'a customer record cannot become another customer''s'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_customer_update BEFORE UPDATE ON crm_customer
    FOR EACH ROW EXECUTE FUNCTION crm_customer_guard();
CREATE TRIGGER crm_customer_no_delete BEFORE DELETE ON crm_customer
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_customer_no_truncate BEFORE TRUNCATE ON crm_customer
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

CREATE TABLE crm_note (
    id              uuid           PRIMARY KEY,
    tenant_id       uuid           NOT NULL,
    customer_id     uuid           NOT NULL,
    level           text           NOT NULL CHECK (level IN ('STANDARD', 'RESTRICTED')),
    category        text,
    body            text           NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    -- Where it was written. Empty only while the institution has no branches.
    branch_code     text,
    author_id       uuid           NOT NULL,
    created_at      timestamptz(3) NOT NULL,
    withdrawn_by    uuid,
    withdrawn_at    timestamptz(3),
    withdraw_reason text           CHECK (char_length(btrim(withdraw_reason)) BETWEEN 1 AND 1000),
    CHECK (num_nonnulls(withdrawn_by, withdrawn_at, withdraw_reason) IN (0, 3)),
    FOREIGN KEY (tenant_id, customer_id)  REFERENCES crm_customer (tenant_id, id),
    FOREIGN KEY (tenant_id, branch_code)  REFERENCES branch (tenant_id, code),
    FOREIGN KEY (tenant_id, author_id)    REFERENCES staff_user (tenant_id, id),
    FOREIGN KEY (tenant_id, withdrawn_by) REFERENCES staff_user (tenant_id, id)
);
CREATE INDEX crm_note_customer_idx ON crm_note (tenant_id, customer_id, created_at DESC, id DESC);

CREATE FUNCTION crm_note_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.withdrawn_at IS NOT NULL THEN
        RAISE EXCEPTION 'a withdrawn note cannot be changed'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF ROW(NEW.id, NEW.tenant_id, NEW.customer_id, NEW.level, NEW.category, NEW.body, NEW.branch_code, NEW.author_id, NEW.created_at)
       IS DISTINCT FROM
       ROW(OLD.id, OLD.tenant_id, OLD.customer_id, OLD.level, OLD.category, OLD.body, OLD.branch_code, OLD.author_id, OLD.created_at) THEN
        RAISE EXCEPTION 'a note cannot be changed; withdraw it and write another'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER crm_note_update BEFORE UPDATE ON crm_note
    FOR EACH ROW EXECUTE FUNCTION crm_note_guard();
CREATE TRIGGER crm_note_no_delete BEFORE DELETE ON crm_note
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER crm_note_no_truncate BEFORE TRUNCATE ON crm_note
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
