// Notification worker process entrypoint (ticket B27b.1).
//
// This is a separate process from the API. It shares the database and the B27a
// dispatcher, but binds no port and exposes no public endpoint. Start it with
// `npm run start:notification-worker` after a build, or
// `npm run dev:notification-worker` locally.
//
// The sandbox provider is the only transport constructible here. D16 (real
// channel, consent, provisional wording and provider) is still open; selecting a
// production provider from an environment variable would pretend that decision
// had been made.
//
// Shutdown order is: stop scheduling, wait for the in-flight batch, close the
// pool. A batch already handed to the provider is allowed to finish and record
// its outcome; interrupting it would produce a claim that has to wait for the
// lease to expire.

import { Pool } from "pg";

import { exponentialBackoff } from "../domain/outbox.js";
import { createLogger } from "../http/logging.js";
import { SandboxEmailProvider } from "../notifications/sandbox-email-provider.js";
import { dispatchNotificationBatch } from "../persistence/notification-dispatcher.js";
import {
  NotificationWorkerConfigError,
  parseNotificationWorkerConfig
} from "./notification-worker-config.js";
import { startNotificationWorkerLoop } from "./notification-worker-loop.js";

function errorName(error: unknown): string {
  return error instanceof Error && error.name !== "" ? error.name : "UnknownError";
}

async function main(): Promise<void> {
  const config = parseNotificationWorkerConfig(process.env);
  const logger = createLogger();
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "tovaryn-notification-worker"
  });
  const provider = new SandboxEmailProvider();
  const retryDelayMs = exponentialBackoff({
    baseMs: config.retryBaseMs,
    factor: config.retryFactor,
    maxMs: config.retryMaxMs
  });

  // An idle client can fail outside a tick. Without a listener, pg's pool emits
  // an unhandled `error` event and the worker process exits; the next query can
  // use a fresh client, so log the fact and keep draining.
  pool.on("error", (error) => {
    logger.error("notification_worker_pool_error", {
      worker_id: config.workerId,
      error_name: errorName(error)
    });
  });

  const handle = startNotificationWorkerLoop({
    workerId: config.workerId,
    pollIntervalMs: config.pollIntervalMs,
    logger,
    runBatch: (at) =>
      dispatchNotificationBatch(
        pool,
        provider,
        {
          publisher: {
            workerId: config.workerId,
            leaseMs: config.leaseMs,
            maxAttempts: config.maxAttempts,
            retryDelayMs
          },
          limit: config.batchLimit,
          staleSendingMs: config.staleSendingMs
        },
        at
      )
  });

  logger.info("notification_worker_started", {
    worker_id: config.workerId,
    provider: provider.name,
    once: config.once,
    poll_interval_ms: config.pollIntervalMs,
    batch_limit: config.batchLimit,
    lease_ms: config.leaseMs,
    max_attempts: config.maxAttempts,
    stale_sending_ms: config.staleSendingMs
  });

  if (config.once) {
    const summary = await handle.tick();
    const tickFailed = handle.lastTickFailed;
    await pool.end();
    logger.info("notification_worker_once_complete", {
      worker_id: config.workerId,
      tick_failed: tickFailed,
      claimed: summary?.claimed ?? 0,
      delivered: summary?.delivered ?? 0,
      retried: summary?.retried ?? 0,
      failed: summary?.failed ?? 0,
      expired: summary?.expired ?? 0,
      accepted: summary?.accepted ?? 0
    });
    // A smoke test that could not run is a failed smoke test, even though the
    // loop itself deliberately keeps polling after a batch error.
    if (tickFailed) process.exitCode = 1;
    return;
  }

  let shutdownStarted = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    logger.info("notification_worker_stopping", { worker_id: config.workerId, signal });

    void (async () => {
      try {
        await handle.stop();
        await pool.end();
        logger.info("notification_worker_stopped", { worker_id: config.workerId, signal });
      } catch (error) {
        logger.error("notification_worker_shutdown_failed", {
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
  if (error instanceof NotificationWorkerConfigError) {
    process.stderr.write(`notification worker configuration error: ${error.message}\n`);
  } else {
    process.stderr.write("notification worker failed to start.\n");
  }
  process.exitCode = 1;
});
