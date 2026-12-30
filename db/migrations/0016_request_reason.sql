-- 0016_request_reason.sql — the reason on a request (issue #179).
--
-- The maker's reason code was written to the audit event only, so the checker
-- could not be shown why a request was made. The request now carries it. The
-- audit event stays as it was: it is the evidence, this is the working copy.
--
-- Existing requests take their reason from their own creation event. A request
-- without one keeps NULL, which is shown as "not recorded".

ALTER TABLE operational_request
    ADD COLUMN reason_code text
        CHECK (reason_code IS NULL OR reason_code <> '');

UPDATE operational_request r
   SET reason_code = a.metadata ->> 'reason_code'
  FROM audit_event a
 WHERE a.tenant_id = r.tenant_id
   AND a.resource_type = 'OPERATIONAL_REQUEST'
   AND a.resource_id = r.id::text
   AND a.action = 'request.created'
   AND COALESCE(a.metadata ->> 'reason_code', '') <> '';

-- A customer's page lists the cases about that customer, newest first.
CREATE INDEX case_record_customer_idx
    ON case_record (tenant_id, customer_reference, opened_at DESC, id DESC)
    WHERE customer_reference IS NOT NULL;
