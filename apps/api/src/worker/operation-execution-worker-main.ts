// Operation execution worker process (issue #126).
//
// A separate process from the API. It binds no port. Each tick recovers
// abandoned claims to UNKNOWN and executes approved PENDING operations through
// the configured CBA adapter (see persistence/operation-executor.ts). It never
// retries and never resolves an UNKNOWN outcome; operators do that via B17.
//
// Start with `npm run start:operation-execution-worker` after a build.
// Shutdown: stop scheduling, wait for the in-flight batch, close the pool.

import { loadCbaAdapter } from "@tovaryn/contracts";
import { Pool } from "pg";

import { createLogger } from "../http/logging.js";
import { executePendingOperations } from "../persistence/operation-executor.js";
import {
  OperationExecutionWorkerConfigError,
  parseOperationExecutionWorkerConfig
} from "./operation-execution-worker-config.js";
import { startOperationResolutionWorkerLoop } from "./operation-resolution-worker-loop.js";

function errorName(error: unknown): string {
  return error instanceof Error && error.name !== "" ? error.name : "UnknownError";
}

async function main(): Promise<void> {
  const config = parseOperationExecutionWorkerConfig(process.env);
  const logger = createLogger();
  const adapter = await loadCbaAdapter(config.adapterId);
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "tovaryn-operation-execution-worker"
  });

  pool.on("error", (error) => {
    logger.error("operation_execution_worker_pool_error", {
      worker_id: config.workerId,
      error_name: errorName(error)
    });
  });

  const handle = startOperationResolutionWorkerLoop({
    workerId: config.workerId,
    pollIntervalMs: config.pollIntervalMs,
    logger,
    runBatch: async (at) => {
      const summary = await executePendingOperations(pool, adapter, {
        tenantId: config.tenantId,
        workerId: config.workerId,
        batchLimit: config.batchLimit,
        leaseMs: config.leaseMs
      });
      if (summary.claimed > 0 || summary.recovered > 0) {
        // Counts only: no request content, customer data or CBA response.
        logger.info("operation_execution_worker_batch", {
          worker_id: config.workerId,
          at,
          recovered: summary.recovered,
          claimed: summary.claimed,
          succeeded: summary.succeeded,
          failed: summary.failed,
          unknown: summary.unknown,
          lost_claims: summary.lostClaims
        });
      }
      return summary;
    }
  });

  logger.info("operation_execution_worker_started", {
    worker_id: config.workerId,
    adapter_id: config.adapterId,
    poll_interval_ms: config.pollIntervalMs,
    batch_limit: config.batchLimit,
    lease_ms: config.leaseMs
  });

  if (config.once) {
    await handle.tick();
    const tickFailed = handle.lastTickFailed;
    await pool.end();
    if (tickFailed) process.exitCode = 1;
    return;
  }

  let shutdownStarted = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    logger.info("operation_execution_worker_stopping", { worker_id: config.workerId, signal });
    void (async () => {
      try {
        await handle.stop();
        await pool.end();
        logger.info("operation_execution_worker_stopped", { worker_id: config.workerId, signal });
      } catch (error) {
        logger.error("operation_execution_worker_shutdown_failed", {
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
  if (error instanceof OperationExecutionWorkerConfigError) {
    process.stderr.write(`operation execution worker configuration error: ${error.message}\n`);
  } else {
    process.stderr.write("operation execution worker failed to start.\n");
  }
  process.exitCode = 1;
});
