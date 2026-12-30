// Apache Fineract reference CBA adapter (issue #6).
//
// The production adapter is gated by B03 deployed-version contract probes.
// This module provides the concrete CbaAdapter implementation with
// descriptor declaration, dependency health observation, and read-method
// implementations (customer.search, customer.read, account.list,
// savings.product.read, reference.read).

import { readFileSync } from "node:fs";

import type {
  CbaAdapter,
  CbaAdapterDescriptor,
  DependencyHealth
} from "@tovaryn/contracts";
import {
  createReadMethods,
  FineractAdapterError,
  ReadClientConfig,
  ReadMethods
} from "./read.js";
import { createWriteMethods, WriteMethods } from "./write.js";

export interface FineractConnection {
  baseUrl: string;
  tenantId: string;
  timeoutMs: number;
}

export function validateFineractConnection(config: FineractConnection): void {
  const url = new URL(config.baseUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid Fineract base URL");
  }
  if (!config.tenantId || /[\r\n]/.test(config.tenantId)) {
    throw new Error("Invalid Fineract tenant");
  }
  if (!Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 100 || config.timeoutMs > 30000) {
    throw new Error("Invalid timeout");
  }
}

export const FINERACT_ADAPTER_ID = "fineract";

export const FINERACT_DESCRIPTOR: CbaAdapterDescriptor = {
  adapterId: FINERACT_ADAPTER_ID,
  displayName: "Apache Fineract",
  capabilities: [
    { capability: "customer.search", contractVersion: "1.0" },
    { capability: "customer.read", contractVersion: "1.0" },
    { capability: "account.list", contractVersion: "1.0" },
    { capability: "phone.change", contractVersion: "1.0" },
    { capability: "client.create", contractVersion: "1.0" },
    { capability: "savings.application.create", contractVersion: "1.0" },
    { capability: "savings.product.read", contractVersion: "1.0" },
    { capability: "reference.read", contractVersion: "1.0" }
  ]
};

export interface FineractAdapterConfig {
  baseUrl?: string;
  tenantId?: string;
  timeoutMs?: number;
  authHeader?: string;
}

export interface FineractAdapterOptions extends FineractAdapterConfig {
  fetchImpl?: typeof fetch;
  clock?: () => string;
}

/**
 * Read a mounted secret (e.g. a Docker secret under /run/secrets). A trailing
 * newline from the file is dropped. A configured file that cannot be read or is
 * empty is a configuration error, reported by `health()`, rather than a silent
 * request without credentials. The value and its path are never logged.
 */
function readSecretFile(path: string): string {
  let value: string;
  try {
    value = readFileSync(path, "utf8").replace(/\r?\n$/, "");
  } catch {
    throw new Error("Fineract auth header file is unreadable");
  }
  if (value === "") throw new Error("Fineract auth header file is empty");
  return value;
}

/**
 * Spring actuator health lives at the application root, not under the REST
 * base: for `https://host/fineract-provider/api/v1/` it is
 * `https://host/fineract-provider/actuator/health`. Observed on the deployed
 * reference image (issue #133): the root path answers 200; the same path
 * under /api/v1 answers 401, which made health report `down` forever.
 */
export function fineractHealthUrl(baseUrl: string): URL {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const root = base.replace(/api\/v1\/$/, "");
  return new URL("actuator/health", root);
}

export function resolveFineractConfig(
  options: FineractAdapterOptions = {},
  env: NodeJS.ProcessEnv = process.env
): {
  configured: boolean;
  connection?: FineractConnection & { authHeader?: string };
  error?: string;
} {
  const baseUrl = options.baseUrl ?? env.FINERACT_BASE_URL;
  const tenantId = options.tenantId ?? env.FINERACT_TENANT;
  const timeoutMsRaw = options.timeoutMs ?? (env.FINERACT_TIMEOUT_MS ? Number(env.FINERACT_TIMEOUT_MS) : 10000);
  let authHeader = options.authHeader ?? env.FINERACT_AUTH_HEADER;

  if (!baseUrl && !tenantId) {
    return { configured: false };
  }

  try {
    if (!baseUrl) throw new Error("Missing Fineract base URL");
    if (!tenantId) throw new Error("Missing Fineract tenant");
    const connection: FineractConnection = {
      baseUrl,
      tenantId,
      timeoutMs: timeoutMsRaw
    };
    validateFineractConnection(connection);
    if (authHeader === undefined && env.FINERACT_AUTH_HEADER_FILE) {
      authHeader = readSecretFile(env.FINERACT_AUTH_HEADER_FILE);
    }
    if (authHeader && /[\r\n]/.test(authHeader)) {
      throw new Error("Invalid Fineract auth header");
    }
    return { configured: true, connection: { ...connection, authHeader } };
  } catch (err) {
    return { configured: true, error: err instanceof Error ? err.message : "Invalid configuration" };
  }
}

export function createAdapter(
  options: FineractAdapterOptions = {},
  env: NodeJS.ProcessEnv = process.env
): CbaAdapter {
  const fetchImpl = options.fetchImpl ?? fetch;
  const clock = options.clock ?? (() => new Date().toISOString());
  const resolved = resolveFineractConfig(options, env);

  let readMethods: ReadMethods | undefined;
  let writeMethods: WriteMethods | undefined;
  if (resolved.configured && resolved.connection) {
    readMethods = createReadMethods(
      {
        baseUrl: resolved.connection.baseUrl,
        tenantId: resolved.connection.tenantId,
        authHeader: resolved.connection.authHeader,
        timeoutMs: resolved.connection.timeoutMs
      },
      fetchImpl
    );
    writeMethods = createWriteMethods(
      {
        baseUrl: resolved.connection.baseUrl,
        tenantId: resolved.connection.tenantId,
        authHeader: resolved.connection.authHeader,
        timeoutMs: resolved.connection.timeoutMs
      },
      fetchImpl
    );
  }

  return {
    descriptor: FINERACT_DESCRIPTOR,
    async health(): Promise<DependencyHealth> {
      const checkedAt = clock();
      if (!resolved.configured) {
        return { status: "unconfigured", checkedAt };
      }
      if (resolved.error || !resolved.connection) {
        return { status: "down", checkedAt };
      }

      const { baseUrl, tenantId, timeoutMs, authHeader } = resolved.connection;
      try {
        const healthUrl = fineractHealthUrl(baseUrl);
        const headers: Record<string, string> = {
          "Fineract-Platform-TenantId": tenantId,
          Accept: "application/json"
        };
        if (authHeader) {
          headers.Authorization = authHeader;
        }

        const res = await fetchImpl(healthUrl, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "error"
        });

        await res.body?.cancel();

        if (res.ok) {
          return { status: "up", checkedAt };
        }
        return { status: "down", checkedAt };
      } catch {
        return { status: "down", checkedAt };
      }
    },
    async searchCustomers(params) {
      if (!readMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return readMethods.searchCustomers(params);
    },
    async readCustomer(params) {
      if (!readMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return readMethods.readCustomer(params);
    },
    async listAccounts(params) {
      if (!readMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return readMethods.listAccounts(params);
    },
    async listSavingsProducts(params) {
      if (!readMethods) {
        throw new FineractAdapterError("CBA adapter is not configured.", "transport_error");
      }
      return readMethods.listSavingsProducts(params);
    },
    async readSavingsProduct(params) {
      if (!readMethods) {
        throw new FineractAdapterError("CBA adapter is not configured.", "transport_error");
      }
      return readMethods.readSavingsProduct(params);
    },
    async checkSavingsEligibility(params) {
      if (!readMethods) {
        throw new FineractAdapterError("CBA adapter is not configured.", "transport_error");
      }
      return readMethods.checkSavingsEligibility(params);
    },
    async listOffices(params) {
      if (!readMethods) {
        throw new FineractAdapterError("CBA adapter is not configured.", "transport_error");
      }
      return readMethods.listOffices(params);
    },
    async listLegalForms(params) {
      if (!readMethods) {
        throw new FineractAdapterError("CBA adapter is not configured.", "transport_error");
      }
      return readMethods.listLegalForms(params);
    },
    async changePhone(params) {
      if (!writeMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return writeMethods.changePhone(params);
    },
    async createClient(params) {
      if (!writeMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return writeMethods.createClient(params);
    },
    async createSavingsApplication(params) {
      if (!writeMethods) {
        throw new FineractAdapterError(
          "CBA adapter is not configured.",
          "transport_error"
        );
      }
      return writeMethods.createSavingsApplication(params);
    }
  };
}

export { createReadMethods, FineractAdapterError };
export type { ReadClientConfig, ReadMethods };
