// Keeps the documents contract, the code and the build pack saying the same thing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DOCUMENT_MAX_BYTES, DOCUMENT_MEDIA_TYPES, CHECK_STATES, CONTENT_STATES, LINKED_TYPES } from "../../apps/api/src/domain/document.ts";
import { EVENT_TYPE_PATTERN } from "../../apps/api/src/domain/outbox.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const event = JSON.parse(read("schemas/events/document-version-state.v0.1.schema.json"));
const main = JSON.parse(read("schemas/openapi/mvp-read-and-status.openapi.json"));
const pack = read("docs/11-Build-Packs/document-management/r1/integrations.md");
const built = Object.entries(main.paths).flatMap(([path, item]) =>
  Object.entries(item).map(([method, op]) => ({ path, method, op }))).filter(({ op }) => op.tags.includes("Documents"));

test("the build pack lists exactly the built operations", () => {
  const listed = [...pack.matchAll(/^\| `(\w+)` \| (?:GET|POST|PUT) /gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), built.map(({ op }) => op.operationId).sort());
});

test("every operation can deny, every JSON write needs an idempotency key, and none deletes", () => {
  assert.ok(main.security.length > 0);
  for (const { method, op } of built) {
    assert.notEqual(method, "delete");
    for (const status of ["401", "403", "404"]) assert.ok(op.responses[status], `${op.operationId} ${status}`);
    assert.equal(op.parameters.some((p) => p.name === "Idempotency-Key"), method === "post", op.operationId);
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
