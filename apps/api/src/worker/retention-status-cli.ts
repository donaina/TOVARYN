// Read-only audit retention status command (ticket B12.2a).
//
// Usage:
//   npm run retention:audit:status -- --tenant <uuid>
//   npm run retention:audit:status -- --tenant <uuid> --json
//   npm run retention:audit:status -- --tenant <uuid> --as-of 2026-10-23T00:00:00.000Z
//
// The command opens a READ ONLY transaction, selects counts only and writes
// nothing. It is not a deletion job and cannot delete audit evidence.

import { Pool } from "pg";

import {
  formatRetentionStatus,
  parseRetentionStatusCommand,
  readRetentionStatusSnapshot,
  RetentionStatusUsageError
} from "./retention-status.js";

const USAGE = `Usage: npm run retention:audit:status -- --tenant <uuid> [options]

Read-only audit retention eligibility snapshot.

Options:
  --tenant <uuid>       required; there is no implicit tenant
  --category <name>     data category (default audit_event)
  --as-of <timestamp>   ISO-8601 UTC evaluation time (default now)
  --json                machine-readable output
  --help                show this help

Environment:
  DATABASE_URL          required

Exit codes:
  0  snapshot read
  2  usage, configuration or query failure

This command does not delete or archive anything. B12.2b owns the disabled-by-default
retention job. No retention duration is seeded.`;

function errorName(error: unknown): string {
  return error instanceof Error && error.name !== "" ? error.name : "UnknownError";
}

export async function runRetentionStatus(
  argv: string[],
  env: NodeJS.ProcessEnv,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream
): Promise<number> {
  let command;
  try {
    command = parseRetentionStatusCommand(argv, env);
  } catch (error) {
    if (error instanceof RetentionStatusUsageError) {
      stderr.write(`${error.message}\n\n${USAGE}\n`);
      return 2;
    }
    stderr.write(`retention status failed (${errorName(error)}).\n`);
    return 2;
  }

  if ("kind" in command) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }

  const pool = new Pool({
    connectionString: command.databaseUrl,
    max: 1,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    application_name: "tovaryn-retention-status"
  });

  try {
    const status = await readRetentionStatusSnapshot(
      pool,
      command.tenantId,
      command.dataCategory,
      command.asOf
    );
    stdout.write(
      command.json
        ? `${JSON.stringify(status, null, 2)}\n`
        : `${formatRetentionStatus(status)}\n`
    );
    return 0;
  } catch (error) {
    // The driver message can contain a host or user; never print it.
    stderr.write(`retention status query failed (${errorName(error)}).\n`);
    return 2;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

const isMain = process.argv[1]?.endsWith("retention-status-cli.ts") === true
  || process.argv[1]?.endsWith("retention-status-cli.js") === true;

if (isMain) {
  const code = await runRetentionStatus(process.argv.slice(2), process.env, process.stdout, process.stderr);
  process.exitCode = code;
}
