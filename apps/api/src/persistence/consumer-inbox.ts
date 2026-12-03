// Consumer inbox: deduplicating at-least-once delivery (ticket B14b).
//
// Grounded in docs/05-Engineering/06-Event_Engineering_Standards.md §25-§28 and
// §55, docs/04-Architecture/07-Event_Architecture.md §10 (§10 delivery semantics)
// and §12 (BANKOS-EVT-120 deduplication), and
// docs/07-Database/03-Logical_Data_Model.md §66 (`ProcessedEvent`).
//
// The publisher guarantees at-least-once, which is the strongest thing it can
// honestly promise without a distributed transaction with the broker. So
// "exactly once" is not free and is not the transport's job: §26 says a consumer
// performing a non-idempotent operation shall be able to detect the duplicate,
// and §27 names the mechanism — an inbox of the events already processed.
//
// The shape is one deep entry point, because the correctness argument only holds
// if the claim and the effect are one transaction:
//
//     withConsumerInbox(pool, message, handle)
//       -> processed   this event was not seen before; `handle` ran and committed
//       -> duplicate   this event was already processed; `handle` was not called
//
// Inserting the inbox row *before* `handle` runs is what makes two concurrent
// workers safe: the loser blocks on the primary key until the winner commits and
// then sees the conflict. Committing them together is §28's "acknowledge after
// durability" — if `handle` fails, nothing is recorded, so the event is still
// eligible and a later redelivery processes it. Recording the event as processed
// first and effecting it second would acknowledge work that never happened, which
// is the one direction of error an inbox must not have.

import type { Pool, PoolClient } from "pg";

export interface ConsumerMessage {
  /** §27: deduplication is per consumer — two consumers must each process it. */
  consumer: string;
  /** §7: an event id unique "enough to support deduplication". */
  eventId: string;
  /** §12: the tenant comes from trusted context, never inferred from the payload. */
  tenantId: string;
}

export type ConsumerInboxOutcome =
  /** First sighting: the effect was applied and recorded in the same transaction. */
  | { outcome: "processed"; result: string | null }
  /** Already processed: skip it (§26). Not an error; duplicates are expected. */
  | { outcome: "duplicate" };

/**
 * The consumer's effect. It must use the client it is given — anything written
 * through another connection is outside the atomicity §28 requires and could
 * outlive a rolled-back inbox claim. The returned string is an optional outcome
 * recorded for investigation; nothing depends on it.
 */
export type ConsumerHandler = (_client: PoolClient) => Promise<string | null>;

const CLAIM_SQL = `
INSERT INTO processed_event (consumer, event_id, tenant_id)
VALUES ($1, $2, $3)
ON CONFLICT (consumer, event_id) DO NOTHING
RETURNING event_id`;

const RECORD_RESULT_SQL = `
UPDATE processed_event
   SET result = $3
 WHERE consumer = $1
   AND event_id = $2`;

export async function withConsumerInbox(
  pool: Pool,
  message: ConsumerMessage,
  handle: ConsumerHandler
): Promise<ConsumerInboxOutcome> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const claimed = await client.query(CLAIM_SQL, [
      message.consumer,
      message.eventId,
      message.tenantId
    ]);

    if (claimed.rows.length === 0) {
      // Either a previous delivery already processed it, or a concurrent worker is
      // processing it right now and we waited for its commit. Both mean: do not
      // run the effect a second time.
      await client.query("ROLLBACK");
      return { outcome: "duplicate" };
    }

    const result = await handle(client);
    if (result !== null) {
      await client.query(RECORD_RESULT_SQL, [message.consumer, message.eventId, result]);
    }

    await client.query("COMMIT");
    return { outcome: "processed", result };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
