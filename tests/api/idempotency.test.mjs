// Idempotency: key validation and request fingerprinting (ticket B14a, pure).
// Source of truth: docs/06-API/05-Idempotency.md §8, §9, §11, §22, §23.
//
// The fingerprint decides whether two submissions are "the same request". Both
// directions of error are tested, because they fail differently:
//   * too strict  -> a legitimate retry is treated as a new request (§26 would
//                    create a duplicate resource)
//   * too loose   -> a genuinely new request is mistaken for a replay (§9 would
//                    silently swallow it)
// The second is the dangerous one, so the collision cases are tested hardest.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  canonicalize,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  requestFingerprint,
  UnsupportedFingerprintValueError,
  validateIdempotencyKey
} from "../../apps/api/src/domain/idempotency.ts";
import {
  idempotencyKeyErrorToApiError,
  idempotencyOutcomeToApiError
} from "../../apps/api/src/http/domain-error-mapping.ts";

/** `assert.throws` does not hand back the error, and some assertions need it. */
function captureError(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw, but it returned");
}

// ── §11: irrelevant serialization differences must not change the fingerprint ──

test("key order does not change the fingerprint (§11)", () => {
  const a = { amount: "100.00", currency: "NGN" };
  const b = { currency: "NGN", amount: "100.00" };
  assert.equal(canonicalize(a), canonicalize(b));
  assert.equal(requestFingerprint(a), requestFingerprint(b));
});

test("key order does not change the fingerprint at any depth (§11)", () => {
  const a = { outer: { z: 1, a: { y: 2, b: 3 } }, list: [{ q: 1, p: 2 }] };
  const b = { list: [{ p: 2, q: 1 }], outer: { a: { b: 3, y: 2 }, z: 1 } };
  assert.equal(requestFingerprint(a), requestFingerprint(b));
});

test("equivalent numeric spellings agree", () => {
  assert.equal(requestFingerprint({ amount: 100 }), requestFingerprint({ amount: 100.0 }));
  assert.equal(requestFingerprint({ zero: 0 }), requestFingerprint({ zero: -0 }));
});

// ── The dangerous direction: different requests must never collide ─────────────

test("array order IS meaningful and changes the fingerprint", () => {
  assert.notEqual(requestFingerprint({ ids: [1, 2] }), requestFingerprint({ ids: [2, 1] }));
});

test("a changed value changes the fingerprint (§9)", () => {
  assert.notEqual(
    requestFingerprint({ amount: "100.00", currency: "NGN" }),
    requestFingerprint({ amount: "100.01", currency: "NGN" })
  );
});

test("an added, removed or renamed field changes the fingerprint (§9)", () => {
  const base = { amount: "100.00" };
  assert.notEqual(requestFingerprint(base), requestFingerprint({ amount: "100.00", extra: 1 }));
  assert.notEqual(requestFingerprint(base), requestFingerprint({}));
  assert.notEqual(requestFingerprint(base), requestFingerprint({ Amount: "100.00" }));
});

test("type changes are not treated as equivalent", () => {
  assert.notEqual(requestFingerprint({ v: "100" }), requestFingerprint({ v: 100 }));
  assert.notEqual(requestFingerprint({ v: "true" }), requestFingerprint({ v: true }));
  assert.notEqual(requestFingerprint({ v: null }), requestFingerprint({ v: "null" }));
});

test("nested null and missing are distinct", () => {
  assert.notEqual(requestFingerprint({ a: null }), requestFingerprint({}));
});

// ── Values that cannot be fingerprinted are refused, never dropped ─────────────
// These are the cases where a careless canonicalizer silently *collides*: both
// `{ note: undefined }` and `{}` stringify to `{}`, which would report a different
// payload as a replay of the original.

test("an undefined value is refused rather than silently dropped", () => {
  assert.throws(() => canonicalize({ amount: "100.00", note: undefined }), UnsupportedFingerprintValueError);
  assert.throws(() => canonicalize({ list: [1, undefined] }), UnsupportedFingerprintValueError);
});

test("non-finite numbers are refused", () => {
  assert.throws(() => canonicalize({ v: Number.NaN }), UnsupportedFingerprintValueError);
  assert.throws(() => canonicalize({ v: Number.POSITIVE_INFINITY }), UnsupportedFingerprintValueError);
});

test("bigint, function and symbol are refused", () => {
  assert.throws(() => canonicalize({ v: 10n }), UnsupportedFingerprintValueError);
  assert.throws(() => canonicalize({ v: () => 1 }), UnsupportedFingerprintValueError);
  assert.throws(() => canonicalize({ v: Symbol("s") }), UnsupportedFingerprintValueError);
});

test("a Date is refused instead of collapsing to an empty object", () => {
  // A Date has no enumerable own properties, so a naive canonicalizer would hash
  // every Date as `{}` and treat two different timestamps as the same request.
  assert.throws(() => canonicalize({ at: new Date("2026-01-01T00:00:00Z") }), UnsupportedFingerprintValueError);
  // Callers must serialize first, which is unambiguous and therefore accepted.
  assert.equal(canonicalize({ at: "2026-01-01T00:00:00Z" }), '{"at":"2026-01-01T00:00:00Z"}');
});

test("other non-plain objects are refused", () => {
  assert.throws(() => canonicalize({ m: new Map() }), UnsupportedFingerprintValueError);
  assert.throws(() => canonicalize({ s: new Set() }), UnsupportedFingerprintValueError);
  class Payload {
    constructor() {
      this.amount = "100.00";
    }
  }
  assert.throws(() => canonicalize({ p: new Payload() }), UnsupportedFingerprintValueError);
});

test("a null-prototype object is still plain data", () => {
  const bare = Object.create(null);
  bare.amount = "100.00";
  assert.equal(canonicalize({ b: bare }), canonicalize({ b: { amount: "100.00" } }));
});

test("the error names the offending path", () => {
  const error = captureError(() => canonicalize({ a: { b: [0, undefined] } }));
  assert.ok(error instanceof UnsupportedFingerprintValueError);
  assert.match(error.message, /\$\.a\.b\[1\]/);
});

// ── §10: the fingerprint hashes the payload only ──────────────────────────────
//
// §10 lists `operation` and `request_hash` as separate record fields, and §7 puts
// the operation in the key scope. So the same payload hashed under two different
// operations must produce the same hash; the scope is what keeps the records
// apart, not the hash.

test("the fingerprint is a stable sha-256 of the payload alone (§10)", () => {
  const payload = { amount: "100.00", currency: "NGN" };
  const first = requestFingerprint(payload);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(first, requestFingerprint({ currency: "NGN", amount: "100.00" }));
  assert.equal(first, requestFingerprint(JSON.parse(JSON.stringify(payload))));
});

// ── §22/§23: key validation ───────────────────────────────────────────────────

test("a missing or empty key is reported as required (§6)", () => {
  for (const value of [undefined, null, ""]) {
    const result = validateIdempotencyKey(value);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "idempotency_key_required");
  }
});

test("a key outside the contract's bounds is reported as invalid (§23)", () => {
  for (const value of ["a".repeat(IDEMPOTENCY_KEY_MIN_LENGTH - 1), "a".repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1)]) {
    const result = validateIdempotencyKey(value);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "idempotency_key_invalid");
  }
});

test("the contract's exact bounds are accepted (§23)", () => {
  for (const length of [IDEMPOTENCY_KEY_MIN_LENGTH, IDEMPOTENCY_KEY_MAX_LENGTH]) {
    const value = "a".repeat(length);
    assert.deepEqual(validateIdempotencyKey(value), { ok: true, key: value });
  }
});

test("the bounds match the governed OpenAPI (minLength 8, maxLength 255)", () => {
  assert.equal(IDEMPOTENCY_KEY_MIN_LENGTH, 8);
  assert.equal(IDEMPOTENCY_KEY_MAX_LENGTH, 255);
});

test("keys are opaque: unusual but legal characters are accepted unchanged (§22)", () => {
  const keys = [
    "not-a-uuid-but-fine",
    "  spaces-are-allowed  ",
    "unicode-🔑-key-value",
    "semi;colons/dots+plus=equals",
    "8chars!!"
  ];
  for (const key of keys) {
    const result = validateIdempotencyKey(key);
    assert.equal(result.ok, true);
    // Never trimmed, normalized or re-encoded: it is compared byte-for-byte.
    assert.equal(result.key, key);
  }
});

// ── §42: the documented error codes ───────────────────────────────────────────

test("key failures map onto the documented §42 codes", () => {
  const required = idempotencyKeyErrorToApiError(validateIdempotencyKey(undefined).error);
  assert.equal(required.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  assert.equal(required.category, "validation");
  assert.equal(required.status, 400);

  const invalid = idempotencyKeyErrorToApiError(validateIdempotencyKey("short").error);
  assert.equal(invalid.code, "BANKOS_IDEMPOTENCY_KEY_INVALID");
  assert.equal(invalid.category, "validation");
  assert.equal(invalid.status, 400);
});

test("the conflicting and expired outcomes use the documented §42 codes", () => {
  const reused = idempotencyOutcomeToApiError({ outcome: "conflict" });
  assert.equal(reused.code, "BANKOS_IDEMPOTENCY_KEY_REUSED");
  assert.equal(reused.category, "conflict");
  assert.equal(reused.status, 409);

  const expired = idempotencyOutcomeToApiError({ outcome: "expired" });
  assert.equal(expired.code, "BANKOS_IDEMPOTENCY_RECORD_EXPIRED");
  assert.equal(expired.category, "conflict");
  assert.equal(expired.status, 409);
});

test("the non-error outcomes are left to the endpoint contract, not forced into an error", () => {
  // §12 says in-progress responds 202 with the reference, §13 says a replay returns
  // the original result, and §16's unknown outcome has no code or status fixed yet
  // (§22 requires the endpoint spec to define it). None of them is an error
  // envelope, and returning one here would invent a contract.
  for (const outcome of [
    { outcome: "created", recordId: "r", requestId: "q" },
    { outcome: "replayed", recordId: "r", requestId: "q" },
    { outcome: "in_progress", recordId: "r", requestId: null },
    { outcome: "unknown_outcome", recordId: "r", requestId: "q" }
  ]) {
    assert.equal(idempotencyOutcomeToApiError(outcome), null);
  }
});
