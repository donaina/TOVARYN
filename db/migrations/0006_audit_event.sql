-- 0006_audit_event.sql — append-only audit evidence (ticket B12).
--
-- Grounded in docs/07-Database/11-Audit_Data_Model.md §5-§56 and
-- docs/03-Modules/Audit_and_Compliance_PRD.md (BANKOS-AUD-101, AUD-120, AUD-130).
--
-- Deliberate scope limits, so the absences are visible rather than accidental:
--
--   * One primary resource per event. Secondary resource references (§12) are
--     not modelled yet; an event still names the object it was about.
--   * No cryptographic hash chain, checksum or signed export (§51). The data
--     model says the mechanism requires architecture review, so this migration
--     provides mutation resistance and claims nothing more.
--   * No retention job, legal hold or partitioning (§46-§48). Retention is an
--     institutional/legal policy and no universal duration is defined.
--   * No network context: source IP, user agent and device reference (§19) need
--     a privacy and retention decision before they may be stored.
--
-- `event_type` is the PRD's event category; `action` is the machine-readable verb
-- (`case.created`, `workflow.approved`, …). The core entity (§5) carries both.

CREATE TABLE audit_event (
    id                   uuid        PRIMARY KEY,
    -- §16: a tenant-owned event carries a trusted tenant; a platform-wide event
    -- uses an explicit platform scope rather than a fake tenant.
    scope                text        NOT NULL CHECK (scope IN ('TENANT', 'PLATFORM')),
    tenant_id            uuid        REFERENCES tenant (id),
    event_type           text        NOT NULL
                                     CHECK (event_type IN ('SECURITY', 'ADMINISTRATIVE',
                                                           'BUSINESS_CONTROL', 'DATA_ACCESS')),
    action               text        NOT NULL,
    outcome              text        NOT NULL
                                     CHECK (outcome IN ('SUCCEEDED', 'FAILED', 'DENIED', 'PARTIAL')),
    -- §8. The enumeration is governed centrally; adding a member is a migration,
    -- so a new actor kind cannot appear by accident.
    actor_type           text        NOT NULL
                                     CHECK (actor_type IN ('USER', 'CUSTOMER', 'PARTNER_APPLICATION',
                                                           'SERVICE', 'SCHEDULED_JOB', 'SYSTEM',
                                                           'EXTERNAL_PROVIDER')),
    -- §9. A TOVARYN identity or registered external identity, kept as text so
    -- service and system actors do not need a synthetic staff row.
    actor_id             text        NOT NULL CHECK (actor_id <> ''),
    effective_actor_id   text,
    resource_type        text        NOT NULL CHECK (resource_type <> ''),
    resource_id          text        NOT NULL CHECK (resource_id <> ''),
    correlation_id       text,
    request_id           text,
    source_module        text        NOT NULL CHECK (source_module <> ''),
    channel              text,
    reason               text,
    workflow_instance_id uuid        REFERENCES workflow_instance (id),
    before_state         jsonb,
    after_state          jsonb,
    metadata             jsonb       NOT NULL DEFAULT '{}'::jsonb,
    -- Millisecond precision, deliberately. A keyset cursor carries this value as
    -- an ISO string derived from a JavaScript Date, which is millisecond-precise.
    -- Storing microseconds would let the cursor round down and skip rows between
    -- the truncated and stored values; the id remains the tiebreaker.
    occurred_at          timestamptz(3) NOT NULL,
    recorded_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT audit_event_scope_tenant_check
        CHECK ((scope = 'TENANT' AND tenant_id IS NOT NULL)
            OR (scope = 'PLATFORM' AND tenant_id IS NULL)),
    CONSTRAINT audit_event_action_format
        CHECK (action ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
    CONSTRAINT audit_event_resource_type_format
        CHECK (resource_type ~ '^[A-Z][A-Z0-9_]*$'),
    CONSTRAINT audit_event_correlation_format
        CHECK (correlation_id IS NULL OR correlation_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
    CONSTRAINT audit_event_request_format
        CHECK (request_id IS NULL OR request_id ~ '^[A-Za-z0-9_.:-]{1,80}$')
);

-- §45's documented search patterns. Every query the API exposes starts with the
-- tenant and a bounded time range, so those lead each index.
CREATE INDEX audit_event_tenant_time_idx
    ON audit_event (tenant_id, occurred_at DESC, id DESC);

CREATE INDEX audit_event_actor_time_idx
    ON audit_event (actor_id, occurred_at DESC);

CREATE INDEX audit_event_resource_time_idx
    ON audit_event (resource_type, resource_id, occurred_at DESC);

CREATE INDEX audit_event_correlation_idx
    ON audit_event (correlation_id)
    WHERE correlation_id IS NOT NULL;

CREATE INDEX audit_event_action_time_idx
    ON audit_event (action, occurred_at DESC);

-- §38/§39: historical events are append-oriented. A convention in application
-- code is not enough — one careless UPDATE would rewrite evidence — so the
-- database refuses mutation itself.
--
-- This is mutation resistance, not cryptographic tamper-evidence: the table owner
-- can still disable a trigger. Deployment must additionally withhold UPDATE,
-- DELETE and TRUNCATE from the application role; see the audit API contract.
CREATE FUNCTION audit_event_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_event is append-only: % is not permitted', TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER audit_event_no_update
    BEFORE UPDATE ON audit_event
    FOR EACH ROW EXECUTE FUNCTION audit_event_reject_mutation();

CREATE TRIGGER audit_event_no_delete
    BEFORE DELETE ON audit_event
    FOR EACH ROW EXECUTE FUNCTION audit_event_reject_mutation();

-- Row triggers do not fire for TRUNCATE, so removing history needs its own guard.
CREATE TRIGGER audit_event_no_truncate
    BEFORE TRUNCATE ON audit_event
    FOR EACH STATEMENT EXECUTE FUNCTION audit_event_reject_mutation();
