-- 0013_external_links.sql — CBA-derived external link registry (ticket B05b).
--
-- Links a TOVARYN-owned record to a CBA-side identifier that TOVARYN does not own.
-- The CBA remains authoritative for the linked record (client, savings account,
-- etc.); this table only records the correspondence confirmed by read-back after
-- an approved adapter write. TOVARYN never copies authoritative state here.
--
-- B05b is CBA-derived and waits for B03 deployed-version contract probes; B03
-- probes are complete (b02/fixtures/probe-results.md).
--
-- Grounded in:
--   docs/07-Database/03-Logical_Data_Model.md §3 (LDM-PRN-003: external system IDs
--     stored separately), §11 (CustomerReference), §13 (AccountReference)
--   docs/07-Database/02-Data_Ownership_Model.md §31 (copy registration:
--     source_system, source_identifier, source_updated_at, copied_at,
--     freshness_status)
--   B03 deployed-version contract probes: client create returns clientId;
--     savings application create returns savingsId; both are CBA-owned.
--
-- No vendor names appear here: source_system is a deployment-configured value,
-- not a hard-coded product name.

CREATE TABLE external_link (
    id                 uuid        PRIMARY KEY,
    tenant_id          uuid        NOT NULL REFERENCES tenant (id),
    -- TOVARYN side: the request or case that caused the link.
    local_entity_type  text        NOT NULL
                              CHECK (local_entity_type IN ('operational_request', 'case_record')),
    local_entity_id    uuid        NOT NULL,
    -- CBA side: what the core bank owns and TOVARYN only references.
    source_system      text        NOT NULL
                                  CHECK (source_system ~ '^[a-z][a-z0-9_.-]{0,63}$'),
    source_entity_type text        NOT NULL
                              CHECK (source_entity_type IN ('client', 'savings_account')),
    source_entity_id   text        NOT NULL
                                  CHECK (char_length(btrim(source_entity_id)) BETWEEN 1 AND 200),
    -- Copy registration (Data_Ownership_Model §31).
    source_updated_at  timestamptz,
    copied_at          timestamptz NOT NULL DEFAULT now(),
    freshness_status   text        NOT NULL DEFAULT 'COPIED'
                                  CHECK (freshness_status IN ('COPIED', 'STALE', 'UNVERIFIED')),
    -- Optimistic lock.
    version            integer     NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    -- One link per local entity per source entity type (an onboarding request
    -- creates one client; a savings application creates one savings account; a
    -- case may reference several).
    CONSTRAINT external_link_local_unique
        UNIQUE (tenant_id, local_entity_type, local_entity_id, source_entity_type),
    -- The same CBA entity must not be linked twice from the same tenant and
    -- source system.
    CONSTRAINT external_link_source_unique
        UNIQUE (tenant_id, source_system, source_entity_type, source_entity_id)
);

CREATE INDEX external_link_local_idx
    ON external_link (tenant_id, local_entity_type, local_entity_id);

CREATE INDEX external_link_source_idx
    ON external_link (tenant_id, source_system, source_entity_type, source_entity_id);
