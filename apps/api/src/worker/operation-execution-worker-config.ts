// Operation execution worker configuration (issue #126).
//
// Read once at start and validated before a pool or adapter is created. The
// worker executes CBA writes, so a half-valid configuration must refuse to
// start rather than run with a guessed tenant or adapter.

import { hostname } from "node:os";

import { parseOperationResolutionWorkerDatabaseUrl } from "./operation-resolution-worker-config.js";

export interface OperationExecutionWorkerConfig {
  databaseUrl: string;
  /** The single TOVARYN tenant whose operations this process executes. */
  tenantId: string;
  /** CBA adapter id. The adapter package reads its own settings. */
  adapterId: string;
  workerId: string;
  pollIntervalMs: number;
  batchLimit: number;
  leaseMs: number;
  once: boolean;
}

export class OperationExecutionWorkerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperationExecutionWorkerConfigError";
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORKER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const ADAPTER_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

function readInteger(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new OperationExecutionWorkerConfigError(`${name} must be an integer between ${min} and ${max}.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new OperationExecutionWorkerConfigError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function readBoolean(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new OperationExecutionWorkerConfigError(`${name} must be true or false.`);
}

export function parseOperationExecutionWorkerConfig(
  env: NodeJS.ProcessEnv,
  runtime: { hostname?: string; pid?: number } = {}
): OperationExecutionWorkerConfig {
  let databaseUrl: string;
  try {
    databaseUrl = parseOperationResolutionWorkerDatabaseUrl(env);
  } catch (error) {
    throw new OperationExecutionWorkerConfigError((error as Error).message);
  }

  const tenantId = env.OPERATION_EXECUTION_TENANT_ID?.trim() ?? "";
  if (!UUID_PATTERN.test(tenantId)) {
    throw new OperationExecutionWorkerConfigError("OPERATION_EXECUTION_TENANT_ID must be a tenant UUID.");
  }

  const adapterId = env.CBA_ADAPTER?.trim() ?? "";
  if (!ADAPTER_ID_PATTERN.test(adapterId)) {
    throw new OperationExecutionWorkerConfigError("CBA_ADAPTER is required and must be an adapter id.");
  }

  const rawWorkerId = env.OPERATION_EXECUTION_WORKER_ID;
  let workerId: string;
  if (rawWorkerId === undefined || rawWorkerId.trim() === "") {
    const host = (runtime.hostname ?? hostname()).replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 64);
    workerId = `operation-execution-${host}-${runtime.pid ?? process.pid}`;
  } else if (WORKER_ID_PATTERN.test(rawWorkerId)) {
    workerId = rawWorkerId;
  } else {
    throw new OperationExecutionWorkerConfigError(
      "OPERATION_EXECUTION_WORKER_ID must be 1-128 safe characters ([A-Za-z0-9_.:-], starting with an alphanumeric)."
    );
  }

  return {
    databaseUrl,
    tenantId,
    adapterId,
    workerId,
    pollIntervalMs: readInteger(env, "OPERATION_EXECUTION_WORKER_POLL_MS", 5_000, 100, 300_000),
    batchLimit: readInteger(env, "OPERATION_EXECUTION_WORKER_BATCH", 10, 1, 100),
    // The reference adapter makes up to three sequential calls per write, each
    // bounded by its own request timeout (10 s default). The lease must exceed the
    // worst case, or a slow success is recorded as UNKNOWN by recovery.
    leaseMs: readInteger(env, "OPERATION_EXECUTION_LEASE_MS", 300_000, 60_000, 3_600_000),
    once: readBoolean(env, "OPERATION_EXECUTION_WORKER_ONCE", false)
  };
}
