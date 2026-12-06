-- 0014_operation_resolution.sql — operator resolution of ambiguous outcomes (ticket B17).
--
-- When a core-banking write times out, the operation is left in UNKNOWN status:
-- the write may or may not have been applied, and read-back could not confirm.
-- An operator must be able to enquire into the outcome and resolve it
-- (SUCCEEDED or FAILED), recording evidence of what they found.
--
-- Dual-control: the resolver must not be the same person who initiated the
-- operation (the checker who approved the request) or the maker who created it.
-- That check is enforced in the domain layer; these columns are the durable
-- record of the resolution.
--
-- All new columns are nullable so this migration applies to a database that
-- already holds operation rows. A row without a resolution is simply unresolved.

ALTER TABLE operation
    ADD COLUMN resolved_at timestamptz,
    ADD COLUMN resolved_by uuid REFERENCES staff_user (id),
    ADD COLUMN resolution_note text,
    ADD COLUMN resolution_evidence_reference text;

-- Index for the worker alert query: oldest unresolved operations first.
CREATE INDEX operation_unresolved_idx
    ON operation (tenant_id, status, created_at)
    WHERE status = 'UNKNOWN';
