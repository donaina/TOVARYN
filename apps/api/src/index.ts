import { loadCbaAdapter } from "@tovaryn/contracts";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { createDevVerifier } from "./auth/dev-verifier.js";
import { createOperationResolutionService } from "./persistence/operation-resolution-service.js";

const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

const adapterId = process.env.CBA_ADAPTER;
const cbaAdapter = adapterId ? await loadCbaAdapter(adapterId) : undefined;

// The operation resolution routes need a database-backed service. Without a
// DATABASE_URL they cannot authorize or persist, so they stay unmounted — the
// same honest default as the audit, case and customer routes. The pool is only
// created when a database is configured, so the API stays startable without one.
let operationResolution;
if (process.env.DATABASE_URL) {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    application_name: "tovaryn-api"
  });
  operationResolution = {
    verifier: createDevVerifier(),
    service: createOperationResolutionService(pool)
  };
}

const app = createApp({
  cbaAdapter,
  customers: cbaAdapter !== undefined
    ? { verifier: createDevVerifier(), cbaAdapter }
    : undefined,
  operationResolution
});
app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`TOVARYN API foundation listening on 127.0.0.1:${port}\n`);
});
