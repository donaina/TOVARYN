import test from "node:test";
import assert from "node:assert/strict";

import {
  internalError,
  isBodyParseError,
  normalizeError,
  notFoundError,
  toEnvelope,
  validationError
} from "../../apps/api/src/http/errors.ts";

test("ApiError carries code, category, status and details", () => {
  const error = validationError([{ field: "amount", code: "must_be_positive", message: "must be > 0" }]);
  assert.equal(error.code, "BANKOS_VALIDATION_ERROR");
  assert.equal(error.category, "validation");
  assert.equal(error.status, 400);
  assert.equal(error.details.length, 1);
  assert.equal(error.details[0].field, "amount");
});

test("envelope uses the documented shape (03-Error_Model §2)", () => {
  assert.deepEqual(toEnvelope(notFoundError(), "corr_123"), {
    error: {
      code: "BANKOS_ROUTE_NOT_FOUND",
      category: "not_found",
      message: "Route not found.",
      correlation_id: "corr_123",
      details: []
    }
  });
});

test("unknown errors never leak their message", () => {
  const envelope = toEnvelope(new Error("connect postgres://user:pass@host/db failed"), "corr_9");
  assert.equal(envelope.error.category, "internal_error");
  assert.equal(envelope.error.code, "BANKOS_INTERNAL_ERROR");
  assert.ok(!JSON.stringify(envelope).includes("pass"));
});

test("body parser failures normalize to a validation error", () => {
  const parseError = Object.assign(new SyntaxError("Unexpected token"), { type: "entity.parse.failed" });
  assert.equal(isBodyParseError(parseError), true);
  assert.equal(normalizeError(parseError).category, "validation");
  assert.equal(normalizeError(parseError).status, 400);
});

test("normalizeError passes ApiError through unchanged", () => {
  const original = internalError();
  assert.equal(normalizeError(original), original);
});
