-- 0010_notification_core.sql — governed templates and the notification core
-- (ticket B27a).
--
-- Grounded in docs/03-Modules/Notification_Platform_PRD.md:
--   * BANKOS-NOT-101/102 — callers submit a notification intent; every request
--     has its own identity.
--   * BANKOS-NOT-110/111 — the channel is explicit; only the email sandbox is
--     enabled in this slice.
--   * BANKOS-NOT-120/121/122 — templates are governed and versioned. A request
--     pins the version it rendered, so later template changes cannot alter what
--     was sent or is about to be sent.
--   * BANKOS-NOT-130/131 — delivery state is explicit and provider acceptance is
--     not recipient delivery.
--   * BANKOS-NOT-140/141 — attempts are recorded; retries are bounded by the
--     outbox publisher.
--   * BANKOS-NOT-170/171 — acceptance and delivery are different facts, kept in
--     different rows.
--
-- Decision register D16 (channels, consent, provisional wording and provider) is
-- open. The seed templates are reference content, not institution-approved copy.
-- The only recipient policy the API enables is the synthetic `.test` sandbox.
--
-- Why templates are platform-global in B27a: there is no tenant template
-- administration yet and the seeded reference content is identical for every
-- tenant. A tenant override is additive later (a nullable tenant_id plus a
-- resolution rule); pretending one exists now would be unverifiable.

CREATE TABLE notification_template (
    id              uuid           PRIMARY KEY,
    -- Dotted lowercase key, the same shape as an event name:
    -- request.decision.approved, operation.result.failed.
    template_key    text           NOT NULL
                                   CHECK (template_key ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$'),
    name            text           NOT NULL
                                   CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
    channel         text           NOT NULL CHECK (channel IN ('EMAIL')),
    audience        text           NOT NULL CHECK (audience IN ('CUSTOMER', 'STAFF')),
    outcome_basis   text           NOT NULL CHECK (outcome_basis IN ('KNOWN', 'PROVISIONAL')),
    locale          text           NOT NULL DEFAULT 'en'
                                   CHECK (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
    status          text           NOT NULL DEFAULT 'DRAFT'
                                   CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    current_version integer        NOT NULL DEFAULT 1 CHECK (current_version >= 1),
    created_at      timestamptz(3) NOT NULL DEFAULT now(),
    updated_at      timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT notification_template_key_unique
        UNIQUE (template_key, channel, audience, outcome_basis, locale)
);

CREATE TABLE notification_template_version (
    id           uuid           PRIMARY KEY,
    template_id  uuid           NOT NULL REFERENCES notification_template (id),
    version      integer        NOT NULL CHECK (version >= 1),
    subject      text           NOT NULL
                                CHECK (char_length(btrim(subject)) BETWEEN 1 AND 200),
    body         text           NOT NULL
                                CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    -- The exact variable names the template requires. The pure renderer checks
    -- that this set equals the placeholders used by subject and body.
    variables    jsonb          NOT NULL
                                CHECK (jsonb_typeof(variables) = 'array'
                                       AND jsonb_array_length(variables) <= 20),
    status       text           NOT NULL DEFAULT 'DRAFT'
                                CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    created_at   timestamptz(3) NOT NULL DEFAULT now(),
    published_at timestamptz(3),
    CONSTRAINT notification_template_version_unique UNIQUE (template_id, version),
    CONSTRAINT notification_template_version_published_check
        CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);

CREATE INDEX notification_template_version_template_idx
    ON notification_template_version (template_id, version);

CREATE TABLE notification_request (
    id                      uuid           PRIMARY KEY,
    tenant_id               uuid           NOT NULL REFERENCES tenant (id),
    channel                 text           NOT NULL CHECK (channel IN ('EMAIL')),
    audience                text           NOT NULL CHECK (audience IN ('CUSTOMER', 'STAFF')),
    outcome_basis           text           NOT NULL CHECK (outcome_basis IN ('KNOWN', 'PROVISIONAL')),
    -- The raw address is needed to attempt delivery. It is never returned raw:
    -- the API maps it through maskRecipient(). Production classification and
    -- retention are D15; B27a uses synthetic `.test` addresses only.
    recipient_reference     text           NOT NULL
                                           CHECK (char_length(recipient_reference) BETWEEN 3 AND 254),
    template_version_id     uuid           NOT NULL REFERENCES notification_template_version (id),
    template_key            text           NOT NULL,
    status                  text           NOT NULL DEFAULT 'QUEUED'
                                           CHECK (status IN ('QUEUED', 'SENDING', 'PROVIDER_ACCEPTED',
                                                             'DELIVERED', 'FAILED', 'EXPIRED', 'CANCELLED')),
    priority                text           NOT NULL DEFAULT 'NORMAL'
                                           CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
    business_reference_type text           NOT NULL
                                           CHECK (business_reference_type ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    business_reference_id   uuid           NOT NULL,
    -- The exact, non-sensitive values supplied by the caller. The rendered body
    -- is not stored a second time; it is re-rendered from the pinned version.
    variables               jsonb          NOT NULL CHECK (jsonb_typeof(variables) = 'object'),
    -- Scheduled delivery is deferred; the column is present because the LDM has
    -- it, and the store refuses a non-null value in B27a.
    scheduled_at            timestamptz(3),
    expires_at              timestamptz(3),
    attempt_count           integer        NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    last_error              text           CHECK (last_error IS NULL OR char_length(last_error) <= 1000),
    correlation_id          text           NOT NULL
                                           CHECK (char_length(correlation_id) BETWEEN 1 AND 128),
    created_by              uuid           NOT NULL REFERENCES staff_user (id),
    created_at              timestamptz(3) NOT NULL DEFAULT now(),
    updated_at              timestamptz(3) NOT NULL DEFAULT now(),
    accepted_at             timestamptz(3),
    delivered_at            timestamptz(3),
    failed_at               timestamptz(3),
    expired_at              timestamptz(3),
    cancelled_at            timestamptz(3),
    CONSTRAINT notification_request_expiry_check
        CHECK (expires_at IS NULL OR scheduled_at IS NULL OR expires_at > scheduled_at)
);

-- The business module lookup used by B27b to ask "has this request already
-- produced a notification?" without scanning.
CREATE INDEX notification_request_business_idx
    ON notification_request (tenant_id, business_reference_type, business_reference_id);

-- The dispatcher's recovery query looks for stuck SENDING rows; a partial index
-- keeps that cheap.
CREATE INDEX notification_request_open_idx
    ON notification_request (status, updated_at)
    WHERE status IN ('QUEUED', 'SENDING');

CREATE TABLE notification_delivery (
    id                 uuid           PRIMARY KEY,
    notification_id    uuid           NOT NULL REFERENCES notification_request (id),
    -- 1-based attempt number, taken from the durable outbox claim. The unique
    -- constraint means a duplicate event cannot silently create a second
    -- history row for the same attempt.
    attempt_number     integer        NOT NULL CHECK (attempt_number >= 1),
    provider           text           NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 64),
    status             text           NOT NULL CHECK (status IN ('ACCEPTED', 'FAILED')),
    provider_reference text           CHECK (provider_reference IS NULL
                                               OR char_length(provider_reference) BETWEEN 1 AND 200),
    error_code         text           CHECK (error_code IS NULL
                                               OR char_length(error_code) BETWEEN 1 AND 100),
    error_message      text           CHECK (error_message IS NULL
                                               OR char_length(error_message) <= 1000),
    accepted_at        timestamptz(3),
    failed_at          timestamptz(3),
    created_at         timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT notification_delivery_attempt_unique
        UNIQUE (notification_id, attempt_number),
    CONSTRAINT notification_delivery_accepted_check
        CHECK (status <> 'ACCEPTED'
               OR (provider_reference IS NOT NULL AND accepted_at IS NOT NULL)),
    CONSTRAINT notification_delivery_failed_check
        CHECK (status <> 'FAILED' OR (error_code IS NOT NULL AND failed_at IS NOT NULL))
);

CREATE INDEX notification_delivery_notification_idx
    ON notification_delivery (notification_id, attempt_number);

-- A provider's later statement that the message reached the recipient (or that
-- it permanently failed). Kept separate from the attempt so BANKOS-NOT-171 is a
-- structural property, not a wording convention.
CREATE TABLE notification_receipt (
    id                 uuid           PRIMARY KEY,
    notification_id    uuid           NOT NULL REFERENCES notification_request (id),
    provider_reference text           NOT NULL
                                      CHECK (char_length(provider_reference) BETWEEN 1 AND 200),
    status             text           NOT NULL CHECK (status IN ('DELIVERED', 'FAILED')),
    received_at        timestamptz(3) NOT NULL,
    recorded_at        timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT notification_receipt_provider_unique
        UNIQUE (notification_id, provider_reference)
);

CREATE INDEX notification_receipt_notification_idx
    ON notification_receipt (notification_id, recorded_at);

-- ── Append-only history ──────────────────────────────────────────────────────
-- Delivery attempts and receipts are evidence. They are insert-only; a later
-- correction is another row, not an UPDATE. As with audit_event and case
-- annotations, deployment must also withhold UPDATE/DELETE/TRUNCATE from the
-- application role. These triggers are mutation resistance, not cryptography.
CREATE FUNCTION notification_history_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only (% rejected)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER notification_delivery_no_update
    BEFORE UPDATE ON notification_delivery
    FOR EACH ROW EXECUTE FUNCTION notification_history_reject_mutation();

CREATE TRIGGER notification_delivery_no_delete
    BEFORE DELETE ON notification_delivery
    FOR EACH ROW EXECUTE FUNCTION notification_history_reject_mutation();

CREATE TRIGGER notification_delivery_no_truncate
    BEFORE TRUNCATE ON notification_delivery
    FOR EACH STATEMENT EXECUTE FUNCTION notification_history_reject_mutation();

CREATE TRIGGER notification_receipt_no_update
    BEFORE UPDATE ON notification_receipt
    FOR EACH ROW EXECUTE FUNCTION notification_history_reject_mutation();

CREATE TRIGGER notification_receipt_no_delete
    BEFORE DELETE ON notification_receipt
    FOR EACH ROW EXECUTE FUNCTION notification_history_reject_mutation();

CREATE TRIGGER notification_receipt_no_truncate
    BEFORE TRUNCATE ON notification_receipt
    FOR EACH STATEMENT EXECUTE FUNCTION notification_history_reject_mutation();

-- ── Template history guard ───────────────────────────────────────────────────
-- A published version's content is immutable. Status and published_at may still
-- change (DRAFT → PUBLISHED), which is how a version is released; a content
-- correction is a new version. DELETE and TRUNCATE are refused for the same
-- reason.
CREATE FUNCTION notification_template_version_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'TRUNCATE' THEN
        RAISE EXCEPTION 'notification_template_version is append-only (TRUNCATE rejected)'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'notification_template_version is append-only (DELETE rejected)'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF OLD.template_id IS DISTINCT FROM NEW.template_id
       OR OLD.version IS DISTINCT FROM NEW.version
       OR OLD.subject IS DISTINCT FROM NEW.subject
       OR OLD.body IS DISTINCT FROM NEW.body
       OR OLD.variables IS DISTINCT FROM NEW.variables THEN
        RAISE EXCEPTION 'notification_template_version content is immutable (UPDATE rejected)'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER notification_template_version_guard
    BEFORE UPDATE OR DELETE ON notification_template_version
    FOR EACH ROW EXECUTE FUNCTION notification_template_version_guard();

CREATE TRIGGER notification_template_version_no_truncate
    BEFORE TRUNCATE ON notification_template_version
    FOR EACH STATEMENT EXECUTE FUNCTION notification_template_version_guard();

-- ── Seeded reference templates (version 1) ───────────────────────────────────
-- Reference wording only; D16 owns institution-approved copy and consent. No
-- amount, balance, phone number or other sensitive field is a variable.
INSERT INTO notification_template
    (id, template_key, name, channel, audience, outcome_basis, locale, status,
     current_version, created_at, updated_at)
VALUES
    ('a1000000-0000-4000-8000-000000000001', 'request.decision.approved',
     'Request approved', 'EMAIL', 'CUSTOMER', 'KNOWN', 'en', 'PUBLISHED', 1,
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('a1000000-0000-4000-8000-000000000002', 'request.decision.rejected',
     'Request not approved', 'EMAIL', 'CUSTOMER', 'KNOWN', 'en', 'PUBLISHED', 1,
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('a1000000-0000-4000-8000-000000000003', 'operation.result.succeeded',
     'Operation completed', 'EMAIL', 'CUSTOMER', 'KNOWN', 'en', 'PUBLISHED', 1,
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('a1000000-0000-4000-8000-000000000004', 'operation.result.failed',
     'Operation could not be completed', 'EMAIL', 'CUSTOMER', 'KNOWN', 'en', 'PUBLISHED', 1,
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('a1000000-0000-4000-8000-000000000005', 'operation.result.unknown',
     'Provisional operation outcome (staff)', 'EMAIL', 'STAFF', 'PROVISIONAL', 'en', 'PUBLISHED', 1,
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z');

INSERT INTO notification_template_version
    (id, template_id, version, subject, body, variables, status, created_at, published_at)
VALUES
    ('b1000000-0000-4000-8000-000000000001',
     'a1000000-0000-4000-8000-000000000001', 1,
     'Your request {{request_reference}} was approved',
     'Hello. Your request {{request_reference}} has been approved. Customer reference: {{customer_reference}}. This is an automated message.',
     '["request_reference","customer_reference"]'::jsonb, 'PUBLISHED',
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('b1000000-0000-4000-8000-000000000002',
     'a1000000-0000-4000-8000-000000000002', 1,
     'Your request {{request_reference}} was not approved',
     'Hello. Your request {{request_reference}} was not approved. Customer reference: {{customer_reference}}. Please contact your branch for details.',
     '["request_reference","customer_reference"]'::jsonb, 'PUBLISHED',
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('b1000000-0000-4000-8000-000000000003',
     'a1000000-0000-4000-8000-000000000003', 1,
     'Operation {{operation_reference}} was completed',
     'Hello. Operation {{operation_reference}} for customer {{customer_reference}} was completed.',
     '["operation_reference","customer_reference"]'::jsonb, 'PUBLISHED',
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('b1000000-0000-4000-8000-000000000004',
     'a1000000-0000-4000-8000-000000000004', 1,
     'Operation {{operation_reference}} could not be completed',
     'Hello. Operation {{operation_reference}} for customer {{customer_reference}} could not be completed. Please contact your branch.',
     '["operation_reference","customer_reference"]'::jsonb, 'PUBLISHED',
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z'),
    ('b1000000-0000-4000-8000-000000000005',
     'a1000000-0000-4000-8000-000000000005', 1,
     'Provisional outcome for operation {{operation_reference}}',
     'Operation {{operation_reference}} for customer {{customer_reference}} has an unknown outcome. Resolve it by enquiry before contacting the customer.',
     '["operation_reference","customer_reference"]'::jsonb, 'PUBLISHED',
     '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z');
