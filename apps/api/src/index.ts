import { loadCbaAdapter } from "@tovaryn/contracts";
import { createApp } from "./app.js";
import { createDevVerifier } from "./auth/dev-verifier.js";

const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

const adapterId = process.env.CBA_ADAPTER;
const cbaAdapter = adapterId ? await loadCbaAdapter(adapterId) : undefined;

const app = createApp({
  cbaAdapter,
  customers: cbaAdapter !== undefined
    ? { verifier: createDevVerifier(), cbaAdapter }
    : undefined,
});
app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`TOVARYN API foundation listening on 127.0.0.1:${port}\n`);
});
