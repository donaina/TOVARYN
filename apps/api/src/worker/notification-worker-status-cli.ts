// Read-only notification worker status command (ticket B28a).
//
// Usage:
//   npm run notification-worker:status
//   npm run notification-worker:status -- --json
//   npm run notification-worker:status -- --fail-if-pending-over=100
//
// The command is safe to run against a live database in a synthetic/reference
// environment: it opens a read-only transaction, selects counts only and writes
// nothing. It is not a metrics server and it opens no port.

import { Pool } from "pg";

import {
  evaluateNotificationWorkerStatus,
  formatNotificationWorkerStatus,
  NotificationWorkerStatusUsageError,
  parseNotificationWorkerStatusCommand,
  readNotificationWorkerStatus
} from "./notification-worker-status.js";

const USAGE = `Usage: npm run notification-worker:status -- [options]

Read-only notification worker backlog and failure snapshot.

Options:
  --json                                      machine-readable output
  --stale-sending-seconds=N                   SENDING age considered stale (1-86400)
  --recent-hours=N                            recent failure window (1-168)
  --fail-if-pending-over=N                    exit 1 when PENDING > N
  --fail-if-oldest-pending-seconds-over=N     exit 1 when oldest PENDING age > N
  --fail-if-stale-sending-over=N              exit 1 when stale SENDING > N
  --fail-if-recent-failures-over=N            exit 1 when recent failures > N
  --help                                      show this help

Environment:
  DATABASE_URL                                required
  NOTIFICATION_STATUS_STALE_SENDING_SECONDS   default 300
  NOTIFICATION_STATUS_RECENT_HOURS            default 24

Exit codes:
  0  snapshot read and no threshold breached
  1  snapshot read but a threshold was breached
  2  usage, configuration or query failure

No recipient, variables, template content or error message is selected.`;

function errorName(error: unknown): string {
  return error instanceof Error && error.name !== "" ? error.name : "UnknownError";
}

export async function runNotificationWorkerStatus(
  argv: string[],
  env: NodeJS.ProcessEnv,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream
): Promise<number> {
  let command;
  try {
    command = parseNotificationWorkerStatusCommand(argv, env);
  } catch (error) {
    if (error instanceof NotificationWorkerStatusUsageError) {
      stderr.write(`${error.message}\n\n${USAGE}\n`);
      return 2;
    }
    stderr.write(`notification worker status failed (${errorName(error)}).\n`);
    return 2;
  }

  if (command.kind === "help") {
    stdout.write(`${USAGE}\n`);
    return 0;
  }

  const pool = new Pool({
    connectionString: command.options.databaseUrl,
    max: 1,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    application_name: "tovaryn-notification-worker-status"
  });

  try {
    const status = await readNotificationWorkerStatus(pool, {
      staleSendingSeconds: command.options.staleSendingSeconds,
      recentWindowHours: command.options.recentWindowHours
    });
    const evaluation = evaluateNotificationWorkerStatus(status, command.options.thresholds);

    if (command.options.json) {
      stdout.write(
        `${JSON.stringify(
          {
            ...status,
            thresholds: command.options.thresholds,
            breached: evaluation.breached
          },
          null,
          2
        )}\n`
      );
    } else {
      stdout.write(`${formatNotificationWorkerStatus(status)}\n`);
      stdout.write(
        evaluation.breached.length === 0
          ? "Thresholds: OK\n"
          : `Thresholds: BREACHED (${evaluation.breached.join(", ")})\n`
      );
    }

    return evaluation.exitCode;
  } catch (error) {
    // Never print the driver message: it can contain a host, user or connection
    // fragment. The name is enough to distinguish a query failure from a usage
    // failure, and the logs/runbook carry the rest.
    stderr.write(`notification worker status query failed (${errorName(error)}).\n`);
    return 2;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

void runNotificationWorkerStatus(process.argv.slice(2), process.env, process.stdout, process.stderr)
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`notification worker status failed (${errorName(error)}).\n`);
    process.exitCode = 2;
  });
