-- 0001_init.sql — TOVARYN CBA-independent baseline schema (ticket B06).
--
-- Grounded in docs/07-Database/03-Logical_Data_Model.md (§5 tenant, §7 staff
-- identity, §16–22 operations/workflow, §23 case) and docs/07-Database/
-- 02-Data_Ownership_Model.md §3 (ownership rule).
--
-- Deliberate scope limits:
--   * TOVARYN-owned records only. No ledger, balance, deposit, loan or GL table:
--     those are CBA-owned (01-System_Context.md §7.1).
--   * No `external_links` table. Linking a TOVARYN record to a CBA record is
--     CBA-derived (B05b) and waits for the B03 probes.
--   * CBA-side values appear only as non-authoritative text references, never as
--     copied authoritative state.
--   * No PostgreSQL enum types: constrained text is used instead, per
--     docs/07-Database/07-Migration_Strategy.md §17 (enum evolution is restrictive).
--
-- The runner wraps this file in a transaction and records it in schema_migrations.

-- §5 Tenant (platform-global: a tenant is not itself tenant-owned).
CREATE TABLE tenant (
    id           uuid        PRIMARY KEY,
    code         text        NOT NULL UNIQUE,
    display_name text        NOT NULL,
    status       text        NOT NULL DEFAULT 'ACTIVE'
                             CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

-- §7 Staff identity. `external_subject` is the identity-provider subject (B08).
CREATE TABLE staff_user (
    id               uuid        PRIMARY KEY,
    tenant_id        uuid        NOT NULL REFERENCES tenant (id),
    external_subject text        NOT NULL,
    display_name     text        NOT NULL,
    status           text        NOT NULL DEFAULT 'ACTIVE'
                                  CHECK (status IN ('ACTIVE', 'DISABLED')),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    -- tenant-scoped uniqueness: the same subject may exist per institution
    CONSTRAINT staff_user_tenant_subject_key UNIQUE (tenant_id, external_subject)
);

-- §23 Case (minimal). Case status never changes a CBA operation's UNKNOWN state.
CREATE TABLE case_record (
    id         uuid        PRIMARY KEY,
    tenant_id  uuid        NOT NULL REFERENCES tenant (id),
    case_type  text        NOT NULL,
    status     text        NOT NULL
                           CHECK (status IN ('OPEN', 'PENDING', 'CLOSED')),
    summary    text,
    opened_by  uuid        NOT NULL REFERENCES staff_user (id),
    opened_at  timestamptz NOT NULL DEFAULT now(),
    closed_at  timestamptz
);

-- §20 Workflow instance. `business_reference_id` points at a TOVARYN object.
CREATE TABLE workflow_instance (
    id                      uuid        PRIMARY KEY,
    tenant_id               uuid        NOT NULL REFERENCES tenant (id),
    definition_version      text        NOT NULL,
    business_reference_type text        NOT NULL,
    business_reference_id   uuid        NOT NULL,
    status                  text        NOT NULL DEFAULT 'OPEN'
                                        CHECK (status IN ('OPEN', 'COMPLETED', 'CANCELLED')),
    started_by              uuid        NOT NULL REFERENCES staff_user (id),
    started_at              timestamptz NOT NULL DEFAULT now(),
    completed_at            timestamptz
);

CREATE INDEX workflow_instance_reference_idx
    ON workflow_instance (tenant_id, business_reference_type, business_reference_id);

-- §21 Workflow task.
CREATE TABLE workflow_task (
    id                   uuid        PRIMARY KEY,
    tenant_id            uuid        NOT NULL REFERENCES tenant (id),
    workflow_instance_id uuid        NOT NULL REFERENCES workflow_instance (id),
    step_key             text        NOT NULL,
    assignee_type        text        NOT NULL
                                     CHECK (assignee_type IN ('ROLE', 'STAFF')),
    assignee_id          text        NOT NULL,
    status               text        NOT NULL DEFAULT 'PENDING'
                                     CHECK (status IN ('PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED')),
    due_at               timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workflow_task_step_key UNIQUE (tenant_id, workflow_instance_id, step_key)
);

CREATE INDEX workflow_task_assignee_idx
    ON workflow_task (tenant_id, assignee_type, assignee_id, status);

-- §22 Workflow approval. Maker/checker separation is enforced in domain logic;
-- the one-decision-per-task rule is enforced here as a backstop.
CREATE TABLE workflow_approval (
    id         uuid        PRIMARY KEY,
    tenant_id  uuid        NOT NULL REFERENCES tenant (id),
    task_id    uuid        NOT NULL REFERENCES workflow_task (id),
    actor_id   uuid        NOT NULL REFERENCES staff_user (id),
    decision   text        NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
    comment    text,
    decided_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workflow_approval_one_decision_key UNIQUE (task_id)
);

-- §17 Operational request. Status vocabulary matches OperationStatus in
-- @tovaryn/contracts. customer/account references are CBA-side text only.
CREATE TABLE operational_request (
    id                   uuid        PRIMARY KEY,
    tenant_id            uuid        NOT NULL REFERENCES tenant (id),
    request_type         text        NOT NULL,
    customer_reference   text,
    account_reference    text,
    status               text        NOT NULL DEFAULT 'PENDING'
                                     CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED',
                                                       'EXECUTING', 'SUCCEEDED', 'FAILED', 'UNKNOWN')),
    priority             text        NOT NULL DEFAULT 'NORMAL'
                                     CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
    workflow_instance_id uuid        REFERENCES workflow_instance (id),
    case_id              uuid        REFERENCES case_record (id),
    created_by           uuid        NOT NULL REFERENCES staff_user (id),
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX operational_request_queue_idx
    ON operational_request (tenant_id, status, created_at);

-- Operations domain (§16). One row per attempted execution of an approved request.
-- `external_reference` is only ever a CBA-side identifier confirmed by read-back;
-- it is never assumed from a request payload.
CREATE TABLE operation (
    id                 uuid        PRIMARY KEY,
    tenant_id          uuid        NOT NULL REFERENCES tenant (id),
    request_id         uuid        NOT NULL REFERENCES operational_request (id),
    operation_type     text        NOT NULL,
    status             text        NOT NULL DEFAULT 'PENDING'
                                   CHECK (status IN ('PENDING', 'EXECUTING', 'SUCCEEDED',
                                                     'FAILED', 'UNKNOWN')),
    external_reference text,
    attempt_count      integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX operation_request_idx ON operation (tenant_id, request_id);

-- Idempotency (B14 pre-work): tenant+scope+key is the uniqueness boundary.
CREATE TABLE idempotency_record (
    id                  uuid        PRIMARY KEY,
    tenant_id           uuid        NOT NULL REFERENCES tenant (id),
    scope               text        NOT NULL,
    idempotency_key     text        NOT NULL,
    request_fingerprint text        NOT NULL,
    request_id          uuid        REFERENCES operational_request (id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT idempotency_record_scope_key UNIQUE (tenant_id, scope, idempotency_key)
);

-- Durable outbox (at-least-once dispatch, B14 pre-work).
CREATE TABLE outbox_event (
    id            uuid        PRIMARY KEY,
    tenant_id     uuid        NOT NULL REFERENCES tenant (id),
    aggregate_type text       NOT NULL,
    aggregate_id  uuid        NOT NULL,
    event_type    text        NOT NULL,
    payload       jsonb       NOT NULL,
    status        text        NOT NULL DEFAULT 'PENDING'
                              CHECK (status IN ('PENDING', 'CLAIMED', 'PUBLISHED', 'FAILED')),
    attempt_count integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    available_at  timestamptz NOT NULL DEFAULT now(),
    claimed_by    text,
    claimed_at    timestamptz,
    published_at  timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX outbox_event_dispatch_idx
    ON outbox_event (available_at)
    WHERE status = 'PENDING';

-- Profile configuration (per-tenant, key/value). Not CBA-derived.
CREATE TABLE profile_config (
    id           uuid        PRIMARY KEY,
    tenant_id    uuid        NOT NULL REFERENCES tenant (id),
    config_key   text        NOT NULL,
    config_value jsonb       NOT NULL,
    updated_by   uuid        REFERENCES staff_user (id),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT profile_config_key UNIQUE (tenant_id, config_key)
);
