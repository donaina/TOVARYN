-- 0011_retention_policy_and_hold.sql — retention configuration and legal hold
-- (ticket B12.2a).
--
-- Grounded in docs/07-Database/09-Data_Retention_and_Archival.md:
--   * §3/§57 — retention is configured centrally by data category.
--   * §7/§8 — active and archive retention are distinguishable.
--   * §20-§23 — legal/regulatory holds prevent ordinary deletion and are audited.
--   * §58 — a material policy change keeps an identifiable version.
--   * §61 — operators need bounded backlog and hold counts.
--   * §65 — no universal duration is invented.
--
-- This migration deliberately seeds nothing. A tenant has no retention policy
-- until an institution supplies one, and every policy starts disabled. There is
-- no deletion path in B12.2a; the status query is read-only. B12.2b owns the
-- disabled-by-default retention job and the controlled append-only exception.
--
-- `data_category` is an open, shape-checked vocabulary rather than a seeded enum:
-- the deployment decides which categories it governs. `audit_event` is the only
-- category the status query knows how to count today; other categories are
-- reported as unsupported rather than guessed.

CREATE TABLE retention_policy (
    id                    uuid        PRIMARY KEY,
    tenant_id             uuid        NOT NULL REFERENCES tenant (id),
    data_category         text        NOT NULL
                                      CHECK (data_category ~ '^[a-z][a-z0-9_.-]{0,63}$'),
    -- Positive values are required. A deployment that has not chosen a duration
    -- simply has no policy row; it must not encode "unset" as zero or NULL.
    active_retention_days integer     NOT NULL CHECK (active_retention_days > 0),
    archive_retention_days integer    NOT NULL
                                      CHECK (archive_retention_days >= active_retention_days),
    enabled               boolean     NOT NULL DEFAULT false,
    version               integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at            timestamptz(3) NOT NULL DEFAULT now(),
    updated_at            timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT retention_policy_category_unique UNIQUE (tenant_id, data_category)
);

CREATE INDEX retention_policy_tenant_idx
    ON retention_policy (tenant_id, data_category);

-- §58: the current row is a pointer to the latest version, but the version rows
-- are the history. They are immutable insert-only records, so a policy change
-- cannot silently rewrite what was applied in the past.
CREATE TABLE retention_policy_version (
    policy_id             uuid        NOT NULL REFERENCES retention_policy (id),
    tenant_id             uuid        NOT NULL REFERENCES tenant (id),
    data_category         text        NOT NULL
                                      CHECK (data_category ~ '^[a-z][a-z0-9_.-]{0,63}$'),
    version               integer     NOT NULL CHECK (version >= 1),
    active_retention_days integer     NOT NULL CHECK (active_retention_days > 0),
    archive_retention_days integer    NOT NULL
                                      CHECK (archive_retention_days >= active_retention_days),
    enabled               boolean     NOT NULL,
    effective_from        timestamptz(3) NOT NULL,
    created_at            timestamptz(3) NOT NULL DEFAULT now(),
    created_by            text        NOT NULL
                                      CHECK (char_length(btrim(created_by)) BETWEEN 1 AND 200),
    PRIMARY KEY (policy_id, version)
);

CREATE INDEX retention_policy_version_tenant_idx
    ON retention_policy_version (tenant_id, data_category, version DESC);

CREATE FUNCTION retention_history_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only (% rejected)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER retention_policy_version_no_update
    BEFORE UPDATE ON retention_policy_version
    FOR EACH ROW EXECUTE FUNCTION retention_history_reject_mutation();

CREATE TRIGGER retention_policy_version_no_delete
    BEFORE DELETE ON retention_policy_version
    FOR EACH ROW EXECUTE FUNCTION retention_history_reject_mutation();

CREATE TRIGGER retention_policy_version_no_truncate
    BEFORE TRUNCATE ON retention_policy_version
    FOR EACH STATEMENT EXECUTE FUNCTION retention_history_reject_mutation();

-- §20-§22. A hold is category-wide unless it names a resource or a record-time
-- range; both may be combined. The resource fields are text for the same reason
-- audit_event's are: a resource may be identified by a reference, not only a UUID.
CREATE TABLE retention_hold (
    id             uuid        PRIMARY KEY,
    tenant_id      uuid        NOT NULL REFERENCES tenant (id),
    data_category  text        NOT NULL
                               CHECK (data_category ~ '^[a-z][a-z0-9_.-]{0,63}$'),
    resource_type  text        CHECK (resource_type IS NULL
                                      OR resource_type ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    resource_id    text        CHECK (resource_id IS NULL
                                      OR char_length(btrim(resource_id)) BETWEEN 1 AND 200),
    scope_from     timestamptz(3),
    scope_to       timestamptz(3),
    reason         text        NOT NULL
                               CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
    authority      text        NOT NULL
                               CHECK (char_length(btrim(authority)) BETWEEN 1 AND 200),
    effective_from timestamptz(3) NOT NULL DEFAULT now(),
    released_at    timestamptz(3),
    released_by    text        CHECK (released_by IS NULL
                                      OR char_length(btrim(released_by)) BETWEEN 1 AND 200),
    release_reason text        CHECK (release_reason IS NULL
                                      OR char_length(btrim(release_reason)) BETWEEN 1 AND 1000),
    created_by     text        NOT NULL
                               CHECK (char_length(btrim(created_by)) BETWEEN 1 AND 200),
    created_at     timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT retention_hold_resource_pair_check
        CHECK ((resource_type IS NULL) = (resource_id IS NULL)),
    CONSTRAINT retention_hold_scope_order_check
        CHECK (scope_to IS NULL OR scope_from IS NULL OR scope_to > scope_from),
    CONSTRAINT retention_hold_release_check
        CHECK (released_at IS NULL OR released_by IS NOT NULL),
    CONSTRAINT retention_hold_release_reason_requires_release_check
        CHECK (release_reason IS NULL OR released_at IS NOT NULL)
);

-- The deletion/status query asks for active holds by tenant and category.
CREATE INDEX retention_hold_active_idx
    ON retention_hold (tenant_id, data_category, effective_from)
    WHERE released_at IS NULL;

CREATE INDEX retention_hold_resource_idx
    ON retention_hold (tenant_id, resource_type, resource_id)
    WHERE resource_type IS NOT NULL;

-- A hold's scope is evidence: it must not be narrowed after the fact, and a
-- released hold must not be reopened. The only permitted UPDATE is the one-way
-- transition from active to released (with an actor and a reason).
CREATE FUNCTION retention_hold_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.released_at IS NOT NULL THEN
        RAISE EXCEPTION 'released retention_hold is immutable'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.data_category IS DISTINCT FROM OLD.data_category
       OR NEW.resource_type IS DISTINCT FROM OLD.resource_type
       OR NEW.resource_id IS DISTINCT FROM OLD.resource_id
       OR NEW.scope_from IS DISTINCT FROM OLD.scope_from
       OR NEW.scope_to IS DISTINCT FROM OLD.scope_to
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.authority IS DISTINCT FROM OLD.authority
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'retention_hold scope is immutable'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF NEW.released_at IS NULL
       AND (NEW.released_by IS NOT NULL OR NEW.release_reason IS NOT NULL) THEN
        RAISE EXCEPTION 'release fields require released_at'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.released_at IS NOT NULL
       AND (NEW.released_by IS NULL OR NEW.release_reason IS NULL) THEN
        RAISE EXCEPTION 'released_at requires released_by and release_reason'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER retention_hold_guard
    BEFORE UPDATE ON retention_hold
    FOR EACH ROW EXECUTE FUNCTION retention_hold_guard();

CREATE TRIGGER retention_hold_no_delete
    BEFORE DELETE ON retention_hold
    FOR EACH ROW EXECUTE FUNCTION retention_history_reject_mutation();

CREATE TRIGGER retention_hold_no_truncate
    BEFORE TRUNCATE ON retention_hold
    FOR EACH STATEMENT EXECUTE FUNCTION retention_history_reject_mutation();
