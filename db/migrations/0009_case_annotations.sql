-- 0009_case_annotations.sql — internal comments and append-only evidence
-- references (ticket B25b).
--
-- Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md:
--   * BANKOS-CASE-160 — internal comments.
--   * BANKOS-CASE-161 — customer-facing communication stays distinguishable. The
--     MVP stores only INTERNAL comments; B27 owns the governed send path.
--   * BANKOS-CASE-180 — evidence is referenced through the Enterprise Document
--     platform. TOVARYN stores the reference, never the bytes.
--   * BANKOS-CASE-181 — historical evidence shall not be silently replaced.
--
-- Why two tables rather than the general `CaseAssociation` model in LDM §25:
-- evidence carries append-only semantics and a document-uniqueness rule that a
-- generic association would not enforce. The general association model remains
-- deferred; this is the narrow, reviewed B25b association.
--
-- Why append-only triggers on comments too: the reviewed decision is that B25b
-- comments are append-only. Leaving that only in the API would make it a
-- convention rather than a property. A future retention/redaction mechanism must
-- use the same controlled path as audit evidence (`09-Data_Retention_and_Archival.md`
-- §45), not an ordinary UPDATE.

CREATE TABLE case_comment (
    id           uuid           PRIMARY KEY,
    tenant_id    uuid           NOT NULL REFERENCES tenant (id),
    case_id      uuid           NOT NULL REFERENCES case_record (id),
    author_id    uuid           NOT NULL REFERENCES staff_user (id),
    -- Customer-facing comments are B27. Constraining the column now means a
    -- future migration cannot mistake an MVP comment for an external one.
    visibility   text           NOT NULL DEFAULT 'INTERNAL'
                                CHECK (visibility = 'INTERNAL'),
    body         text           NOT NULL
                                CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    created_at   timestamptz(3) NOT NULL DEFAULT now()
);

CREATE INDEX case_comment_thread_idx
    ON case_comment (tenant_id, case_id, created_at, id);

CREATE TABLE case_evidence (
    id                 uuid           PRIMARY KEY,
    tenant_id          uuid           NOT NULL REFERENCES tenant (id),
    case_id            uuid           NOT NULL REFERENCES case_record (id),
    -- The Enterprise Document platform's identifier. Opaque to TOVARYN; no
    -- pattern is imposed because the document module's format is not defined.
    document_reference text           NOT NULL
                                      CHECK (char_length(btrim(document_reference)) BETWEEN 1 AND 200),
    title              text           NOT NULL
                                      CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    note               text           CHECK (note IS NULL
                                             OR char_length(btrim(note)) BETWEEN 1 AND 2000),
    added_by           uuid           NOT NULL REFERENCES staff_user (id),
    added_at           timestamptz(3) NOT NULL DEFAULT now(),
    -- Attaching the same document twice is a mistake, not a second piece of
    -- evidence. A new document version is a new reference from the platform.
    CONSTRAINT case_evidence_document_unique
        UNIQUE (tenant_id, case_id, document_reference)
);

CREATE INDEX case_evidence_thread_idx
    ON case_evidence (tenant_id, case_id, added_at, id);

-- ── Append-only enforcement (BANKOS-CASE-181) ────────────────────────────────
-- Row triggers do not fire for TRUNCATE, so it has its own statement trigger.
-- This is mutation resistance, not cryptographic integrity: deployment must also
-- withhold UPDATE/DELETE/TRUNCATE from the application role, as for audit_event.

CREATE FUNCTION case_annotation_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only (% rejected)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER case_comment_no_update
    BEFORE UPDATE ON case_comment
    FOR EACH ROW EXECUTE FUNCTION case_annotation_reject_mutation();

CREATE TRIGGER case_comment_no_delete
    BEFORE DELETE ON case_comment
    FOR EACH ROW EXECUTE FUNCTION case_annotation_reject_mutation();

CREATE TRIGGER case_comment_no_truncate
    BEFORE TRUNCATE ON case_comment
    FOR EACH STATEMENT EXECUTE FUNCTION case_annotation_reject_mutation();

CREATE TRIGGER case_evidence_no_update
    BEFORE UPDATE ON case_evidence
    FOR EACH ROW EXECUTE FUNCTION case_annotation_reject_mutation();

CREATE TRIGGER case_evidence_no_delete
    BEFORE DELETE ON case_evidence
    FOR EACH ROW EXECUTE FUNCTION case_annotation_reject_mutation();

CREATE TRIGGER case_evidence_no_truncate
    BEFORE TRUNCATE ON case_evidence
    FOR EACH STATEMENT EXECUTE FUNCTION case_annotation_reject_mutation();
