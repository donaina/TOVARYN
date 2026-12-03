// Outbox events, pure part (ticket B14b).
//
// Grounded in docs/05-Engineering/06-Event_Engineering_Standards.md and
// docs/04-Architecture/07-Event_Architecture.md. Section numbers below are the
// standards'.
//
// Pure and deterministic: no I/O, no clock, no database.
//
// Two responsibilities:
//   1. the governed §5 envelope, assembled in one place so no producer can emit a
//      differently-shaped event;
//   2. the §4 event-name rule, enforced at enqueue rather than discovered by a
//      consumer.

import { canonicalize } from "./idempotency.js";

/** Exactly the vocabulary constrained by 0001's CHECK on `outbox_event.status`. */
export const OUTBOX_STATUSES = ["PENDING", "CLAIMED", "PUBLISHED", "FAILED"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

/**
 * §4: `<domain>.<entity>.<past-tense-action>`, e.g. `workflow.instance.approved`.
 *
 * Three or more lowercase segments. The tense of the last segment cannot be
 * checked mechanically, so the shape is enforced and the wording is left to
 * review. Enforcing the shape is the point: a free-form event name is a contract
 * that drifts the moment a second producer writes one.
 */
export const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/;

export function isValidEventType(eventType: string): boolean {
  return EVENT_TYPE_PATTERN.test(eventType);
}

/** An outbox row, as read back from `outbox_event`. */
export interface OutboxEventRecord {
  /** §6 `event_id`; the primary key of `outbox_event`. */
  id: string;
  tenantId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  eventVersion: string;
  /** §8: when the business fact occurred, not when it was dispatched. */
  occurredAt: string;
  /** §5/§6: which service emitted it. */
  producer: string;
  /** §10. Nullable in storage; required by the enqueue API. */
  correlationId: string | null;
  /** §11. Optional by design: only some events are directly caused by another. */
  causationId: string | null;
  /** §5 `data`. Already the minimum information consumers need (§13). */
  payload: unknown;
}

/**
 * §5. The published envelope.
 *
 * `institution_id` is present in the documented envelope and deliberately absent
 * here: the platform models `tenant`, and the LDM treats an institution as a
 * possible regulated entity *under* a tenant, which is not represented in the
 * schema yet. **Reviewed 2026-10-19: omit until modelled**, then add it as a
 * compatible additive change. Emitting a field with nothing to put in it, or
 * emitting the tenant id under an institution name, would be worse than leaving it
 * out.
 *
 * `aggregate_type` and `aggregate_id` are an explicit extension of the documented
 * envelope rather than part of it. **Reviewed and added 2026-10-19**, because a
 * consumer in another service receives only this object and cannot otherwise:
 *
 *   - order events for one entity (§37), or
 *   - use an aggregate version as a deduplication key (§12).
 *
 * Both values already exist on the outbox row, so this is a contract decision, not
 * new modelling. Nothing had been published to a broker when it was made, so the
 * change was free; after first publication it would have needed a version bump.
 */
export interface EventEnvelope {
  event_id: string;
  event_type: string;
  event_version: string;
  occurred_at: string;
  producer: string;
  correlation_id: string | null;
  causation_id: string | null;
  tenant_id: string;
  aggregate_type: string;
  aggregate_id: string;
  data: unknown;
}

export function buildEventEnvelope(record: OutboxEventRecord): EventEnvelope {
  return {
    event_id: record.id,
    event_type: record.eventType,
    event_version: record.eventVersion,
    occurred_at: record.occurredAt,
    producer: record.producer,
    correlation_id: record.correlationId,
    causation_id: record.causationId,
    tenant_id: record.tenantId,
    aggregate_type: record.aggregateType,
    aggregate_id: record.aggregateId,
    data: record.payload
  };
}

export interface OutboxEventInput {
  tenantId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  /** §17: published contracts are versioned. */
  eventVersion: string;
  producer: string;
  occurredAt: string;
  correlationId: string;
  causationId?: string | null;
  payload: unknown;
}

export type OutboxInputErrorCode =
  | "missing_field"
  | "invalid_event_type"
  | "invalid_payload"
  | "invalid_timestamp";

export interface OutboxInputError {
  code: OutboxInputErrorCode;
  field: string;
  message: string;
}

export type OutboxInputResult = { ok: true } | { ok: false; errors: OutboxInputError[] };

const REQUIRED_STRINGS: readonly (keyof OutboxEventInput)[] = [
  "tenantId",
  "aggregateType",
  "aggregateId",
  "eventType",
  "eventVersion",
  "producer",
  "correlationId"
];

/** ISO-8601, the representation the whole API layer uses for timestamps. */
function isIsoTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value)) && value.endsWith("Z");
}

/**
 * Validate at the point of enqueue, not at the point of dispatch. An event that
 * cannot be dispatched is a dead letter from the moment it is written, and §52
 * complains about exactly that class of surprise (poison payloads discovered late).
 */
export function validateOutboxEventInput(input: OutboxEventInput): OutboxInputResult {
  const errors: OutboxInputError[] = [];

  for (const field of REQUIRED_STRINGS) {
    const value = input[field];
    if (typeof value !== "string" || value.length === 0) {
      errors.push({ code: "missing_field", field, message: `${field} is required.` });
    }
  }

  if (typeof input.eventType === "string" && input.eventType.length > 0 && !isValidEventType(input.eventType)) {
    errors.push({
      code: "invalid_event_type",
      field: "eventType",
      message: `eventType must match <domain>.<entity>.<past-tense-action> (§4), e.g. workflow.instance.approved; received '${input.eventType}'.`
    });
  }

  if (typeof input.occurredAt !== "string" || !isIsoTimestamp(input.occurredAt)) {
    errors.push({
      code: "invalid_timestamp",
      field: "occurredAt",
      message: "occurredAt must be a UTC ISO-8601 timestamp."
    });
  }

  // §13/§53: the payload is the minimum a consumer needs, and it must be
  // unambiguously representable as jsonb. `canonicalize` already is exactly that
  // test — it throws on anything with no unambiguous JSON form (`undefined`,
  // non-finite numbers, non-plain objects) rather than silently dropping it, which
  // is what `JSON.stringify` would do on the way into the column.
  try {
    canonicalize(input.payload);
  } catch (error) {
    errors.push({
      code: "invalid_payload",
      field: "payload",
      message: error instanceof Error ? error.message : "payload is not a JSON value."
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

export interface ExponentialBackoffOptions {
  baseMs: number;
  /** Multiplier per attempt. */
  factor: number;
  /** Ceiling, so a long-lived row cannot be parked for days by arithmetic alone. */
  maxMs: number;
}

/**
 * A concrete §31 backoff, provided because doing nothing is worse than doing
 * something simple. §31 prescribes no formula ("appropriate to expected recovery
 * characteristics"), so this is a replaceable default policy, not a contract: the
 * publisher takes the delay function as an input and tests supply their own.
 *
 * `attempt` is 1 for the first retry (i.e. after the first failure), so the first
 * delay is `baseMs`.
 */
export function exponentialBackoff(options: ExponentialBackoffOptions): (_attempt: number) => number {
  const { baseMs, factor, maxMs } = options;
  return (attempt: number) => {
    const exponent = Math.max(0, attempt - 1);
    return Math.min(Math.round(baseMs * factor ** exponent), maxMs);
  };
}
