-- 0022_case_visibility.sql — who can see a case (ticket W5.1).
--
-- Design: docs/11-Build-Packs/case-management/r1/ (data.md, permissions.md)
--
-- Both lists are created empty, because their contents are each institution's
-- decision. While an institution has no branches, cases are not limited by
-- branch; while it has no active case type, any well-formed code is accepted.
-- Neither list can be emptied again: loading the first branch is what starts
-- the branch check, so removing branches must not switch it off.

CREATE TABLE branch (
    tenant_id  uuid           NOT NULL REFERENCES tenant (id),
    -- Equals the value in a staff profile's branch_ids.
    code       text           NOT NULL CHECK (code = btrim(code) AND char_length(code) BETWEEN 1 AND 100),
    label      text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    status     text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, code)
);

CREATE TABLE case_type (
    tenant_id  uuid           NOT NULL REFERENCES tenant (id),
    code       text           NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    label      text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    kind       text           NOT NULL CHECK (kind IN ('STANDARD', 'COMPLAINT')),
    -- A forgotten setting hides rather than shows.
    restricted boolean        NOT NULL DEFAULT true,
    status     text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, code),
    -- A complaint needs its own facts and closing rules (W5.4). Until those are
    -- built, the type can be written down but not used. W5.4 drops this.
    CONSTRAINT case_type_complaint_not_ready CHECK (kind <> 'COMPLAINT' OR status = 'RETIRED')
);

CREATE TRIGGER branch_no_delete BEFORE DELETE ON branch
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER branch_no_truncate BEFORE TRUNCATE ON branch
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_type_no_delete BEFORE DELETE ON case_type
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER case_type_no_truncate BEFORE TRUNCATE ON case_type
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- kind and restricted are copied from the type when a case is opened, so
-- loosening a type later does not reveal older cases.
ALTER TABLE case_record
    ADD COLUMN kind        text    NOT NULL DEFAULT 'STANDARD' CHECK (kind IN ('STANDARD', 'COMPLAINT')),
    ADD COLUMN restricted  boolean NOT NULL DEFAULT false,
    ADD COLUMN branch_code text,
    ADD CONSTRAINT case_record_branch_fk FOREIGN KEY (tenant_id, branch_code) REFERENCES branch (tenant_id, code);

CREATE INDEX case_record_branch_idx
    ON case_record (tenant_id, branch_code, status, opened_at DESC, id DESC);

-- A reason given with a command is kept as an internal comment that says so.
ALTER TABLE case_comment
    ADD COLUMN purpose text NOT NULL DEFAULT 'COMMENT'
        CHECK (purpose IN ('COMMENT', 'ESCALATED', 'DEADLINE_MOVED', 'BRANCH_MOVED', 'SENT_BACK', 'REOPENED'));
