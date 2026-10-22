#!/usr/bin/env node
// Deprecated compatibility alias.
//
// The implementation lives in `packages/adapter-fineract/src/probe.ts` and is
// loaded by the neutral runner. Use:
//
//     npm run probe:cba -- --adapter=fineract

import { main } from "./cba-probe.mjs";

try {
  await main(["--adapter=fineract"]);
} catch (error) {
  process.stderr.write(`Probe setup failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
  process.exitCode = 2;
}
