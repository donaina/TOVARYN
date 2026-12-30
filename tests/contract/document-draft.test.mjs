// Document management is built one step at a time. Built operations live in the
// main contract, the rest in a draft; this keeps both in step with the build pack.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DOCUMENT_MAX_BYTES, DOCUMENT_MEDIA_TYPES, CHECK_STATES, CONTENT_STATES, LINKED_TYPES } from "../../apps/api/src/domain/document.ts";
import { EVENT_TYPE_PATTERN } from "../../apps/api/src/domain/outbox.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const spec = JSON.parse(read("schemas/openapi/document-management-r1.openapi.json"));
const event = JSON.parse(read("schemas/events/document-version-state.v0.1.schema.json"));
const main = JSON.parse(read("schemas/openapi/mvp-read-and-status.openapi.json"));
const pack = read("docs/11-Build-Packs/document-management/r1/integrations.md");
const operationsOf = (contract) => Object.entries(contract.paths).flatMap(([path, item]) =>
  Object.entries(item).map(([method, op]) => ({ path, method, op })));
const draft = operationsOf(spec);
const built = operationsOf(main).filter(({ op }) => op.tags.includes("Documents"));

test("every reference in the draft resolves", () => {
  const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"#\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 0);
  for (const ref of refs) {
    assert.ok(ref.split("/").reduce((node, key) => node?.[key], spec), `unresolved ${ref}`);
  }
});

test("the build pack lists exactly the built and drafted operations, each in one contract", () => {
  const listed = [...pack.matchAll(/^\| `(\w+)` \| (?:GET|POST|PUT) /gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), [...draft, ...built].map(({ op }) => op.operationId).sort());
  for (const { path, method } of draft) assert.equal(main.paths[path]?.[method], undefined, `${method} ${path}`);
});

test("every operation can deny, every JSON write needs an idempotency key, and none deletes", () => {
  assert.ok(spec.security.length > 0);
  for (const { method, op } of [...draft, ...built]) {
    assert.notEqual(method, "delete");
    for (const status of ["401", "403", "404"]) assert.ok(op.responses[status], `${op.operationId} ${status}`);
    assert.equal(op.parameters.some((p) => p.name === "Idempotency-Key"), method === "post", op.operationId);
  }
});

test("a schema in both contracts says the same thing", () => {
  for (const [name, schema] of Object.entries(spec.components.schemas)) {
    if (main.components.schemas[name] === undefined) continue;
    const properties = { ...schema.properties };
    delete properties.same_file_as; // Added when duplicates are reported (W4.3).
    const comparable = schema.properties === undefined ? schema : { ...schema, properties };
    assert.deepEqual(comparable, main.components.schemas[name], name);
  }
});

test("the contract and the code agree on states, kinds and size", () => {
  const { ContentState, CheckState, LinkedType } = main.components.schemas;
  assert.deepEqual(ContentState.enum, [...CONTENT_STATES]);
  assert.deepEqual(CheckState.enum, [...CHECK_STATES]);
  assert.deepEqual(LinkedType.enum, [...LINKED_TYPES]);
  const { content } = built.find(({ op }) => op.operationId === "putDocumentContent").op.requestBody;
  assert.deepEqual(Object.keys(content), [...DOCUMENT_MEDIA_TYPES]);
  for (const { schema } of Object.values(content)) assert.equal(schema.maxLength, DOCUMENT_MAX_BYTES);
});

test("the event can be published, and carries states and IDs only", () => {
  assert.match(event.properties.event_type.const, EVENT_TYPE_PATTERN);
  const data = event.properties.data.properties;
  assert.deepEqual(data.content_state.enum, [...CONTENT_STATES]);
  assert.deepEqual(Object.keys(data), ["document_id", "document_version_id", "content_state", "check_state"]);
});
