-- Each institution's own list of reasons for a request (issue #185).
--
-- An institution with no active reason for a request type keeps free text, so
-- this changes nothing until a list is loaded. No list is supplied here: the
-- contents are the institution's decision. A reason is retired, not deleted, so
-- an older request keeps its label.

CREATE TABLE request_reason (
    tenant_id    uuid           NOT NULL REFERENCES tenant (id),
    request_type text           NOT NULL
                                CHECK (request_type IN ('PHONE_CHANGE', 'ONBOARDING_CLIENT', 'SAVINGS_APPLICATION')),
    code         text           NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
    label        text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    position     integer        NOT NULL DEFAULT 0,
    status       text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at   timestamptz(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, request_type, code)
);
