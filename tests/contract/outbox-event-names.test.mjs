// Every outbox event name declared in the API source must pass the §4 rule
// that enqueueEvent enforces at runtime (issue #128).
//
// B17 shipped `operation.enquired` / `operation.resolved`, which enqueueEvent
// refuses, so enquire and resolve threw on every real database. The route
// tests used fake services and never reached enqueueEvent. This scan fails at
// `npm test` time instead, without a database.

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AUDIT_EVENT_TYPES } from "../../apps/api/src/domain/audit.ts";
import { EVENT_TYPE_PATTERN } from "../../apps/api/src/domain/outbox.ts";

const SRC = fileURLToPath(new URL("../../apps/api/src/", import.meta.url));

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith(".ts") ? [full] : [];
  });
}

/**
 * Event names appear as `eventType: "..."` literals, as `*_EVENT_TYPE = "..."`
 * constants, or as the values of `EVENT_TYPE` / `OUTCOME_EVENT` maps.
 */
function declaredEventNames(source) {
  const names = [];
  for (const match of source.matchAll(/eventType:\s*"([^"]+)"/g)) names.push(match[1]);
  for (const match of source.matchAll(/_EVENT_TYPE\s*=\s*"([^"]+)"/g)) names.push(match[1]);
  for (const block of source.matchAll(/const (?:EVENT_TYPE|OUTCOME_EVENT)\b[^=]*=\s*\{([^}]*)\}/g)) {
    for (const value of block[1].matchAll(/:\s*"([^"]+)"/g)) names.push(value[1]);
  }
  return names;
}

test("every outbox event name in apps/api/src passes the §4 naming rule", () => {
  const found = [];
  for (const file of sourceFiles(SRC)) {
    for (const name of declaredEventNames(readFileSync(file, "utf8"))) {
      // Audit events also have an `eventType` field, holding a category from
      // a closed vocabulary; those are not outbox names.
      if (AUDIT_EVENT_TYPES.includes(name)) continue;
      found.push({ file: path.relative(SRC, file), name });
    }
  }

  // Guard the scan itself: it must see the known declarations.
  const names = new Set(found.map((entry) => entry.name));
  for (const expected of [
    "workflow.instance.created",
    "operation.resolution.alerted",
    "operation.resolution.resolved",
    "operation.execution.succeeded"
  ]) {
    assert.ok(names.has(expected), `scan did not find ${expected}`);
  }

  const invalid = found.filter((entry) => !EVENT_TYPE_PATTERN.test(entry.name));
  assert.deepEqual(invalid, []);
});
