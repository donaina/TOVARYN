// Shared plumbing for the case stores (ticket B25a/B25b).
//
// The lifecycle store and the annotation store need the same three things:
// a transaction wrapper, a typed domain refusal that rolls the transaction back,
// and the idempotency claim/failure mapping. Keeping them here means the
// idempotency rules cannot drift between the two stores.
//
// Everything is deliberately small. This is not a generic persistence layer; it
// is the part the case module shares.

import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import type { CaseIdempotency, CaseServiceError } from "../domain/case.js";
import type { IdempotencyOutcome } from "../domain/idempotency.js";
import type { IdempotencyClaim } from "./idempotency-store.js";

/** The minimal database surface a reader needs, so a pool and client both fit. */
export interface CaseQueryable {
  query(_text: string, _values?: unknown[]): Promise<{ rows: unknown[]; rowCount?: number | null }>;
}

/**
 * A domain refusal, carried as an exception so every transaction boundary —
 * plain or idempotency-owned — rolls back before it is turned into a response.
 * Returning a result instead would let a caller commit an empty transaction,
 * which is harmless but hides the intent.
 */
export class CaseRuleError extends Error {
  constructor(readonly detail: CaseServiceError) {
    super(detail.message);
    this.name = "CaseRuleError";
  }
}

/** ROLLBACK can itself fail on a dead connection; the original error matters more. */
export async function safeRollback(client: PoolClient): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Ignored: the connection is already unusable and the caller sees the cause.
  }
}

export async function runInTransaction<T>(
  pool: Pool,
  work: (_client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await safeRollback(client);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Resolve the authenticated subject to a `staff_user` row in this tenant.
 *
 * The domain works in identity-provider subjects; the schema references staff
 * rows. This is the single translation point. A subject with no staff row cannot
 * author a case record or an annotation, and the refusal is explicit rather than
 * a foreign-key error.
 */
export async function staffIdFor(
  client: PoolClient,
  tenantId: string,
  subject: string
): Promise<string> {
  const { rows, rowCount } = await client.query(
    `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`,
    [tenantId, subject]
  );
  const row = rows[0] as { id: string } | undefined;
  if (row === undefined || (rowCount ?? 0) === 0) {
    throw new CaseRuleError({
      code: "unknown_actor",
      message: "The authenticated subject has no staff record in this tenant."
    });
  }
  return row.id;
}

export function claimFor(
  principal: Principal,
  tenantId: string,
  idempotency: CaseIdempotency
): IdempotencyClaim {
  return {
    tenantId,
    // §7 scope: the client, not the user. When the token carries no `azp`, the
    // subject is a safe narrower partition — two callers can never collide.
    scope: principal.clientId ?? principal.subject,
    operation: idempotency.operation,
    key: idempotency.key,
    fingerprint: idempotency.fingerprint,
    // §20: no institutional window is agreed yet (D11/D15), so the record is
    // retained rather than given an invented expiry.
    expiresAt: null,
    at: idempotency.at
  };
}

/** Translate an idempotency outcome that did not produce a fresh effect. */
export function idempotencyFailure(
  outcome: Exclude<IdempotencyOutcome["outcome"], "created" | "replayed">
): CaseServiceError {
  switch (outcome) {
    case "conflict":
      return {
        code: "idempotency_conflict",
        message: "This Idempotency-Key was already used for a different request."
      };
    case "expired":
      return {
        code: "idempotency_expired",
        message: "This Idempotency-Key is past its retention window. Generate a new key."
      };
    case "in_progress":
      return {
        code: "idempotency_in_progress",
        message: "A request with this Idempotency-Key is still in progress."
      };
    case "unknown_outcome":
      return {
        code: "unknown_outcome",
        message: "The original request's outcome is unknown; resolve it by enquiry before retrying."
      };
    default:
      return { code: "unknown_outcome", message: "The idempotency outcome could not be determined." };
  }
}
