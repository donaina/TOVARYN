// Document scan worker settings (W4.2). Read once at start. The storage and key
// settings are the API's own, so the two can never disagree about them.

import { hostname } from "node:os";

export interface DocumentScanWorkerConfig {
  databaseUrl: string;
  scannerHost: string;
  scannerPort: number;
  workerId: string;
  pollIntervalMs: number;
  batchLimit: number;
  once: boolean;
}

export class DocumentScanWorkerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentScanWorkerConfigError";
  }
}

export function parseDocumentScanWorkerConfig(env: NodeJS.ProcessEnv): DocumentScanWorkerConfig {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new DocumentScanWorkerConfigError(`${name} is required.`);
    return value;
  };
  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const raw = env[name]?.trim() || String(fallback);
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < min || value > max) {
      throw new DocumentScanWorkerConfigError(`${name} must be a whole number from ${min} to ${max}.`);
    }
    return value;
  };

  if (env.TOVARYN_DOCUMENTS?.trim() !== "on") {
    throw new DocumentScanWorkerConfigError("documents are off, so there is nothing to scan. Set TOVARYN_DOCUMENTS=on.");
  }
  const once = env.DOCUMENT_SCAN_WORKER_ONCE?.trim() || "false";
  if (once !== "true" && once !== "false") throw new DocumentScanWorkerConfigError("DOCUMENT_SCAN_WORKER_ONCE must be true or false.");

  return {
    databaseUrl: required("DATABASE_URL"),
    scannerHost: required("TOVARYN_DOCUMENT_SCANNER_HOST"),
    scannerPort: integer("TOVARYN_DOCUMENT_SCANNER_PORT", 3310, 1, 65_535),
    workerId: env.DOCUMENT_SCAN_WORKER_ID?.trim() || `document-scan-${hostname()}-${process.pid}`,
    pollIntervalMs: integer("DOCUMENT_SCAN_WORKER_POLL_MS", 5_000, 100, 300_000),
    batchLimit: integer("DOCUMENT_SCAN_WORKER_BATCH", 20, 1, 200),
    once: once === "true"
  };
}
