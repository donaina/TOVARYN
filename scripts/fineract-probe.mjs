#!/usr/bin/env node
// Read-only deployed-version probe. Never prints authorization or response bodies.
import { pathToFileURL } from "node:url";

export function probeConfig(env = process.env) {
  const base = new URL(env.FINERACT_BASE_URL ?? "");
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("Invalid FINERACT_BASE_URL");
  if (base.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("Remote Fineract probes require HTTPS");
  const tenant = env.FINERACT_TENANT;
  const clientId = env.FINERACT_CLIENT_ID;
  if (!tenant || /[\r\n]/.test(tenant)) throw new Error("Missing or invalid FINERACT_TENANT");
  if (!clientId || !/^[0-9]+$/.test(clientId)) throw new Error("FINERACT_CLIENT_ID must be a synthetic numeric client ID");
  const authorization = env.FINERACT_AUTH_HEADER;
  if (!authorization || /[\r\n]/.test(authorization)) throw new Error("Missing or invalid FINERACT_AUTH_HEADER");
  return { base, tenant, clientId, authorization };
}
export function probePaths(clientId) {
  if (!/^[0-9]+$/.test(clientId)) throw new Error("Invalid synthetic client ID");
  return [["client", `clients/${clientId}`], ["client-accounts", `clients/${clientId}/accounts`], ["savings-products", "savingsproducts"]];
}
export async function runProbe(config, fetchImpl = fetch) {
  const results = [];
  for (const [name, path] of probePaths(config.clientId)) {
    const url = new URL(path, config.base.href.endsWith("/") ? config.base : new URL(`${config.base.href}/`));
    const started = performance.now();
    try {
      const response = await fetchImpl(url, { method: "GET", headers: { "Fineract-Platform-TenantId": config.tenant, Authorization: config.authorization, Accept: "application/json" }, signal: AbortSignal.timeout(10000), redirect: "error" });
      results.push({ name, status: response.status, ok: response.ok, durationMs: Math.round(performance.now() - started) });
      await response.body?.cancel();
    } catch (error) {
      results.push({ name, status: "transport-error", ok: false, errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return results;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const results = await runProbe(probeConfig());
    process.stdout.write(JSON.stringify({ probe: "fineract-read-only", results }, null, 2) + "\n");
    if (results.some(result => !result.ok)) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`Probe setup failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 2;
  }
}
