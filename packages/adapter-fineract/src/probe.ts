// Read-only deployed-version probe for the first reference CBA adapter.
//
// Every vendor-specific value lives here: environment names, headers, paths and
// response handling. The neutral runner only asks this module for a probe and
// prints the metadata-only results.

const REQUEST_TIMEOUT_MS = 10_000;

// Structurally compatible with the neutral CbaAdapterProbe/CbaProbeResult
// contracts. Kept local so `npm run typecheck` does not depend on a prior
// contracts build in a fresh checkout.
export interface FineractProbeResult {
  name: string;
  status: number | "transport-error";
  ok: boolean;
  durationMs?: number;
  errorType?: string;
}

export interface FineractProbe {
  readonly adapterId: string;
  run(): Promise<FineractProbeResult[]>;
}

export interface FineractProbeConfig {
  base: URL;
  tenant: string;
  clientId: string;
  authorization: string;
}

export function probeConfig(env: NodeJS.ProcessEnv = process.env): FineractProbeConfig {
  const base = new URL(env.FINERACT_BASE_URL ?? "");
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid FINERACT_BASE_URL");
  }
  if (base.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
    throw new Error("Remote Fineract probes require HTTPS");
  }
  const tenant = env.FINERACT_TENANT;
  const clientId = env.FINERACT_CLIENT_ID;
  if (!tenant || /[\r\n]/.test(tenant)) throw new Error("Missing or invalid FINERACT_TENANT");
  if (!clientId || !/^[0-9]+$/.test(clientId)) {
    throw new Error("FINERACT_CLIENT_ID must be a synthetic numeric client ID");
  }
  const authorization = env.FINERACT_AUTH_HEADER;
  if (!authorization || /[\r\n]/.test(authorization)) {
    throw new Error("Missing or invalid FINERACT_AUTH_HEADER");
  }
  return { base, tenant, clientId, authorization };
}

export function probePaths(clientId: string): Array<[string, string]> {
  if (!/^[0-9]+$/.test(clientId)) throw new Error("Invalid synthetic client ID");
  return [
    ["client", `clients/${clientId}`],
    ["client-accounts", `clients/${clientId}/accounts`],
    ["savings-products", "savingsproducts"]
  ];
}

export async function runFineractProbe(
  config: FineractProbeConfig,
  fetchImpl: typeof fetch = fetch
): Promise<FineractProbeResult[]> {
  const results: FineractProbeResult[] = [];
  for (const [name, path] of probePaths(config.clientId)) {
    const url = new URL(path, config.base.href.endsWith("/") ? config.base : new URL(`${config.base.href}/`));
    const started = performance.now();
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: {
          "Fineract-Platform-TenantId": config.tenant,
          Authorization: config.authorization,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "error"
      });
      results.push({
        name,
        status: response.status,
        ok: response.ok,
        durationMs: Math.round(performance.now() - started)
      });
      await response.body?.cancel();
    } catch (error) {
      results.push({
        name,
        status: "transport-error",
        ok: false,
        errorType: error instanceof Error ? error.name : "UnknownError"
      });
    }
  }
  return results;
}

export function createProbe(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): FineractProbe {
  return {
    adapterId: "fineract",
    async run() {
      return runFineractProbe(probeConfig(env), fetchImpl);
    }
  };
}
