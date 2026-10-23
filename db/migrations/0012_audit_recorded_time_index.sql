-- 0012_audit_recorded_time_index.sql — retention eligibility by ingestion time
-- (ticket B12.2a.1).
--
-- `occurred_at` is supplied by the producer and remains the business event time
-- used for search and display. `recorded_at` is set by the database and is the
-- only safe clock for retention eligibility: a backdated event must not become
-- immediately deletable.
--
-- The status query and the future B12.2b deletion path filter by tenant and
-- `recorded_at < cutoff`, so this index leads with those columns. It is additive
-- and changes no existing row or trigger.

CREATE INDEX audit_event_tenant_recorded_idx
    ON audit_event (tenant_id, recorded_at, id);
