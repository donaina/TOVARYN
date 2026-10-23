// Read-only audit retention status (ticket B12.2a).
//
// This command answers "what would be due if deletion existed?" without deleting
// anything. It is deliberately not a metrics server and opens no port. The
// deletion job is B12.2b and remains unimplemented while the append-only audit
// guard and operator role model are reviewed.
//
// The command selects counts only. It never returns audit payloads, actor ids or
// hold reasons, so running it does not create a second copy of sensitive data.

import type { Pool, PoolClient } from "pg";

import {
  AUDIT_RETENTION_CATEGORY,
  isRetentionCategory,
  isRetentionTimestamp,
  type RetentionStatus
} from "../domain/retention.js";
import { readRetentionStatus } from "../persistence/retention-store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RetentionStatusOptions {
  databaseUrl: string;
  tenantId: string;
  dataCategory: string;
  asOf: string;
  json: boolean;
}

export class RetentionStatusUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetentionStatusUsageError";
  }
}

function databaseUrl(env: NodeJS.ProcessEnv): string {
  const raw = env.DATABASE_URL;
  if (raw === undefined || raw.trim() === "") {
    throw new RetentionStatusUsageError("DATABASE_URL is required.");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new RetentionStatusUsageError("DATABASE_URL must be a valid postgres:// or postgresql:// URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new RetentionStatusUsageError("DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }
  return raw;
}

function valueAfter(argv: string[], index: number, option: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new RetentionStatusUsageError(`${option} requires a value.`);
  }
  return value;
}

export function parseRetentionStatusCommand(
  argv: string[],
  env: NodeJS.ProcessEnv
): RetentionStatusOptions | { kind: "help" } {
  let tenantId: string | undefined;
  let dataCategory = AUDIT_RETENTION_CATEGORY;
  let asOf = new Date().toISOString();
  let json = false;
  const seen = new Set<string>();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case "--help":
        return { kind: "help" };
      case "--json":
        if (seen.has(arg)) throw new RetentionStatusUsageError("--json was supplied twice.");
        seen.add(arg);
        json = true;
        break;
      case "--tenant": {
        if (seen.has(arg)) throw new RetentionStatusUsageError("--tenant was supplied twice.");
        seen.add(arg);
        tenantId = valueAfter(argv, i, arg);
        i += 1;
        break;
      }
      case "--category": {
        if (seen.has(arg)) throw new RetentionStatusUsageError("--category was supplied twice.");
        seen.add(arg);
        dataCategory = valueAfter(argv, i, arg);
        i += 1;
        break;
      }
      case "--as-of": {
        if (seen.has(arg)) throw new RetentionStatusUsageError("--as-of was supplied twice.");
        seen.add(arg);
        asOf = valueAfter(argv, i, arg);
        i += 1;
        break;
      }
      default:
        throw new RetentionStatusUsageError(`Unknown option: ${arg}`);
    }
  }

  if (tenantId === undefined) {
    throw new RetentionStatusUsageError("--tenant is required; there is no implicit tenant.");
  }
  if (!UUID.test(tenantId)) {
    throw new RetentionStatusUsageError("--tenant must be a UUID.");
  }
  if (!isRetentionCategory(dataCategory)) {
    throw new RetentionStatusUsageError(
      "--category must start with a lowercase letter and contain only lowercase letters, digits, '_', '.' or '-'."
    );
  }
  if (!isRetentionTimestamp(asOf)) {
    throw new RetentionStatusUsageError("--as-of must be an ISO-8601 UTC timestamp.");
  }

  return {
    databaseUrl: databaseUrl(env),
    tenantId,
    dataCategory,
    asOf: new Date(asOf).toISOString(),
    json
  };
}

export async function readRetentionStatusSnapshot(
  pool: Pool,
  tenantId: string,
  dataCategory: string,
  asOf: string
): Promise<RetentionStatus> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const status = await readRetentionStatus(client, tenantId, dataCategory, asOf);
    await client.query("COMMIT");
    return status;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function formatRetentionStatus(status: RetentionStatus): string {
  const lines = [
    `Audit retention status (${status.dataCategory})`,
    `Tenant: ${status.tenantId}`,
    `As of: ${status.asOf}`,
    status.configured
      ? `Policy: version ${status.policyVersion}, ${status.enabled ? "enabled" : "disabled"}`
      : "Policy: not configured (no duration has been supplied)",
    status.archiveCutoff === null
      ? "Archive cutoff (recorded_at): none"
      : `Archive cutoff (recorded_at): ${status.archiveCutoff}`,
    `Due: ${status.dueCount} (held: ${status.heldCount}, eligible: ${status.eligibleCount})`,
    `Active holds: ${status.activeHoldCount}`,
    "Deletion: not implemented in B12.2a"
  ];
  if (!status.supported) {
    lines.push("Support: no eligibility query exists for this data category yet");
  }
  return lines.join("\n");
}
