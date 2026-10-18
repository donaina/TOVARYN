import test from "node:test";
import assert from "node:assert/strict";

import { validateObject } from "../../apps/api/src/http/validation.ts";

test("required field missing yields a dotted field path", () => {
  const errors = validateObject({}, [{ field: "beneficiary.bank_code", required: true, type: "string" }]);
  assert.deepEqual(errors, [
    { field: "beneficiary.bank_code", code: "required", message: "beneficiary.bank_code is required." }
  ]);
});

test("type mismatch is reported", () => {
  const errors = validateObject({ amount: "12" }, [{ field: "amount", type: "number" }]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "must_be_number");
});

test("nested values are read and accepted", () => {
  const errors = validateObject({ beneficiary: { bank_code: "058" } }, [
    { field: "beneficiary.bank_code", required: true, type: "string" }
  ]);
  assert.deepEqual(errors, []);
});

test("length, pattern and oneOf constraints combine", () => {
  const rules = [
    { field: "phone", type: "string", maxLength: 4, pattern: /^\+?[0-9]+$/, patternMessage: "Phone must be digits." },
    { field: "channel", type: "string", oneOf: ["branch", "phone"] }
  ];
  const errors = validateObject({ phone: "abcde", channel: "web" }, rules);
  assert.deepEqual(
    errors.map((error) => error.code),
    ["too_long", "invalid_format", "not_allowed"]
  );
  assert.equal(errors[1].message, "Phone must be digits.");
});

test("optional missing fields are accepted", () => {
  assert.deepEqual(validateObject({}, [{ field: "note", type: "string" }]), []);
});
