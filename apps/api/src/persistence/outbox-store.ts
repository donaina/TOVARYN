// Transactional outbox, producer side (ticket B14b).
//
// Grounded in docs/05-Engineering/06-Event_Engineering_Standards.md §21-§24 and
// docs/04-Architecture/07-Event_Architecture.md §13.
//
// §21 forbids the pattern that looks obvious and loses events:
//
//     save database
//     then try publish        <- crash here and the fact is never announced
//
// §22 replaces it with a transactional outbox: the state change and the event
// that announces it are written in ONE transaction, so either both exist or
// neither does. That is the entire reason this function takes a `PoolClient`
// rather than a `Pool` — the client is the caller's open transaction, and there
// is no correct way to call this outside one. A `Pool` would silently give each
// statement its own transaction and reintroduce exactly the gap §21 prohibits,
// so the signature is chosen to make that mistake impossible to write by accident.
//
// Publication itself is not attempted here. This module only records the intent;
// `outbox-publisher.ts` is the worker that drains it.

import { randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

import {
  validateOutboxEventInput,
  type OutboxEventInput,
  type OutboxEventRecord,
  type OutboxInputError,
  type OutboxStatus
} from "../domain/outbox.js";

/**
 * The column list every read of `outbox_event` shares, so a new column cannot be
 * added to one query and forgotten in another.
 */
export const OUTBOX_COLUMNS = `
  id, tenant_id, aggregate_type, aggregate_id, event_type, event_version,
  payload, producer, occurred_at, correlation_id, causation_id,
  status, attempt_count, available_at, claimed_by, claimed_at, published_at,
  last_error, first_failed_at, last_failed_at, created_at`;

export interface OutboxEventRow {
  id: string;
  tenant_id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  event_version: string;
  payload: unknown;
  producer: string;
  occurred_at: Date;
  correlation_id: string | null;
  causation_id: string | null;
  status: string;
  attempt_count: number;
  available_at: Date;
  claimed_by: string | null;
  claimed_at: Date | null;
  published_at: Date | null;
  last_error: string | null;
  first_failed_at: Date | null;
  last_failed_at: Date | null;
  created_at: Date;
}

export function toOutboxEventRecord(row: OutboxEventRow): OutboxEventRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    occurredAt: row.occurred_at.toISOString(),
    producer: row.producer,
    correlationId: row.correlation_id,
    causationId: row.causation_id,
    payload: row.payload
  };
}

const INSERT_SQL = `
INSERT INTO outbox_event
       (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version,
        payload, producer, occurred_at, correlation_id, causation_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`;

/**
 * Raised when an event cannot be recorded. Carries every problem at once, so a
 * caller learns all of them from one failure instead of one per retry.
 */
export class OutboxEventInputError extends Error {
  readonly errors: readonly OutboxInputError[];

  constructor(errors: readonly OutboxInputError[]) {
    super(`Refusing to record an outbox event: ${errors.map((e) => `${e.field}: ${e.message}`).join("; ")}`);
    this.name = "OutboxEventInputError";
    this.errors = errors;
  }
}

/**
 * Record that an event happened, inside the caller's transaction (§22).
 *
 * Returns the event id, which is also the §5 `event_id` and the deduplication key
 * a consumer uses (§26). Generated here rather than by the caller so that one
 * event fact has exactly one id, minted at the moment the fact is recorded —
 * anything that replays the enclosing transaction cannot mint a different one for
 * the same row of intent.
 */
export async function enqueueEvent(client: PoolClient, input: OutboxEventInput): Promise<string> {
  const validation = validateOutboxEventInput(input);
  if (!validation.ok) throw new OutboxEventInputError(validation.errors);

  const eventId = randomUUID();

  // `payload` is stringified explicitly. node-postgres would also accept a plain
  // object for a jsonb parameter, but it treats a top-level array as a Postgres
  // array literal and rejects it — an event whose §5 `data` is a list would fail
  // for a reason that has nothing to do with events. Serialising here makes the
  // jsonb column's meaning the only thing that matters.
  await client.query(INSERT_SQL, [
    eventId,
    input.tenantId,
    input.aggregateType,
    input.aggregateId,
    input.eventType,
    input.eventVersion,
    JSON.stringify(input.payload),
    input.producer,
    new Date(input.occurredAt),
    input.correlationId,
    input.causationId ?? null
  ]);

  return eventId;
}

/** The status vocabulary as the database stores it. Narrowing helper for readers. */
export function outboxStatusOf(row: OutboxEventRow): OutboxStatus {
  return row.status as OutboxStatus;
}
