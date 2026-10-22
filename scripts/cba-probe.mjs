#!/usr/bin/env node
// Neutral read-only CBA probe runner.
//
// Adapter packages own configuration names, endpoints and response handling.
// This runner only resolves `@tovaryn/adapter-<id>/probe`, asks it for a probe,
// and prints metadata-only results. It must never print credentials or bodies.

import { pathToFileURL } from "node:url";

const ADAPTER_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const RESULT_KEYS = new Set(["name", "status", "ok", "durationMs", "errorType"]);

export function parseProbeArgs(argv = process.argv.slice(2)) {
  const adapterArgs = argv.filter((arg) => arg.startsWith("--adapter="));
  if (adapterArgs.length !== 1) {
    throw new Error("Usage: npm run probe:cba -- --adapter=<id>");
  }
  const adapterId = adapterArgs[0].slice("--adapter=".length);
  if (!ADAPTER_ID_PATTERN.test(adapterId)) {
    throw new Error("Invalid adapter id; use 2-64 lowercase letters, digits or hyphens.");
  }
  return { adapterId };
}

export function validateAdapterProbe(probe, expectedAdapterId) {
  if (!probe || typeof probe !== "object" || typeof probe.run !== "function") {
    throw new Error("Adapter probe must expose a run() function.");
  }
  if (probe.adapterId !== expectedAdapterId) {
    throw new Error(
      `Adapter probe id ${JSON.stringify(probe.adapterId)} does not match --adapter=${expectedAdapterId}.`
    );
  }
}

export function validateProbeResults(results) {
  if (!Array.isArray(results)) throw new Error("Adapter probe results must be an array.");
  for (const result of results) {
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Each probe result must be an object.");
    }
    for (const key of Object.keys(result)) {
      if (!RESULT_KEYS.has(key)) {
        throw new Error(`Probe result contains a forbidden field: ${key}.`);
      }
    }
    if (typeof result.name !== "string" || result.name.trim() === "") {
      throw new Error("Probe result name must not be blank.");
    }
    if (
      !(typeof result.status === "number" && Number.isSafeInteger(result.status) && result.status >= 100 && result.status <= 599) &&
      result.status !== "transport-error"
    ) {
      throw new Error(`Probe result ${result.name} has an invalid status.`);
    }
    if (typeof result.ok !== "boolean") {
      throw new Error(`Probe result ${result.name} must declare ok as a boolean.`);
    }
    if (
      result.durationMs !== undefined &&
      (!Number.isSafeInteger(result.durationMs) || result.durationMs < 0)
    ) {
      throw new Error(`Probe result ${result.name} has an invalid durationMs.`);
    }
    if (
      result.errorType !== undefined &&
      (typeof result.errorType !== "string" || result.errorType.trim() === "")
    ) {
      throw new Error(`Probe result ${result.name} has an invalid errorType.`);
    }
  }
}

export async function loadAdapterProbe(adapterId, options = {}) {
  if (!ADAPTER_ID_PATTERN.test(adapterId)) {
    throw new Error("Invalid adapter id; use 2-64 lowercase letters, digits or hyphens.");
  }
  const importModule = options.importModule ?? ((specifier) => import(specifier));
  const env = options.env ?? process.env;
  const specifier = `@tovaryn/adapter-${adapterId}/probe`;

  let adapterModule;
  try {
    adapterModule = await importModule(specifier);
  } catch (error) {
    throw new Error(`Cannot load ${specifier}; check the adapter package and run npm run build first.`, {
      cause: error
    });
  }
  if (typeof adapterModule.createProbe !== "function") {
    throw new Error(`${specifier} must export createProbe().`);
  }

  const probe = adapterModule.createProbe(env);
  validateAdapterProbe(probe, adapterId);
  return probe;
}

export async function runProbe(adapterId, options = {}) {
  const probe = await loadAdapterProbe(adapterId, options);
  const results = await probe.run();
  validateProbeResults(results);
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const { adapterId } = parseProbeArgs(argv);
  const results = await runProbe(adapterId);
  process.stdout.write(JSON.stringify({ probe: "cba-read-only", adapter: adapterId, results }, null, 2) + "\n");
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`Probe setup failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 2;
  }
}
