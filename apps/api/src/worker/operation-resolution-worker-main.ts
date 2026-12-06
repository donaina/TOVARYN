// Operation resolution worker process entrypoint (ticket B17).
//
// This is a separate process from the API. It binds no port and exposes no
// public endpoint. Start it with `npm run start:operation-resolution-worker`
// after a build, or `npm run dev:operation-resolution-worker` locally.
//
// Each tick queries operation_unresolved_idx for the oldest unresolved UNKNOWN
// operations and records an alert outbox event for each one. The alert is
// durable evidence an operator was notified; the worker never replays the
// core-banking write and never resolves an operation on its own. An operator
// must enquire into and resolve each operation through the API.
//
// Shutdown order is: stop scheduling, wait for the in-flight batch, close the
// pool.

import { Pool } from "pg";

import { createLogger } from "../http/logging.js";
import { alertUnresolvedOperations } from "../persistence/operation-resolution-alert.js";
import {
  OperationResolutionWorkerConfigError,
  parseOperationResolutionWorkerConfig
} from "./operation-resolution-worker-config.js";
import { startOperationResolutionWorkerLoop } from "./operation-resolution-worker-loop.js";

function errorName(error: unknown): string {
  return error instanceof Error && error.name !== "" ? error.name : "UnknownError";
}

async function main(): Promise<void> {
  const config = parseOperationResolutionWorkerConfig(process.env);
  const logger = createLogger();
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 4,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "tovaryn-operation-resolution-worker"
  });

  pool.on("error", (error) => {
    logger.error("operation_resolution_worker_pool_error", {
      worker_id: config.workerId,
      error_name: errorName(error)
    });
  });

  // In-process dedup so one unresolved operation is not re-alerted on every
  // poll while the process runs. It is reset on restart, which is the
  // recovery-after-restart behaviour: unresolved operations that accumulated
  // while the worker was down are re-alerted.
  const alreadyAlerted = new Set<string>();

  const handle = startOperationResolutionWorkerLoop({
    workerId: config.workerId,
    pollIntervalMs: config.pollIntervalMs,
    logger,
    runBatch: async () =>
      alertUnresolvedOperations(
        pool,
        process.env.OPERATION_RESOLUTION_TENANT_ID ?? "",
        config.batchLimit,
        alreadyAlerted
      )
  });

  logger.info("operation_resolution_worker_started", {
    worker_id: config.workerId,
    poll_interval_ms: config.pollIntervalMs,
    batch_limit: config.batchLimit
  });

  if (config.once) {
    const summary = await handle.tick();
    const tickFailed = handle.lastTickFailed;
    await pool.end();
    logger.info("operation_resolution_worker_once_complete", {
      worker_id: config.workerId,
      tick_failed: tickFailed,
      scanned: (summary as { scanned?: number } | null)?.scanned ?? 0,
      alerted: (summary as { alerted?: number } | null)?.alerted ?? 0
    });
    if (tickFailed) process.exitCode = 1;
    return;
  }

  let shutdownStarted = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    logger.info("operation_resolution_worker_stopping", { worker_id: config.workerId, signal });

    void (async () => {
      try {
        await handle.stop();
        await pool.end();
        logger.info("operation_resolution_worker_stopped", { worker_id: config.workerId, signal });
      } catch (error) {
        logger.error("operation_resolution_worker_shutdown_failed", {
          worker_id: config.workerId,
          signal,
          error_name: errorName(error)
        });
        process.exitCode = 1;
      }
    })();
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  handle.start();
}

void main().catch((error: unknown) => {
  if (error instanceof OperationResolutionWorkerConfigError) {
    process.stderr.write(`operation resolution worker configuration error: ${error.message}\n`);
  } else {
    process.stderr.write("operation resolution worker failed to start.\n");
  }
  process.exitCode = 1;
});
