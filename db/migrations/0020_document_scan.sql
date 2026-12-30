-- 0020_document_scan.sql — virus scan results (ticket W4.2).
--
-- A file can only be opened once it is AVAILABLE, so the database itself refuses
-- that state without a recorded clean scan. Design:
-- docs/11-Build-Packs/document-management/r1/state-machine.md

ALTER TABLE document_version ADD CONSTRAINT document_version_scan_recorded CHECK (
    CASE
        WHEN content_state IN ('AVAILABLE', 'QUARANTINED', 'REFUSED') THEN
            scan_result IS NOT DISTINCT FROM
                CASE content_state WHEN 'AVAILABLE' THEN 'CLEAN' WHEN 'QUARANTINED' THEN 'MALWARE' ELSE 'UNCHECKABLE' END
            AND num_nonnulls(scan_engine, scan_signatures, scanned_at) = 3
        ELSE num_nonnulls(scan_result, scan_engine, scan_signatures, scanned_at) = 0
    END
);

CREATE FUNCTION document_version_scan_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'a recorded scan result cannot be changed'
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER document_version_scan_final BEFORE UPDATE ON document_version
    FOR EACH ROW
    WHEN (OLD.scan_result IS NOT NULL
          AND ROW(OLD.scan_result, OLD.scan_engine, OLD.scan_signatures, OLD.scanned_at)
              IS DISTINCT FROM ROW(NEW.scan_result, NEW.scan_engine, NEW.scan_signatures, NEW.scanned_at))
    EXECUTE FUNCTION document_version_scan_guard();

-- For closing uploads that never got their file.
CREATE INDEX document_version_unfinished_idx ON document_version (created_at) WHERE content_state = 'AWAITING_CONTENT';
