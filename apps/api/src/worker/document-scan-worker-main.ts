// Document scan worker process (W4.2, issue #193).
//
// A separate process from the API. It binds no port. Each tick closes uploads
// that never got a file, then scans what is waiting (see
// persistence/document-scan.ts). Runbook: ops/runbooks/document-scan-worker.md

import { createDocumentScanner } from "@tovaryn/document-scanner";
import { createS3DocumentStore } from "@tovaryn/document-store-s3";
import { Pool } from "pg";

import { documentsFromEnv, DocumentsConfigError, type DocumentsConfig } from "../documents-config.js";
import { createLogger } from "../http/logging.js";
import { scanDocuments } from "../persistence/document-scan.js";
import { createDocumentScanReport } from "./document-scan-report.js";
import { DocumentScanWorkerConfigError, parseDocumentScanWorkerConfig } from "./document-scan-worker-config.js";
import { startOperationResolutionWorkerLoop } from "./operation-resolution-worker-loop.js";

async function main(): Promise<void> {
  const config = parseDocumentScanWorkerConfig(process.env);
  const { store, keys, space } = documentsFromEnv(process.env, createS3DocumentStore) as DocumentsConfig;
  const scanner = createDocumentScanner({ host: config.scannerHost, port: config.scannerPort });
  const logger = createLogger();
  const report = createDocumentScanReport(logger, config.workerId);
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "tovaryn-document-scan-worker"
  });
  pool.on("error", (error) => {
    logger.error("document_scan_worker_pool_error", { worker_id: config.workerId, error_name: error.name });
  });

  const handle = startOperationResolutionWorkerLoop({
    workerId: config.workerId,
    pollIntervalMs: config.pollIntervalMs,
    logger,
    runBatch: async () => {
      const summary = await scanDocuments(pool, {
        store, keys, space, scanner, batchLimit: config.batchLimit, stopping: () => handle.stopped
      });
      report(summary);
      return summary;
    }
  });
  logger.info("document_scan_worker_started", {
    worker_id: config.workerId, poll_interval_ms: config.pollIntervalMs, batch_limit: config.batchLimit
  });

  if (config.once) {
    await handle.tick();
    await pool.end();
    if (handle.lastTickFailed) process.exitCode = 1;
    return;
  }

  let stopping = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (stopping) return;
    stopping = true;
    void (async () => {
      try {
        await handle.stop();
        await pool.end();
        logger.info("document_scan_worker_stopped", { worker_id: config.workerId, signal });
      } catch {
        logger.error("document_scan_worker_shutdown_failed", { worker_id: config.workerId, signal });
        process.exitCode = 1;
      }
    })();
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  handle.start();
}

void main().catch((error: unknown) => {
  const known = error instanceof DocumentScanWorkerConfigError || error instanceof DocumentsConfigError;
  process.stderr.write(`document scan worker refused to start: ${known ? error.message : "unexpected error."}\n`);
  process.exitCode = 1;
});
