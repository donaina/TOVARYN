// Notification dispatcher (ticket B27a).
//
// The dispatcher is the worker-side half of the notification contract. It claims
// only `notification.request.created` events from the durable outbox, takes the
// notification from QUEUED to SENDING, renders the pinned template version, calls
// the provider outside any database transaction, and then records the attempt and
// the resulting state.
//
// Ordering is deliberate:
//
//   * The provider is called outside a transaction. Holding a row lock across a
//     network call would turn a slow provider into a queue-wide stall.
//   * The delivery row is written after the provider responds, and the state
//     update is conditional on still being SENDING. A lease takeover therefore
//     cannot overwrite a newer outcome.
//   * Provider acceptance sets PROVIDER_ACCEPTED, never DELIVERED. Only a receipt
//     can do that (BANKOS-NOT-171).
//   * A retryable failure returns QUEUED for the outbox to redeliver. A permanent
//     failure, or the last permitted attempt, returns FAILED and the publisher
//     moves the event to its failure store.
//
// The outbox remains at-least-once. A crash after the provider accepted but
// before the state update can produce a duplicate provider call. The notification
// id is the stable provider idempotency key, and the delivery history records one
// row per completed attempt number; it does not claim that the provider received
// exactly one call. Exactly-once delivery is not claimed.

import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

import {
  renderNotificationTemplate,
  type NotificationTemplateDefinition
} from "../domain/notification.js";
import type { NotificationProvider } from "../notifications/provider.js";
import {
  dispatchOutboxBatch,
  type DispatchOutcome,
  type OutboxDispatchSummary,
  type OutboxPublisherOptions
} from "./outbox-publisher.js";

export interface NotificationDispatcherOptions {
  /** The ordinary publisher policy; `eventTypes` is forced to the notification contract. */
  publisher: OutboxPublisherOptions;
  /** Maximum events per batch. */
  limit: number;
  /**
   * How long a SENDING row may remain before another pass may retry it. This
   * should be at least the outbox lease, otherwise a healthy in-flight send can
   * be recovered and duplicated.
   */
  staleSendingMs: number;
}

export interface NotificationDispatchSummary extends OutboxDispatchSummary {
  /** Notifications that passed their expiry before a provider attempt. */
  expired: number;
  /** Provider attempts that were accepted in this batch. */
  accepted: number;
}

const NOTIFICATION_EVENT = "notification.request.created";

interface DispatchTarget {
  id: string;
  tenant_id: string;
  status: string;
  expires_at: Date | null;
  recipient_reference: string;
  variables: unknown;
  subject: string;
  body: string;
  template_variables: unknown;
  template_key: string;
  channel: string;
  audience: string;
  outcome_basis: string;
  locale: string;
  version: number;
}

interface LoadedTarget {
  target: DispatchTarget;
  state: "send" | "terminal" | "expired" | "not_sendable";
}

async function loadAndClaim(
  pool: Pool,
  tenantId: string,
  notificationId: string,
  at: string
): Promise<LoadedTarget | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT n.id, n.tenant_id, n.status, n.expires_at, n.recipient_reference,
              n.variables, v.subject, v.body, v.variables AS template_variables,
              t.template_key, t.channel, t.audience, t.outcome_basis, t.locale,
              v.version
         FROM notification_request n
         JOIN notification_template_version v ON v.id = n.template_version_id
         JOIN notification_template t ON t.id = v.template_id
        WHERE n.id = $1 AND n.tenant_id = $2
        FOR UPDATE OF n`,
      [notificationId, tenantId]
    );

    const target = rows[0] as DispatchTarget | undefined;
    if (target === undefined) {
      await client.query("COMMIT");
      return null;
    }

    if (target.status === "PROVIDER_ACCEPTED" || target.status === "DELIVERED" ||
        target.status === "FAILED" || target.status === "EXPIRED" ||
        target.status === "CANCELLED") {
      await client.query("COMMIT");
      return { target, state: "terminal" };
    }

    if (target.expires_at !== null && target.expires_at.getTime() <= Date.parse(at)) {
      await client.query(
        `UPDATE notification_request
            SET status = 'EXPIRED', expired_at = $2, updated_at = $2
          WHERE id = $1`,
        [notificationId, new Date(at)]
      );
      await client.query("COMMIT");
      return { target, state: "expired" };
    }

    if (target.status !== "QUEUED" && target.status !== "SENDING") {
      await client.query("COMMIT");
      return { target, state: "not_sendable" };
    }

    await client.query(
      `UPDATE notification_request
          SET status = 'SENDING', updated_at = $2
        WHERE id = $1`,
      [notificationId, new Date(at)]
    );
    await client.query("COMMIT");
    return { target, state: "send" };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function asTemplateDefinition(target: DispatchTarget): NotificationTemplateDefinition | null {
  const variables = Array.isArray(target.template_variables)
    ? target.template_variables.filter((value): value is string => typeof value === "string")
    : [];
  if (variables.length !== (target.template_variables as unknown[] | null)?.length) return null;
  return {
    templateKey: target.template_key,
    channel: target.channel as NotificationTemplateDefinition["channel"],
    audience: target.audience as NotificationTemplateDefinition["audience"],
    outcomeBasis: target.outcome_basis as NotificationTemplateDefinition["outcomeBasis"],
    locale: target.locale,
    version: target.version,
    subject: target.subject,
    body: target.body,
    variables
  };
}

function variableValues(raw: unknown): Record<string, string> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "string") return null;
    result[key] = value;
  }
  return result;
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

async function finishAccepted(
  pool: Pool,
  notificationId: string,
  tenantId: string,
  attempt: number,
  provider: string,
  providerReference: string,
  acceptedAt: string
): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO notification_delivery
         (id, notification_id, attempt_number, provider, status,
          provider_reference, accepted_at, created_at)
       VALUES ($1, $2, $3, $4, 'ACCEPTED', $5, $6, $6)
       ON CONFLICT ON CONSTRAINT notification_delivery_attempt_unique DO NOTHING`,
      [
        randomUUID(),
        notificationId,
        attempt,
        provider,
        providerReference,
        new Date(acceptedAt)
      ]
    );
    const updated = await client.query(
      `UPDATE notification_request
          SET status = 'PROVIDER_ACCEPTED',
              attempt_count = GREATEST(attempt_count, $2),
              accepted_at = $3,
              last_error = NULL,
              updated_at = $3
        WHERE id = $1 AND tenant_id = $4 AND status IN ('QUEUED', 'SENDING')`,
      [notificationId, attempt, new Date(acceptedAt), tenantId]
    );
    await client.query("COMMIT");
    return (updated.rowCount ?? 0) === 1;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function finishFailed(
  pool: Pool,
  notificationId: string,
  tenantId: string,
  attempt: number,
  provider: string,
  errorCode: string,
  errorMessage: string,
  retryable: boolean,
  retryAllowed: boolean,
  at: string
): Promise<"retry" | "failed" | "superseded"> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO notification_delivery
         (id, notification_id, attempt_number, provider, status,
          error_code, error_message, failed_at, created_at)
       VALUES ($1, $2, $3, $4, 'FAILED', $5, $6, $7, $7)
       ON CONFLICT ON CONSTRAINT notification_delivery_attempt_unique DO NOTHING`,
      [
        randomUUID(),
        notificationId,
        attempt,
        provider,
        truncate(errorCode, 100),
        truncate(errorMessage, 1000),
        new Date(at)
      ]
    );

    const retrying = retryable && retryAllowed;
    const updated = await client.query(
      `UPDATE notification_request
          SET status = $2,
              attempt_count = GREATEST(attempt_count, $3),
              last_error = $4,
              failed_at = CASE WHEN $2 = 'FAILED' THEN $5 ELSE failed_at END,
              updated_at = $5
        WHERE id = $1 AND tenant_id = $6 AND status IN ('QUEUED', 'SENDING')`,
      [
        notificationId,
        retrying ? "QUEUED" : "FAILED",
        attempt,
        truncate(errorMessage, 1000),
        new Date(at),
        tenantId
      ]
    );

    await client.query("COMMIT");
    if ((updated.rowCount ?? 0) !== 1) return "superseded";
    return retrying ? "retry" : "failed";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function failWithoutAttempt(
  pool: Pool,
  notificationId: string,
  tenantId: string,
  message: string,
  at: string
): Promise<void> {
  await pool.query(
    `UPDATE notification_request
        SET status = 'FAILED', failed_at = $3, last_error = $4, updated_at = $3
      WHERE id = $1 AND tenant_id = $2 AND status IN ('QUEUED', 'SENDING')`,
    [notificationId, tenantId, new Date(at), truncate(message, 1000)]
  );
}

async function recoverStaleSending(
  pool: Pool,
  at: string,
  staleSendingMs: number
): Promise<number> {
  const cutoff = new Date(Date.parse(at) - staleSendingMs);
  const { rowCount } = await pool.query(
    `UPDATE notification_request
        SET status = 'QUEUED', updated_at = $1
      WHERE status = 'SENDING' AND updated_at < $2`,
    [new Date(at), cutoff]
  );
  return rowCount ?? 0;
}

/**
 * Drain one batch of notification events.
 *
 * The caller owns the loop and the timing. This function is deterministic for a
 * supplied `at`, which is what makes the known-vs-provisional timing tests
 * meaningful.
 */
export async function dispatchNotificationBatch(
  pool: Pool,
  provider: NotificationProvider,
  options: NotificationDispatcherOptions,
  at: string
): Promise<NotificationDispatchSummary> {
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 200) {
    throw new RangeError("notification dispatch limit must be between 1 and 200");
  }
  if (!Number.isInteger(options.staleSendingMs) || options.staleSendingMs < 0) {
    throw new RangeError("staleSendingMs must be a non-negative integer");
  }

  const counters = { expired: 0, accepted: 0 };
  await recoverStaleSending(pool, at, options.staleSendingMs);

  const summary = await dispatchOutboxBatch(
    pool,
    { ...options.publisher, eventTypes: [NOTIFICATION_EVENT] },
    async ({ event }): Promise<DispatchOutcome> => {
      if (event.eventType !== NOTIFICATION_EVENT || event.aggregateType !== "NOTIFICATION") {
        return {
          delivered: false,
          retryable: false,
          error: `notification dispatcher received ${event.aggregateType}/${event.eventType}`
        };
      }

      const notificationId = event.aggregateId;
      const loaded = await loadAndClaim(pool, event.tenantId, notificationId, at);
      if (loaded === null) {
        return {
          delivered: false,
          retryable: false,
          error: "notification.request.created references a missing notification"
        };
      }

      if (loaded.state === "terminal") return { delivered: true };
      if (loaded.state === "expired") {
        counters.expired += 1;
        return { delivered: true };
      }
      if (loaded.state === "not_sendable") {
        return {
          delivered: false,
          retryable: false,
          error: `notification is in ${loaded.target.status}, which cannot be dispatched`
        };
      }

      const definition = asTemplateDefinition(loaded.target);
      const values = variableValues(loaded.target.variables);
      if (definition === null || values === null) {
        await failWithoutAttempt(pool, notificationId, event.tenantId, "invalid stored template or variables", at);
        return { delivered: false, retryable: false, error: "invalid stored template or variables" };
      }

      const rendered = renderNotificationTemplate(definition, values);
      if (!rendered.ok) {
        await failWithoutAttempt(pool, notificationId, event.tenantId, rendered.error.message, at);
        return { delivered: false, retryable: false, error: rendered.error.message };
      }

      const attempt = event.attemptCount + 1;
      let result;
      try {
        result = await provider.send(
          {
            notificationId,
            tenantId: event.tenantId,
            recipient: loaded.target.recipient_reference,
            subject: rendered.subject,
            body: rendered.body,
            idempotencyKey: notificationId
          },
          at
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const state = await finishFailed(
          pool,
          notificationId,
          event.tenantId,
          attempt,
          provider.name,
          "provider_error",
          message,
          true,
          attempt < options.publisher.maxAttempts,
          at
        );
        if (state === "superseded") return { delivered: true };
        if (state === "retry") {
          return { delivered: false, retryable: true, error: truncate(message, 1000) };
        }
        return { delivered: false, retryable: false, error: truncate(message, 1000) };
      }

      if (result.accepted) {
        const recorded = await finishAccepted(
          pool,
          notificationId,
          event.tenantId,
          attempt,
          result.provider,
          result.providerReference,
          result.acceptedAt
        );
        if (recorded) counters.accepted += 1;
        return { delivered: true };
      }

      const state = await finishFailed(
        pool,
        notificationId,
        event.tenantId,
        attempt,
        result.provider,
        result.errorCode,
        result.errorMessage,
        result.retryable,
        attempt < options.publisher.maxAttempts,
        at
      );
      if (state === "superseded") return { delivered: true };
      if (state === "retry") {
        return { delivered: false, retryable: true, error: truncate(result.errorMessage, 1000) };
      }
      return { delivered: false, retryable: false, error: truncate(result.errorMessage, 1000) };
    },
    at,
    options.limit
  );

  return { ...summary, ...counters };
}
