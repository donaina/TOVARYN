-- 0025_case_complaints_closing.sql — complaints, closing rules and the summary (ticket W5.4).
--
-- Design: docs/11-Build-Packs/case-management/r1/ (data.md, state-machine.md)
--
-- No category, channel, method or period is supplied. They differ by country and
-- institution (D29), so each list is created empty.

CREATE TABLE case_code (
    tenant_id  uuid           NOT NULL REFERENCES tenant (id),
    list       text           NOT NULL CHECK (list IN ('COMPLAINT_CATEGORY', 'CHANNEL', 'RESOLUTION_CATEGORY', 'CONTACT_METHOD')),
    code       text           NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    label      text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    position   integer        NOT NULL DEFAULT 0,
    status     text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, list, code)
);

ALTER TABLE case_type
    DROP CONSTRAINT case_type_complaint_not_ready,
    -- A forgotten setting asks for the second person rather than skips it.
    ADD COLUMN second_person_closes     boolean NOT NULL DEFAULT true,
    ADD COLUMN evidence_required        boolean NOT NULL DEFAULT false,
    ADD COLUMN acknowledgement_required boolean NOT NULL DEFAULT false,
    ADD COLUMN acknowledge_hours        integer CHECK (acknowledge_hours BETWEEN 1 AND 87600),
    ADD CONSTRAINT case_type_complaint_second_person CHECK (kind <> 'COMPLAINT' OR second_person_closes),
    ADD CONSTRAINT case_type_acknowledgement_check
        CHECK (kind = 'COMPLAINT' OR (NOT acknowledgement_required AND acknowledge_hours IS NULL));

-- A complaint cannot be opened, resolved or answered without all four lists, so
-- an active complaint type and an empty list can never exist together.
CREATE FUNCTION case_lists_missing(tenant uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT count(DISTINCT list) < 4 FROM case_code WHERE tenant_id = tenant AND status = 'ACTIVE';
$$;

CREATE FUNCTION case_type_complaint_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.kind = 'COMPLAINT' AND NEW.status = 'ACTIVE' AND case_lists_missing(NEW.tenant_id) THEN
        RAISE EXCEPTION 'load complaint categories, channels, resolution categories and contact methods before a complaint type'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER case_type_complaint_lists BEFORE INSERT OR UPDATE ON case_type
    FOR EACH ROW EXECUTE FUNCTION case_type_complaint_guard();

CREATE FUNCTION case_code_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(NEW.tenant_id, NEW.list, NEW.code) IS DISTINCT FROM ROW(OLD.tenant_id, OLD.list, OLD.code) THEN
        RAISE EXCEPTION 'a code cannot be renamed; retire it and add another'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF case_lists_missing(NEW.tenant_id)
       AND EXISTS (SELECT 1 FROM case_type WHERE tenant_id = NEW.tenant_id AND kind = 'COMPLAINT' AND status = 'ACTIVE') THEN
        RAISE EXCEPTION 'this is the last active code on its list; retire the complaint types first'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER case_code_update AFTER UPDATE ON case_code
    FOR EACH ROW EXECUTE FUNCTION case_code_guard();
CREATE TRIGGER case_code_no_delete BEFORE DELETE ON case_code
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_code_no_truncate BEFORE TRUNCATE ON case_code
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- The rules are copied from the type when a case is opened. Existing cases gain none.
ALTER TABLE case_record
    ADD COLUMN second_person_closes     boolean NOT NULL DEFAULT false,
    ADD COLUMN evidence_required        boolean NOT NULL DEFAULT false,
    ADD COLUMN acknowledgement_required boolean NOT NULL DEFAULT false,
    -- Whoever resolved it last. Kept after reopening.
    ADD COLUMN resolved_by              uuid,
    -- For the summary. Empty for a case resolved before this release.
    ADD COLUMN first_resolved_at        timestamptz(3),
    ADD COLUMN first_closed_at          timestamptz(3),
    ADD COLUMN reopen_count             integer NOT NULL DEFAULT 0 CHECK (reopen_count >= 0),
    ADD CONSTRAINT case_record_resolved_by_fk FOREIGN KEY (tenant_id, resolved_by) REFERENCES staff_user (tenant_id, id),
    -- Also stops the previous release, which knows nothing of complaints, from opening one.
    ADD CONSTRAINT case_record_complaint_second_person CHECK (kind <> 'COMPLAINT' OR second_person_closes);

CREATE TABLE case_complaint (
    tenant_id           uuid           NOT NULL,
    case_id             uuid           NOT NULL,
    category            text           NOT NULL,
    channel             text           NOT NULL,
    received_at         timestamptz(3) NOT NULL,
    statement           text           NOT NULL CHECK (char_length(btrim(statement)) BETWEEN 1 AND 4000),
    acknowledge_due_at  timestamptz(3),
    -- Both belong to the present resolution, and are cleared when the case leaves it.
    resolution_category text,
    no_answer_reason    text           CHECK (char_length(btrim(no_answer_reason)) BETWEEN 1 AND 1000),
    PRIMARY KEY (tenant_id, case_id),
    FOREIGN KEY (tenant_id, case_id) REFERENCES case_record (tenant_id, id)
);

CREATE FUNCTION case_complaint_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(OLD.tenant_id, OLD.case_id, OLD.category, OLD.channel, OLD.received_at, OLD.statement, OLD.acknowledge_due_at)
       IS DISTINCT FROM
       ROW(NEW.tenant_id, NEW.case_id, NEW.category, NEW.channel, NEW.received_at, NEW.statement, NEW.acknowledge_due_at) THEN
        RAISE EXCEPTION 'what was recorded when a complaint arrived cannot be changed'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER case_complaint_update BEFORE UPDATE ON case_complaint
    FOR EACH ROW EXECUTE FUNCTION case_complaint_guard();
CREATE TRIGGER case_complaint_no_delete BEFORE DELETE ON case_complaint
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_complaint_no_truncate BEFORE TRUNCATE ON case_complaint
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- What staff say they told the customer. TOVARYN sends nothing (owner's decision 6).
CREATE TABLE case_contact (
    id           uuid           PRIMARY KEY,
    tenant_id    uuid           NOT NULL,
    case_id      uuid           NOT NULL,
    kind         text           NOT NULL CHECK (kind IN ('ACKNOWLEDGEMENT', 'FINAL_ANSWER')),
    method       text           NOT NULL,
    contacted_at timestamptz(3) NOT NULL,
    note         text           NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 4000),
    -- The case's own count when this was recorded: an answer given before the case
    -- was last reopened does not answer the customer again.
    reopen_count integer        NOT NULL CHECK (reopen_count >= 0),
    recorded_by  uuid           NOT NULL,
    created_at   timestamptz(3) NOT NULL,
    FOREIGN KEY (tenant_id, case_id)     REFERENCES case_complaint (tenant_id, case_id),
    FOREIGN KEY (tenant_id, recorded_by) REFERENCES staff_user (tenant_id, id)
);
CREATE INDEX case_contact_case_idx ON case_contact (tenant_id, case_id, created_at, id);

CREATE TRIGGER case_contact_no_update BEFORE UPDATE ON case_contact
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_contact_no_delete BEFORE DELETE ON case_contact
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_contact_no_truncate BEFORE TRUNCATE ON case_contact
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- Why a complaint closed without an answer is kept as a comment too, because reopening clears it.
ALTER TABLE case_comment DROP CONSTRAINT case_comment_purpose_check;
ALTER TABLE case_comment ADD CONSTRAINT case_comment_purpose_check
    CHECK (purpose IN ('COMMENT', 'ESCALATED', 'DEADLINE_MOVED', 'BRANCH_MOVED', 'SENT_BACK', 'REOPENED', 'RESOLVED', 'NO_ANSWER'));
CREATE INDEX case_comment_reopened_idx ON case_comment (tenant_id, created_at) WHERE purpose = 'REOPENED';
