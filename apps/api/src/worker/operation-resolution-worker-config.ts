// Operation resolution worker configuration (ticket B17).
//
// All values are read once at process start and validated before a pool is
// created. A worker that starts with a half-valid policy is worse than one
// that refuses to start.
//
// DATABASE_URL is required; without a database the worker cannot query the
// unresolved-operations index or record alert events, so it must not start.

import { hostname } from "node:os";

export interface OperationResolutionWorkerConfig {
  databaseUrl: string;
  workerId: string;
  pollIntervalMs: number;
  batchLimit: number;
  /** Run one batch and exit. Useful for a controlled smoke test, not for service. */
  once: boolean;
}

export interface OperationResolutionWorkerRuntimeDefaults {
  hostname?: string;
  pid?: number;
}

export class OperationResolutionWorkerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperationResolutionWorkerConfigError";
  }
}

const WORKER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

function defaultWorkerId(runtime: OperationResolutionWorkerRuntimeDefaults): string {
  const host = (runtime.hostname ?? hostname()).replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 64);
  const pid = runtime.pid ?? process.pid;
  return `operation-resolution-${host}-${pid}`;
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
    throw new OperationResolutionWorkerConfigError(`${name} must not be empty.`);
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new OperationResolutionWorkerConfigError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new OperationResolutionWorkerConfigError(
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
  throw new OperationResolutionWorkerConfigError(`${name} must be true or false.`);
}

export function parseOperationResolutionWorkerDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const raw = env.DATABASE_URL;
  if (raw === undefined || raw.trim() === "") {
    throw new OperationResolutionWorkerConfigError("DATABASE_URL is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new OperationResolutionWorkerConfigError(
      "DATABASE_URL must be a valid postgres:// or postgresql:// URL."
    );
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new OperationResolutionWorkerConfigError(
      "DATABASE_URL must use the postgres:// or postgresql:// scheme."
    );
  }
  return raw;
}

function readWorkerId(env: NodeJS.ProcessEnv, runtime: OperationResolutionWorkerRuntimeDefaults): string {
  const raw = env.OPERATION_RESOLUTION_WORKER_ID;
  if (raw === undefined || raw.trim() === "") return defaultWorkerId(runtime);
  if (!WORKER_ID_PATTERN.test(raw)) {
    throw new OperationResolutionWorkerConfigError(
      "OPERATION_RESOLUTION_WORKER_ID must be 1-128 safe characters ([A-Za-z0-9_.:-], starting with an alphanumeric)."
    );
  }
  return raw;
}

export function parseOperationResolutionWorkerConfig(
  env: NodeJS.ProcessEnv,
  runtime: OperationResolutionWorkerRuntimeDefaults = {}
): OperationResolutionWorkerConfig {
  const databaseUrl = parseOperationResolutionWorkerDatabaseUrl(env);
  const workerId = readWorkerId(env, runtime);

  const pollIntervalMs = readInteger(
    env,
    "OPERATION_RESOLUTION_WORKER_POLL_MS",
    10_000,
    100,
    300_000
  );
  const batchLimit = readInteger(env, "OPERATION_RESOLUTION_WORKER_BATCH", 50, 1, 200);
  const once = readBoolean(env, "OPERATION_RESOLUTION_WORKER_ONCE", false);

  return {
    databaseUrl,
    workerId,
    pollIntervalMs,
    batchLimit,
    once
  };
}
