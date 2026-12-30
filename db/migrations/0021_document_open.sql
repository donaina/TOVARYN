-- 0021_document_open.sql — indexes for listing and unlinking documents (W4.3).

CREATE INDEX document_newest_idx ON document (tenant_id, created_at DESC, id DESC);

-- A link cannot be removed while the case relies on the document as evidence.
CREATE INDEX case_evidence_document_version_idx
    ON case_evidence (tenant_id, document_version_id) WHERE document_version_id IS NOT NULL;
