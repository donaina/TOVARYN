import test from "node:test";
import assert from "node:assert/strict";

import { createLogger, redact } from "../../apps/api/src/http/logging.ts";

test("sensitive keys are redacted recursively", () => {
  assert.deepEqual(
    redact({
      correlation_id: "corr_1",
      authorization: "Bearer supersecret",
      customer: { phone: "+2348000000000", email: "a@b.example", note: "ok" }
    }),
    {
      correlation_id: "corr_1",
      authorization: "[redacted]",
      customer: { phone: "[redacted]", email: "[redacted]", note: "ok" }
    }
  );
});

test("logger writes one JSON object per line with redaction applied", () => {
  const lines = [];
  const logger = createLogger((line) => lines.push(line));
  logger.info("http_request", { correlation_id: "corr_1", token: "abc" });

  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.level, "info");
  assert.equal(record.event, "http_request");
  assert.equal(record.correlation_id, "corr_1");
  assert.equal(record.token, "[redacted]");
  assert.equal(typeof record.ts, "string");
});
