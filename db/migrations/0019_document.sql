-- 0019_document.sql — document records (ticket W4.1).
--
-- Design: docs/11-Build-Packs/document-management/r1/data.md
--
-- Files are encrypted by the API and kept in object storage; these tables hold
-- what TOVARYN knows about them. Nothing can be deleted: retention is undecided
-- (D12, D15). No document type is seeded, because the list is each
-- institution's decision, and without one nothing can be uploaded.

CREATE TABLE document_type (
    tenant_id      uuid           NOT NULL REFERENCES tenant (id),
    code           text           NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
    label          text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    classification text           NOT NULL DEFAULT 'RESTRICTED'
                                  CHECK (classification IN ('CONFIDENTIAL', 'RESTRICTED')),
    expiry_rule    text           NOT NULL DEFAULT 'OPTIONAL'
                                  CHECK (expiry_rule IN ('NONE', 'OPTIONAL', 'REQUIRED')),
    status         text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at     timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, code)
);

CREATE TABLE document (
    id             uuid           PRIMARY KEY,
    tenant_id      uuid           NOT NULL REFERENCES tenant (id),
    document_type  text           NOT NULL,
    -- Copied from the type, so loosening a type later does not loosen old papers.
    classification text           NOT NULL CHECK (classification IN ('CONFIDENTIAL', 'RESTRICTED')),
    title          text           NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    source         text           NOT NULL DEFAULT 'STAFF_UPLOAD' CHECK (source = 'STAFF_UPLOAD'),
    created_by     uuid           NOT NULL REFERENCES staff_user (id),
    created_at     timestamptz(3) NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, document_type) REFERENCES document_type (tenant_id, code)
);

CREATE TABLE document_version (
    id               uuid           PRIMARY KEY,
    tenant_id        uuid           NOT NULL,
    document_id      uuid           NOT NULL,
    version_number   integer        NOT NULL CHECK (version_number >= 1),
    content_state    text           NOT NULL DEFAULT 'AWAITING_CONTENT'
                                    CHECK (content_state IN ('AWAITING_CONTENT', 'SCANNING', 'AVAILABLE',
                                                             'QUARANTINED', 'REFUSED', 'ABANDONED')),
    check_state      text           NOT NULL DEFAULT 'UNVERIFIED'
                                    CHECK (check_state IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')),
    original_name    text           NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 200),
    issue_date       date,
    expiry_date      date,
    -- Set together, once, when the file has been stored.
    object_key       text           UNIQUE,
    media_type       text           CHECK (media_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    size_bytes       bigint         CHECK (size_bytes > 0),
    sha256           bytea          CHECK (octet_length(sha256) = 32),
    key_id           text,
    wrapped_key      bytea,
    nonce            bytea,
    stored_at        timestamptz(3),
    -- Written by the scan worker (W4.2).
    scan_result      text,
    scan_engine      text,
    scan_signatures  text,
    scanned_at       timestamptz(3),
    scan_attempts    integer        NOT NULL DEFAULT 0,
    scan_due_at      timestamptz(3),
    scan_lease_until timestamptz(3),
    uploaded_by      uuid           NOT NULL REFERENCES staff_user (id),
    created_at       timestamptz(3) NOT NULL DEFAULT now(),
    checked_by       uuid           REFERENCES staff_user (id),
    checked_at       timestamptz(3),
    check_reason     text           CHECK (char_length(btrim(check_reason)) BETWEEN 1 AND 1000),
    UNIQUE (tenant_id, id),
    UNIQUE (document_id, version_number),
    FOREIGN KEY (tenant_id, document_id) REFERENCES document (tenant_id, id),
    CHECK (issue_date IS NULL OR expiry_date IS NULL OR issue_date <= expiry_date),
    -- A version either has a whole file or none of one.
    CONSTRAINT document_version_file_complete CHECK (
        num_nonnulls(object_key, media_type, size_bytes, sha256, key_id, wrapped_key, nonce, stored_at)
          = CASE WHEN content_state IN ('AWAITING_CONTENT', 'ABANDONED') THEN 0 ELSE 8 END
    ),
    -- Two people: whoever uploaded a file cannot be the one who checked it.
    CONSTRAINT document_version_check_complete CHECK (
        (check_state = 'UNVERIFIED' AND checked_by IS NULL AND checked_at IS NULL)
        OR (check_state <> 'UNVERIFIED' AND checked_by IS NOT NULL AND checked_at IS NOT NULL
            AND checked_by <> uploaded_by)
    )
);

CREATE INDEX document_version_scan_idx ON document_version (scan_due_at) WHERE content_state = 'SCANNING';
CREATE INDEX document_version_expiry_idx ON document_version (tenant_id, expiry_date) WHERE expiry_date IS NOT NULL;
CREATE INDEX document_version_sha256_idx ON document_version (tenant_id, sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX document_version_uploader_idx ON document_version (uploaded_by, created_at);

CREATE TABLE document_link (
    id             uuid           PRIMARY KEY,
    tenant_id      uuid           NOT NULL,
    document_id    uuid           NOT NULL,
    linked_type    text           NOT NULL CHECK (linked_type IN ('CASE', 'CUSTOMER', 'REQUEST')),
    linked_id      text           NOT NULL CHECK (char_length(linked_id) BETWEEN 1 AND 200),
    added_by       uuid           NOT NULL REFERENCES staff_user (id),
    added_at       timestamptz(3) NOT NULL DEFAULT now(),
    removed_by     uuid           REFERENCES staff_user (id),
    removed_at     timestamptz(3),
    removed_reason text           CHECK (char_length(btrim(removed_reason)) BETWEEN 1 AND 1000),
    FOREIGN KEY (tenant_id, document_id) REFERENCES document (tenant_id, id),
    CHECK (num_nonnulls(removed_by, removed_at, removed_reason) IN (0, 3))
);

CREATE UNIQUE INDEX document_link_current_idx
    ON document_link (tenant_id, linked_type, linked_id, document_id) WHERE removed_at IS NULL;
CREATE INDEX document_link_document_idx ON document_link (tenant_id, document_id);

-- Evidence can point at one exact version. Older typed references stay as they are.
ALTER TABLE case_evidence ADD COLUMN document_version_id uuid,
    ADD CONSTRAINT case_evidence_document_version_fk
        FOREIGN KEY (tenant_id, document_version_id) REFERENCES document_version (tenant_id, id);

-- ── What may change ──────────────────────────────────────────────────────────

CREATE FUNCTION document_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% cannot be changed this way (% rejected)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE FUNCTION document_version_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(OLD.id, OLD.tenant_id, OLD.document_id, OLD.version_number, OLD.original_name, OLD.issue_date,
           OLD.expiry_date, OLD.uploaded_by, OLD.created_at)
       IS DISTINCT FROM
       ROW(NEW.id, NEW.tenant_id, NEW.document_id, NEW.version_number, NEW.original_name, NEW.issue_date,
           NEW.expiry_date, NEW.uploaded_by, NEW.created_at) THEN
        RAISE EXCEPTION 'document_version details cannot be changed; add a new version'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- key_id and wrapped_key may change: that is how the master key is replaced.
    IF OLD.object_key IS NOT NULL
       AND ROW(OLD.object_key, OLD.media_type, OLD.size_bytes, OLD.sha256, OLD.nonce, OLD.stored_at)
           IS DISTINCT FROM
           ROW(NEW.object_key, NEW.media_type, NEW.size_bytes, NEW.sha256, NEW.nonce, NEW.stored_at) THEN
        RAISE EXCEPTION 'a stored file cannot be replaced; add a new version'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF NEW.content_state <> OLD.content_state
       AND (OLD.content_state, NEW.content_state) NOT IN (
            ('AWAITING_CONTENT', 'SCANNING'), ('AWAITING_CONTENT', 'ABANDONED'),
            ('SCANNING', 'AVAILABLE'), ('SCANNING', 'QUARANTINED'), ('SCANNING', 'REFUSED')) THEN
        RAISE EXCEPTION 'document_version cannot go from % to %', OLD.content_state, NEW.content_state
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF NEW.check_state <> OLD.check_state
       AND ((OLD.check_state, NEW.check_state) NOT IN (
                ('UNVERIFIED', 'VERIFIED'), ('UNVERIFIED', 'REJECTED'), ('VERIFIED', 'REJECTED'))
            OR NEW.content_state <> 'AVAILABLE') THEN
        RAISE EXCEPTION 'document_version cannot go from % to %', OLD.check_state, NEW.check_state
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION document_link_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.removed_at IS NOT NULL
       OR ROW(OLD.id, OLD.tenant_id, OLD.document_id, OLD.linked_type, OLD.linked_id, OLD.added_by, OLD.added_at)
          IS DISTINCT FROM
          ROW(NEW.id, NEW.tenant_id, NEW.document_id, NEW.linked_type, NEW.linked_id, NEW.added_by, NEW.added_at) THEN
        RAISE EXCEPTION 'a document link can only be removed, once'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER document_no_update BEFORE UPDATE OR DELETE ON document
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER document_no_truncate BEFORE TRUNCATE ON document
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

CREATE TRIGGER document_version_update BEFORE UPDATE ON document_version
    FOR EACH ROW EXECUTE FUNCTION document_version_guard();
CREATE TRIGGER document_version_no_delete BEFORE DELETE ON document_version
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER document_version_no_truncate BEFORE TRUNCATE ON document_version
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

CREATE TRIGGER document_link_update BEFORE UPDATE ON document_link
    FOR EACH ROW EXECUTE FUNCTION document_link_guard();
CREATE TRIGGER document_link_no_delete BEFORE DELETE ON document_link
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER document_link_no_truncate BEFORE TRUNCATE ON document_link
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
