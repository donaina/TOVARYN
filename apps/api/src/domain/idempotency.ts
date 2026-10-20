// API idempotency, pure part (ticket B14a).
//
// Grounded in docs/06-API/05-Idempotency.md, which is authoritative, and in the
// governed header on the mutating operations in
// schemas/openapi/mvp-read-and-status.openapi.json (required, minLength 8,
// maxLength 255).
//
// This module is pure and deterministic: no I/O, no clock, no database. It
// answers two questions and nothing else.
//
//   1. Is this idempotency key acceptable?                       §22, §23
//   2. Do these two payloads count as the same logical request?   §8, §9, §11
//
// Question 2 is the one that matters, and the interesting risk runs in the
// dangerous direction. §11 asks that the fingerprint "avoid accidental mismatch
// caused only by irrelevant serialization differences", so key order must not
// change the hash. But a canonicalizer that is too eager creates the opposite
// and much worse bug: two *materially different* payloads hashing the same, so a
// genuinely new request is mistaken for a replay and silently swallowed as
// §9's "same key, same request". So canonicalization never drops or coerces a
// value. Anything that cannot be represented unambiguously in JSON is rejected
// with an error rather than serialized away — `JSON.stringify` would happily drop
// `{ "amount": "100.00", "note": undefined }` to `{"amount":"100.00"}`, which is
// exactly the accidental-collision bug.

import { createHash } from "node:crypto";

/**
 * The governed contract's own bounds. `Idempotency-Key` is declared in the
 * OpenAPI as `type: string, minLength: 8, maxLength: 255` on every operation that
 * requires it, so these are contract, not preference.
 */
export const IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/**
 * Raised when a value cannot be canonicalized. Deliberately an error and not a
 * best-effort serialization: see the module header.
 */
export class UnsupportedFingerprintValueError extends Error {
  constructor(readonly path: string, readonly reason: string) {
    super(`Cannot fingerprint payload value at ${path}: ${reason}`);
    this.name = "UnsupportedFingerprintValueError";
  }
}

/**
 * Deterministic JSON for fingerprinting (§11): object keys are sorted
 * recursively, array order is preserved because array order is meaningful, and
 * every scalar is emitted unmodified.
 *
 * Tree-shaped values are rejected rather than flattened or trampled, so no two
 * distinct payloads can collapse onto one string.
 */
export function canonicalize(value: unknown, path = "$"): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      // JSON.stringify handles quoting and escaping; it never alters the content.
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new UnsupportedFingerprintValueError(path, "non-finite numbers have no JSON representation");
      }
      // Normalizes -0 to 0 and 100.0 to 100, which are the same JSON value.
      return JSON.stringify(value);
    case "undefined":
      throw new UnsupportedFingerprintValueError(path, "undefined would be dropped, which could make two different payloads collide");
    case "bigint":
      throw new UnsupportedFingerprintValueError(path, "bigint has no JSON representation; send it as a string");
    case "function":
    case "symbol":
      throw new UnsupportedFingerprintValueError(path, `${typeof value} is not a request value`);
    case "object":
      break;
    default:
      throw new UnsupportedFingerprintValueError(path, `unsupported type ${typeof value}`);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item, index) => canonicalize(item, `${path}[${index}]`)).join(",")}]`;
  }

  // Only plain objects. A Date, Map, Set, Buffer or class instance has data that
  // `Object.entries` does not expose, so it would canonicalize to `{}` and two
  // *different* payloads would hash identically — the dangerous direction. Request
  // bodies arrive from JSON.parse and are always plain, so anything else is a
  // programming error and is rejected rather than guessed at.
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new UnsupportedFingerprintValueError(
      path,
      `only plain JSON objects can be fingerprinted, got ${prototype?.constructor?.name ?? "null-prototype object"}`
    );
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => [key, entry] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const body = entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalize(entry, `${path}.${key}`)}`)
    .join(",");
  return `{${body}}`;
}

/**
 * The request hash of §10. The operation is deliberately NOT part of the hash:
 * §10 lists `operation` and `request_hash` as separate record fields, and §7 puts
 * the operation in the key *scope*. Including it here as well would be a second
 * place for the same fact to go wrong.
 */
export function requestFingerprint(payload: unknown): string {
  return createHash("sha256").update(canonicalize(payload), "utf8").digest("hex");
}

export type IdempotencyKeyErrorCode = "idempotency_key_required" | "idempotency_key_invalid";

export interface IdempotencyKeyError {
  code: IdempotencyKeyErrorCode;
  message: string;
}

export type IdempotencyKeyResult =
  | { ok: true; key: string }
  | { ok: false; error: IdempotencyKeyError };

/**
 * §22: keys are opaque strings, so nothing about their content is interpreted and
 * the key is never trimmed or normalized — a key is compared byte-for-byte.
 * §23: a maximum length shall be enforced and unbounded keys are prohibited.
 *
 * Bounds only. §22's "safe character set" is a recommendation to clients, and the
 * governed contract declares no `pattern`, so rejecting characters here would
 * refuse input the contract accepts. `""` is treated as absent because an empty
 * header field is not a key the client generated (§6).
 */
export function validateIdempotencyKey(value: string | null | undefined): IdempotencyKeyResult {
  if (value === null || value === undefined || value.length === 0) {
    return {
      ok: false,
      error: {
        code: "idempotency_key_required",
        message: "This operation requires an Idempotency-Key header."
      }
    };
  }

  if (value.length < IDEMPOTENCY_KEY_MIN_LENGTH) {
    return {
      ok: false,
      error: {
        code: "idempotency_key_invalid",
        message: `Idempotency-Key must be at least ${IDEMPOTENCY_KEY_MIN_LENGTH} characters.`
      }
    };
  }

  if (value.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    return {
      ok: false,
      error: {
        code: "idempotency_key_invalid",
        message: `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`
      }
    };
  }

  return { ok: true, key: value };
}

// ── The idempotency decision (docs/06-API/05-Idempotency.md) ─────────────────
//
// These describe the outcome of a duplicate-sensitive submission. They live here,
// in the pure module, and not in the store, so that the http layer can map them
// without depending on persistence: the decision is an application concept, and
// the database is merely how it is settled.

/** Exactly the vocabulary constrained by migration 0004. */
export const IDEMPOTENCY_STATUSES = ["IN_PROGRESS", "COMPLETED", "UNKNOWN"] as const;
export type IdempotencyStatus = (typeof IDEMPOTENCY_STATUSES)[number];

export type IdempotencyOutcome =
  /** A new claim. The business effect was committed under this key. §26 */
  | { outcome: "created"; recordId: string; requestId: string | null; responseReference: string }
  /** The same request already succeeded; return the original, do not redo it. §8, §13 */
  | {
      outcome: "replayed";
      recordId: string;
      requestId: string | null;
      responseReference: string | null;
    }
  /** The original is still processing; do not start another execution. §12 */
  | {
      outcome: "in_progress";
      recordId: string;
      requestId: string | null;
      responseReference: string | null;
    }
  /** The original's outcome is genuinely unknown; preserve the ambiguity. §16 */
  | {
      outcome: "unknown_outcome";
      recordId: string;
      requestId: string | null;
      responseReference: string | null;
    }
  /** Same key, materially different request. §9 */
  | { outcome: "conflict" }
  /** Past the retention window; never silently re-claimed. §21 */
  | { outcome: "expired" };
