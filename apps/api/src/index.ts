import { loadCbaAdapter } from "@tovaryn/contracts";
import { createS3DocumentStore } from "@tovaryn/document-store-s3";
import { Pool } from "pg";

import { createApp } from "./app.js";
import { AuthConfigError, verifierFromEnv } from "./auth/verifier-from-env.js";
import { buildAppOptions, listenHost } from "./bootstrap.js";
import { DocumentsConfigError, documentsFromEnv } from "./documents-config.js";

const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

let selected;
let documents;
try {
  selected = verifierFromEnv(process.env);
  documents = documentsFromEnv(process.env, createS3DocumentStore);
} catch (error) {
  if (error instanceof AuthConfigError || error instanceof DocumentsConfigError) {
    process.stderr.write(`TOVARYN API refused to start: ${error.message}\n`);
    process.exit(1);
  }
  throw error;
}

const host = listenHost(process.env);
const adapterId = process.env.CBA_ADAPTER;
const cbaAdapter = adapterId ? await loadCbaAdapter(adapterId) : undefined;

// The pool is only created when a database is configured, so the API stays
// startable without one; persistence-backed routes are then unmounted.
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, application_name: "tovaryn-api" })
  : undefined;

const app = createApp(buildAppOptions({ verifier: selected.verifier, pool, cbaAdapter, documents }));
app.listen(port, host, () => {
  process.stdout.write(`TOVARYN API listening on ${host}:${port} (auth: ${selected.description})\n`);
});
