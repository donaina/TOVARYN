// Notification worker configuration (ticket B27b.1).
//
// All values are read once at process start and validated before a pool is
// created. A worker that starts with a half-valid policy is worse than one that
// refuses to start: it would claim events with an unintended lease or retry
// bound and make the outbox harder to reason about.
//
// No configuration value here selects a real transport. D16 is still open, so
// the only provider the process can construct is the deterministic sandbox.

import { hostname } from "node:os";

export interface NotificationWorkerConfig {
  databaseUrl: string;
  workerId: string;
  pollIntervalMs: number;
  batchLimit: number;
  leaseMs: number;
  maxAttempts: number;
  staleSendingMs: number;
  retryBaseMs: number;
  retryFactor: number;
  retryMaxMs: number;
  dbPoolMax: number;
  /** Run one batch and exit. Useful for a controlled smoke test, not for service. */
  once: boolean;
}

export interface NotificationWorkerRuntimeDefaults {
  hostname?: string;
  pid?: number;
}

export class NotificationWorkerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationWorkerConfigError";
  }
}

const WORKER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

function defaultWorkerId(runtime: NotificationWorkerRuntimeDefaults): string {
  const host = (runtime.hostname ?? hostname()).replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 64);
  const pid = runtime.pid ?? process.pid;
  return `notification-${host}-${pid}`;
}

function readInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  if (raw.trim() === "") {
    throw new NotificationWorkerConfigError(`${name} must not be empty.`);
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new NotificationWorkerConfigError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new NotificationWorkerConfigError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  return value;
}

function readBoolean(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new NotificationWorkerConfigError(`${name} must be true or false.`);
}

function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const raw = env.DATABASE_URL;
  if (raw === undefined || raw.trim() === "") {
    throw new NotificationWorkerConfigError(
      "DATABASE_URL is required. The worker will not start without a database."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new NotificationWorkerConfigError(
      "DATABASE_URL must be a valid postgres:// or postgresql:// URL."
    );
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new NotificationWorkerConfigError(
      "DATABASE_URL must use the postgres:// or postgresql:// scheme."
    );
  }
  return raw;
}

function readWorkerId(env: NodeJS.ProcessEnv, runtime: NotificationWorkerRuntimeDefaults): string {
  const raw = env.NOTIFICATION_WORKER_ID;
  // An empty value is the same as unset. The example environment leaves the
  // variable blank so the host/pid default applies without a trap on first run.
  if (raw === undefined || raw.trim() === "") return defaultWorkerId(runtime);
  if (!WORKER_ID_PATTERN.test(raw)) {
    throw new NotificationWorkerConfigError(
      "NOTIFICATION_WORKER_ID must be 1-128 safe characters ([A-Za-z0-9_.:-], starting with an alphanumeric)."
    );
  }
  return raw;
}

/**
 * Parse and validate the worker environment.
 *
 * Defaults are deliberately conservative and are policy, not contract: an
 * institution can tune them with environment values, and the outbox lease still
 * bounds duplicate work if the process dies.
 */
export function parseNotificationWorkerConfig(
  env: NodeJS.ProcessEnv,
  runtime: NotificationWorkerRuntimeDefaults = {}
): NotificationWorkerConfig {
  const databaseUrl = readDatabaseUrl(env);
  const workerId = readWorkerId(env, runtime);

  const pollIntervalMs = readInteger(
    env,
    "NOTIFICATION_WORKER_POLL_MS",
    5_000,
    100,
    300_000
  );
  const batchLimit = readInteger(env, "NOTIFICATION_WORKER_BATCH", 50, 1, 200);
  const leaseMs = readInteger(
    env,
    "NOTIFICATION_WORKER_LEASE_MS",
    30_000,
    1_000,
    3_600_000
  );
  const maxAttempts = readInteger(
    env,
    "NOTIFICATION_WORKER_MAX_ATTEMPTS",
    5,
    1,
    20
  );
  const staleSendingMs = readInteger(
    env,
    "NOTIFICATION_WORKER_STALE_SENDING_MS",
    300_000,
    0,
    3_600_000
  );
  const retryBaseMs = readInteger(
    env,
    "NOTIFICATION_WORKER_RETRY_BASE_MS",
    1_000,
    100,
    600_000
  );
  const retryFactor = readInteger(
    env,
    "NOTIFICATION_WORKER_RETRY_FACTOR",
    2,
    1,
    10
  );
  const retryMaxMs = readInteger(
    env,
    "NOTIFICATION_WORKER_RETRY_MAX_MS",
    60_000,
    100,
    3_600_000
  );
  const dbPoolMax = readInteger(env, "NOTIFICATION_WORKER_DB_POOL_MAX", 4, 1, 20);
  const once = readBoolean(env, "NOTIFICATION_WORKER_ONCE", false);

  if (staleSendingMs < leaseMs) {
    throw new NotificationWorkerConfigError(
      "NOTIFICATION_WORKER_STALE_SENDING_MS must be at least NOTIFICATION_WORKER_LEASE_MS, otherwise a healthy in-flight send can be recovered and duplicated."
    );
  }
  if (retryMaxMs < retryBaseMs) {
    throw new NotificationWorkerConfigError(
      "NOTIFICATION_WORKER_RETRY_MAX_MS must be at least NOTIFICATION_WORKER_RETRY_BASE_MS."
    );
  }

  return {
    databaseUrl,
    workerId,
    pollIntervalMs,
    batchLimit,
    leaseMs,
    maxAttempts,
    staleSendingMs,
    retryBaseMs,
    retryFactor,
    retryMaxMs,
    dbPoolMax,
    once
  };
}
