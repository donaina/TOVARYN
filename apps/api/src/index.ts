import { loadCbaAdapter } from "@tovaryn/contracts";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { createDevVerifier } from "./auth/dev-verifier.js";
import { createOperationResolutionService } from "./persistence/operation-resolution-service.js";
import { createRequestCommandService } from "./persistence/request-command-service.js";

const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

const adapterId = process.env.CBA_ADAPTER;
const cbaAdapter = adapterId ? await loadCbaAdapter(adapterId) : undefined;

// The pool is only created when a database is configured, so the API stays
// startable without one. It backs the operation resolution and request command
// services, both of which need durable persistence.
let pool: Pool | undefined;
if (process.env.DATABASE_URL) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    application_name: "tovaryn-api"
  });
}

const app = createApp({
  cbaAdapter,
  customers: cbaAdapter !== undefined
    ? { verifier: createDevVerifier(), cbaAdapter }
    : undefined,
  operationResolution: pool
    ? { verifier: createDevVerifier(), service: createOperationResolutionService(pool) }
    : undefined,
  onboardingCommands: pool
    ? { verifier: createDevVerifier(), service: createRequestCommandService(pool) }
    : undefined
});
app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`TOVARYN API foundation listening on 127.0.0.1:${port}\n`);
});
