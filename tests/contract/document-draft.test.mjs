// The document management draft contract is not implemented. This keeps it
// valid and in step with its build pack until each operation is built.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const spec = JSON.parse(read("schemas/openapi/document-management-r1.openapi.json"));
const event = JSON.parse(read("schemas/events/document-version-state.v0.1.schema.json"));
const main = JSON.parse(read("schemas/openapi/mvp-read-and-status.openapi.json"));
const pack = read("docs/11-Build-Packs/document-management/r1/integrations.md");
const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item).map(([method, op]) => ({ path, method, op })));

test("every reference in the draft resolves", () => {
  const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"#\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 0);
  for (const ref of refs) {
    assert.ok(ref.split("/").reduce((node, key) => node?.[key], spec), `unresolved ${ref}`);
  }
});

test("the build pack lists exactly the draft's operations", () => {
  const listed = [...pack.matchAll(/^\| `(\w+)` \| (?:GET|POST|PUT) /gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), operations.map(({ op }) => op.operationId).sort());
});

test("every operation can deny, and every JSON write needs an idempotency key", () => {
  assert.ok(spec.security.length > 0);
  for (const { method, op } of operations) {
    for (const status of ["401", "403", "404"]) assert.ok(op.responses[status], `${op.operationId} ${status}`);
    const names = op.parameters.map((p) => p.name);
    for (const p of op.parameters.filter((x) => x.in === "path")) assert.equal(p.required, true);
    assert.equal(names.includes("Idempotency-Key"), method === "post", op.operationId);
  }
});

test("the draft offers no deletion and is not claimed by the main contract", () => {
  assert.equal(operations.some(({ method }) => method === "delete"), false);
  for (const path of Object.keys(spec.paths)) assert.equal(main.paths[path], undefined, path);
});

test("the event carries states and IDs only", () => {
  assert.deepEqual(event.properties.content_state.enum, spec.components.schemas.ContentState.enum);
  assert.deepEqual(event.properties.check_state.enum, spec.components.schemas.CheckState.enum);
  for (const name of ["title", "original_name", "sha256", "customer_id"]) assert.equal(name in event.properties, false);
});
