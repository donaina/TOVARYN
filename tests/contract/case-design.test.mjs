// Keeps the proposed case event in step with the code it will describe.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CASE_STATUSES } from "../../apps/api/src/domain/case.ts";
import { EVENT_TYPE_PATTERN } from "../../apps/api/src/domain/outbox.ts";

const event = JSON.parse(readFileSync(new URL("../../schemas/events/case-status.v0.1.schema.json", import.meta.url), "utf8"));

test("the case event can be published, and carries the ID, kind and states only", () => {
  assert.match(event.properties.event_type.const, EVENT_TYPE_PATTERN);
  const data = event.properties.data.properties;
  assert.deepEqual(Object.keys(data), ["case_id", "kind", "from_status", "to_status"]);
  assert.deepEqual(data.to_status.enum, [...CASE_STATUSES]);
  assert.deepEqual(data.from_status.enum, [...CASE_STATUSES, null]);
});
