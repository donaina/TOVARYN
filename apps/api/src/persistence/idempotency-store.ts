// Durable API idempotency (ticket B14a).
//
// Grounded in docs/06-API/05-Idempotency.md. The section numbers below are that
// document's, and this module exists to implement them rather than to reinterpret
// them.
//
// The shape is one deep entry point, `withIdempotency`, which owns the whole
// decision and leaves no way to get it half-right:
//
//     withIdempotency(pool, claim, work)
//       -> created        run `work` and commit it, atomically      (§26, §32)
//       -> replayed       the same request already succeeded        (§8, §13)
//       -> in_progress    the original is still running             (§12)
//       -> unknown_outcome the original's outcome is unknown        (§16)
//       -> conflict       same key, materially different payload    (§9)
//       -> expired        the record is past its retention window   (§21)
//
// Callers cannot skip the atomicity, because `work` is the only way to produce
// the business effect and it is handed a client inside this transaction. §32
// requires the idempotency record and the local business state to be coordinated
// atomically; doing that here means a failure rolls back both, so a failed attempt
// leaves no record to misinterpret as "already done", and a retry is a genuinely
// fresh claim (§15 allows controlled retry). That is also why no
// "failed" status exists — see db/migrations/0004_idempotency_scope.sql.
//
// Concurrency (§31) is enforced by the database, not by this code: the four-part
// unique constraint on (tenant_id, scope, operation, idempotency_key) plus
// `INSERT ... ON CONFLICT DO NOTHING` means two simultaneous requests with one key
// cannot both claim it, and the loser blocks until the winner commits and then
// sees the winner's result. A volatile cache could not do that (§19).

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import type { IdempotencyOutcome, IdempotencyStatus } from "../domain/idempotency.js";

export interface IdempotencyClaim {
  tenantId: string;
  /**
   * The client/application component of the §7 scope. The caller derives it from
   * the authenticated client; it is not the user, so two applications using the
   * same key do not collide (§39).
   */
  scope: string;
  operation: string;
  key: string;
  /** From `requestFingerprint()`. §10 `request_hash`. */
  fingerprint: string;
  /**
   * §20: retention is a policy, so the caller supplies the window. `null` means
   * no window has been agreed yet: the record is retained and never treated as
   * expired. That is the safe direction — an expired record that still describes a
   * completed effect would invite the duplicate the header exists to prevent.
   * The institutional duration is unresolved (decision register D11/D15).
   */
  expiresAt: string | null;
  /** Caller-supplied "now", so decisions are deterministic and testable. */
  at: string;
}

/**
 * The business effect, executed inside the claim's transaction. It must use the
 * client it is given — anything written through another connection is outside the
 * atomicity §32 requires.
 */
export type IdempotencyWork = (_client: PoolClient) => Promise<{
  /**
   * §10 `response_reference`: the record this key produced. A replay returns it,
   * so the effect is never re-derived from mutable state.
   */
  responseReference: string;
  /** Set only when the produced record is an operational request. */
  requestId?: string | null;
}>;

export interface IdempotencyRecordRow {
  id: string;
  request_fingerprint: string;
  request_id: string | null;
  response_reference: string | null;
  status: IdempotencyStatus;
  expires_at: Date | null;
}

const INSERT_SQL = `
INSERT INTO idempotency_record
       (id, tenant_id, scope, operation, idempotency_key, request_fingerprint, status, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, 'IN_PROGRESS', $7)
ON CONFLICT ON CONSTRAINT idempotency_record_scope_key DO NOTHING
RETURNING id`;

// FOR UPDATE so that two concurrent losers cannot both act on the same row: the
// second waits for the first to commit and then re-reads the committed version.
const SELECT_SQL = `
SELECT id, request_fingerprint, request_id, response_reference, status, expires_at
  FROM idempotency_record
 WHERE tenant_id = $1
   AND scope = $2
   AND operation = $3
   AND idempotency_key = $4
   FOR UPDATE`;

const COMPLETE_SQL = `
UPDATE idempotency_record
   SET status = 'COMPLETED',
       request_id = $2,
       response_reference = $3
 WHERE id = $1`;

type ClaimAttempt =
  | { kind: "claimed"; recordId: string }
  | { kind: "existing"; row: IdempotencyRecordRow }
  | { kind: "vanished" };

async function claimOrLoad(client: PoolClient, claim: IdempotencyClaim): Promise<ClaimAttempt> {
  const inserted = await client.query(INSERT_SQL, [
    randomUUID(),
    claim.tenantId,
    claim.scope,
    claim.operation,
    claim.key,
    claim.fingerprint,
    claim.expiresAt === null ? null : new Date(claim.expiresAt)
  ]);

  if (inserted.rows.length === 1) {
    return { kind: "claimed", recordId: (inserted.rows[0] as { id: string }).id };
  }

  const found = await client.query(SELECT_SQL, [
    claim.tenantId,
    claim.scope,
    claim.operation,
    claim.key
  ]);

  if (found.rows.length === 0) return { kind: "vanished" };
  return { kind: "existing", row: found.rows[0] as IdempotencyRecordRow };
}

/**
 * Settle the claim, tolerating the (currently unreachable) case where a record is
 * removed between the insert attempt and the locking read.
 */
async function settleClaim(client: PoolClient, claim: IdempotencyClaim): Promise<SettledClaim> {
  for (let round = 0; ; round++) {
    const attempt = await claimOrLoad(client, claim);
    if (attempt.kind !== "vanished") return attempt;
    if (round >= 2) throw new IdempotencyClaimContentionError(claim);
  }
}

/** A claim that reached a definite answer: ours, or one that already exists. */
type SettledClaim = Extract<ClaimAttempt, { kind: "claimed" } | { kind: "existing" }>;

/**
 * Raised when the stored status is one this build does not understand. Better to
 * fail loudly than to let a status introduced by a later migration fall through
 * and be reported as "no decision".
 */
export class UnknownIdempotencyStatusError extends Error {
  constructor(readonly status: string) {
    super(`Unrecognised idempotency record status '${status}'.`);
    this.name = "UnknownIdempotencyStatusError";
  }
}

/**
 * Raised when the claim row keeps disappearing between the insert attempt and the
 * locking read. Only a retention sweep could do that, and one does not exist yet;
 * this is here so that adding one has to confront the interaction deliberately
 * instead of silently degrading into a duplicate effect.
 */
export class IdempotencyClaimContentionError extends Error {
  constructor(claim: Pick<IdempotencyClaim, "tenantId" | "operation">) {
    super(
      `Could not settle an idempotency claim for operation '${claim.operation}' in tenant '${claim.tenantId}': ` +
        `the record repeatedly vanished. A concurrent retention sweep must not remove records that are being claimed.`
    );
    this.name = "IdempotencyClaimContentionError";
  }
}

/**
 * Settle the claim and, if it is ours, run `work` and commit it in one
 * transaction. Throws whatever `work` throws after rolling back, so no record and
 * no business state survive a failure.
 */
export async function withIdempotency(
  pool: Pool,
  claim: IdempotencyClaim,
  work: IdempotencyWork
): Promise<IdempotencyOutcome> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const attempt = await settleClaim(client, claim);

    if (attempt.kind === "claimed") {
      const produced = await work(client);
      await client.query(COMPLETE_SQL, [
        attempt.recordId,
        produced.requestId ?? null,
        produced.responseReference
      ]);
      await client.query("COMMIT");
      return {
        outcome: "created",
        recordId: attempt.recordId,
        requestId: produced.requestId ?? null,
        responseReference: produced.responseReference
      };
    }

    const row = attempt.row;

    // §9 before §21. A fingerprint mismatch is a client correctness violation and
    // is independent of timing, so it is reported consistently even once the record
    // has aged out; both outcomes require the client to use a new key anyway.
    if (row.request_fingerprint !== claim.fingerprint) {
      await client.query("ROLLBACK");
      return { outcome: "conflict" };
    }

    if (row.expires_at !== null && row.expires_at.getTime() <= new Date(claim.at).getTime()) {
      // §21. Deliberately NOT re-claimed: the record may describe a completed
      // effect, and starting fresh under the same key is exactly the duplicate the
      // header exists to prevent. The client is told to use a new key.
      await client.query("ROLLBACK");
      return { outcome: "expired" };
    }

    const reference = {
      recordId: row.id,
      requestId: row.request_id,
      responseReference: row.response_reference
    };

    switch (row.status) {
      case "COMPLETED":
        await client.query("ROLLBACK");
        return { outcome: "replayed", ...reference };
      case "IN_PROGRESS":
        await client.query("ROLLBACK");
        return { outcome: "in_progress", ...reference };
      case "UNKNOWN":
        // §16: preserve the ambiguity. The same key must not start a fresh
        // financial operation; resolution is enquiry and reconciliation.
        await client.query("ROLLBACK");
        return { outcome: "unknown_outcome", ...reference };
      default:
        // Unreachable while the CHECK constraint matches this vocabulary, but a
        // future migration could add a status. Refuse to guess.
        await client.query("ROLLBACK");
        throw new UnknownIdempotencyStatusError(String(row.status));
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
