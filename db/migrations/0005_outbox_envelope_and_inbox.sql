-- 0005_outbox_envelope_and_inbox.sql — outbox envelope metadata, publisher claim
-- indexes and the consumer inbox (ticket B14b).
--
-- Grounded in:
--   docs/05-Engineering/06-Event_Engineering_Standards.md §5 (envelope),
--     §6 (required metadata), §8 (occurred_at), §12 (tenant context),
--     §22-§24 (transactional outbox), §27 (consumer inbox), §29-§33 (bounded
--     retry, backoff, DLQ metadata), §50 (outbox backlog is a metric),
--   docs/07-Database/03-Logical_Data_Model.md §65 (OutboxEvent) and §66
--     (ProcessedEvent),
--   docs/07-Database/08-Indexing_and_Query_Strategy.md §19 (publisher queries
--     `published_at IS NULL ORDER BY created_at`) and §20 (partial indexes on
--     `status = 'PENDING'`).
--
-- 0001 created `outbox_event` with the dispatch machinery (status, attempt_count,
-- available_at, claimed_by, claimed_at, published_at) but only part of the
-- envelope. §6 requires, at minimum, `event_id`, `event_type`, `event_version`,
-- `occurred_at` and `producer`; the LDM lists `event_version` too. 0001 had
-- `event_id` (the primary key) and `event_type`, and was missing the other three.
-- §8 is the one that matters most: `occurred_at` "shall represent when the business
-- fact occurred, not merely when a broker received it", so it cannot be derived
-- from a dispatch timestamp and has to be stored.

-- ── §5/§6/§8: the rest of the envelope ──────────────────────────────────────
-- Each required column follows Migration_Strategy §13: add with a documented
-- filler, correct the data, then drop the default so every new write must supply
-- a real value. The fillers are inferences about pre-existing rows, stated rather
-- than hidden — no row in this table has ever been written by this codebase.

-- §8/§17: published contracts are versioned. A pre-existing row cannot be dated,
-- so it is recorded as the initial major schema version.
ALTER TABLE outbox_event
    ADD COLUMN event_version text NOT NULL DEFAULT '1.0';

ALTER TABLE outbox_event
    ALTER COLUMN event_version DROP DEFAULT;

-- §8: when the business fact occurred. For an outbox row inserted in the same
-- transaction as the state change (§22), `created_at` is the honest approximation
-- of that moment, and it is the best available evidence for a legacy row.
ALTER TABLE outbox_event
    ADD COLUMN occurred_at timestamptz NOT NULL DEFAULT now();

UPDATE outbox_event
   SET occurred_at = created_at;

ALTER TABLE outbox_event
    ALTER COLUMN occurred_at DROP DEFAULT;

-- §5/§6: which service emitted the event. Unknowable for a legacy row, and a
-- sentinel cannot be mistaken for a real producer name.
ALTER TABLE outbox_event
    ADD COLUMN producer text NOT NULL DEFAULT 'unknown';

ALTER TABLE outbox_event
    ALTER COLUMN producer DROP DEFAULT;

-- §10/§11: correlation "shall connect the event to the originating operation",
-- and causation "may" identify the causing event. Both are NULL-able in the table
-- because a legacy row has neither, while the enqueue API requires the value it
-- can know. The publisher refuses to dispatch an event without a correlation id,
-- so the guarantee is enforced where new events are created rather than pretended
-- over old ones.
ALTER TABLE outbox_event
    ADD COLUMN correlation_id text,
    ADD COLUMN causation_id text;

-- ── §33: DLQ metadata ───────────────────────────────────────────────────────
-- §33 requires the failure store to retain the failure and both the first and the
-- latest failure time. `attempt_count` already exists (§23 publication metadata),
-- and `status = 'FAILED'` is the "DLQ or equivalent failure store" of §32.
ALTER TABLE outbox_event
    ADD COLUMN last_error text,
    ADD COLUMN first_failed_at timestamptz,
    ADD COLUMN last_failed_at timestamptz;

-- ── §19/§20: the publisher's claim query ────────────────────────────────────
-- 0001 already provides the dispatch index the claim query needs, and it is
-- already partial for the same reason:
--
--     outbox_event_dispatch_idx ON outbox_event (available_at)
--      WHERE status = 'PENDING'
--
-- so 0005 does not add a second index over the same predicate. What 0005 does need
-- is the two subsets 0001 could not have known about: a claim that has gone
-- stale, and an event that has finally failed.

-- Lease expiry, which is crash recovery: a worker that died mid-dispatch leaves a
-- row CLAIMED, and only its `claimed_at` reveals that it must be reclaimed.
CREATE INDEX outbox_event_lease_idx
    ON outbox_event (claimed_at)
 WHERE status = 'CLAIMED';

-- §50 lists "outbox backlog" as a producer metric; a failed row is the part an
-- operator has to act on.
CREATE INDEX outbox_event_failed_idx
    ON outbox_event (last_failed_at)
 WHERE status = 'FAILED';

-- ── §27 / LDM §66: the consumer inbox ───────────────────────────────────────
-- Deduplication of at-least-once delivery (§25, Event Architecture §12
-- BANKOS-EVT-120). A consumer records the events it has processed and skips the
-- rest.
CREATE TABLE processed_event (
    -- §27 names the consumer explicitly: two different consumers must each process
    -- the same event, so deduplication is per consumer, not global.
    consumer     text        NOT NULL,
    -- Deliberately `text`, not `uuid`: an inbox also accepts events from partners
    -- and other producers (Event Architecture §23/§24), and §7 of the standards
    -- only requires an event id unique "enough to support deduplication".
    -- The primary key below is what makes deduplication true, so the format does
    -- not have to carry that weight.
    event_id     text        NOT NULL,
    -- §12: consumers "shall not infer tenant ownership from payload business data
    -- alone", so the trusted tenant context is stored rather than inferred.
    tenant_id    uuid        NOT NULL REFERENCES tenant (id),
    processed_at timestamptz NOT NULL DEFAULT now(),
    -- §27 includes a result. Optional: a consumer may record an outcome for
    -- investigation, but the deduplication guarantee does not depend on it.
    result       text,
    -- The deduplication key. No foreign key to outbox_event: the inbox is a
    -- consumer-side record, and the events it sees may not have originated in this
    -- database at all.
    PRIMARY KEY (consumer, event_id)
);

CREATE INDEX processed_event_tenant_idx ON processed_event (tenant_id, processed_at);
