// Audit evidence (ticket B12).
//
// Grounded in docs/07-Database/11-Audit_Data_Model.md and
// docs/03-Modules/Audit_and_Compliance_PRD.md.
//
// This module is pure: validation, redaction and cursor encoding have no I/O, so
// the rules that decide what may become evidence are directly testable. The store
// is the only place that writes, and it cannot bypass this module.
//
// Two rules shape everything here:
//
//   §24  secrets must never be stored in an audit copy. Redaction is therefore
//        applied to every structured value *before* it reaches SQL, not on read.
//   §39  history is append-oriented. The database refuses UPDATE/DELETE; this
//        module never represents an existing event as something to modify.

import type { IdentityKind } from "../auth/model.js";

export const AUDIT_SCOPES = ["TENANT", "PLATFORM"] as const;
export type AuditScope = (typeof AUDIT_SCOPES)[number];

/** The PRD's audit categories (BANKOS-AUD-110…113). */
export const AUDIT_EVENT_TYPES = ["SECURITY", "ADMINISTRATIVE", "BUSINESS_CONTROL", "DATA_ACCESS"] as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

/** §14 generic outcomes. Domain detail belongs in `metadata`. */
export const AUDIT_OUTCOMES = ["SUCCEEDED", "FAILED", "DENIED", "PARTIAL"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/** §8's recommended actor types, made a closed vocabulary by the schema. */
export const AUDIT_ACTOR_TYPES = [
  "USER",
  "CUSTOMER",
  "PARTNER_APPLICATION",
  "SERVICE",
  "SCHEDULED_JOB",
  "SYSTEM",
  "EXTERNAL_PROVIDER"
] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export interface AuditActor {
  type: AuditActorType;
  /** §9: TOVARYN identity or registered external identity, never invented. */
  id: string;
  /** §10: the actor actually affected by a delegated operation, when different. */
  effectiveId?: string | null;
}

export interface AuditEventInput {
  scope: AuditScope;
  /** Required for TENANT scope, forbidden for PLATFORM (§16). */
  tenantId?: string | null;
  eventType: AuditEventType;
  /** Machine-readable verb, e.g. `case.created`. Open vocabulary by design. */
  action: string;
  outcome: AuditOutcome;
  actor: AuditActor;
  resourceType: string;
  resourceId: string;
  sourceModule: string;
  occurredAt?: string;
  correlationId?: string | null;
  requestId?: string | null;
  channel?: string | null;
  reason?: string | null;
  workflowInstanceId?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
  metadata?: unknown;
}

/**
 * A validated, redacted event that has not been stored yet.
 *
 * `recordedAt` is deliberately absent: the database stamps it. §7 distinguishes
 * when something happened (`occurred_at`, supplied by the producer) from when it
 * was recorded, and only the database's clock can testify to the latter (§52).
 */
export interface AuditEventDraft {
  id: string;
  scope: AuditScope;
  tenantId: string | null;
  eventType: AuditEventType;
  action: string;
  outcome: AuditOutcome;
  actor: AuditActor;
  resourceType: string;
  resourceId: string;
  sourceModule: string;
  occurredAt: string;
  correlationId: string | null;
  requestId: string | null;
  channel: string | null;
  reason: string | null;
  workflowInstanceId: string | null;
  beforeState: unknown;
  afterState: unknown;
  metadata: unknown;
}

export interface AuditEventRecord extends AuditEventDraft {
  recordedAt: string;
}

export interface AuditInputError {
  field: string;
  message: string;
}

export class AuditEventInputError extends Error {
  readonly errors: readonly AuditInputError[];

  constructor(errors: readonly AuditInputError[]) {
    super(`Refusing to record an audit event: ${errors.map((e) => `${e.field}: ${e.message}`).join("; ")}`);
    this.name = "AuditEventInputError";
    this.errors = errors;
  }
}

// ── Limits ───────────────────────────────────────────────────────────────────
// §26 says metadata must be bounded; §44 says audit search must be bounded. The
// API document records these as provisional operational values, not as a
// conclusion about institutional policy.

export const AUDIT_MAX_JSON_BYTES = 16 * 1024;
export const AUDIT_MAX_DEPTH = 8;
export const AUDIT_PAGE_LIMIT_DEFAULT = 50;
export const AUDIT_PAGE_LIMIT_MAX = 200;
export const AUDIT_RANGE_DEFAULT_DAYS = 30;
export const AUDIT_RANGE_MAX_DAYS = 90;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ACTION = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const RESOURCE_TYPE = /^[A-Z][A-Z0-9_]*$/;
const SOURCE_MODULE = /^[a-z][a-z0-9_.-]*$/;
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function isIsoTimestamp(value: string): boolean {
  return ISO_UTC.test(value) && !Number.isNaN(Date.parse(value));
}

export function isAuditOutcome(value: string): value is AuditOutcome {
  return (AUDIT_OUTCOMES as readonly string[]).includes(value);
}

/** An action is an open vocabulary but a closed shape (`case.created`). */
export function isAuditAction(value: string): boolean {
  return value.length <= 100 && ACTION.test(value);
}

/** Resource types are uppercase because the data model's examples are. */
export function isAuditResourceType(value: string): boolean {
  return value.length <= 64 && RESOURCE_TYPE.test(value);
}

/** Correlation and request ids share the platform's bounded identifier shape. */
export function isSafeAuditId(value: string): boolean {
  return SAFE_ID.test(value);
}

/**
 * Map an authenticated identity kind onto §8's actor vocabulary.
 *
 * The mapping is explicit rather than inferred from the subject string, so a
 * staff token cannot silently become a SYSTEM actor.
 */
export function actorTypeForIdentityKind(kind: IdentityKind): AuditActorType {
  switch (kind) {
    case "staff":
      return "USER";
    case "service":
      return "SERVICE";
    case "partner":
      return "PARTNER_APPLICATION";
    case "customer":
      return "CUSTOMER";
  }
}

// ── Redaction (§24) ──────────────────────────────────────────────────────────

export const REDACTED = "[REDACTED]";

/**
 * Keys whose values are never copied into evidence. Normalised by removing
 * punctuation and case so `access_token`, `accessToken` and `ACCESS-TOKEN` all
 * match. The list follows §24's prohibitions plus the credential/header names
 * that carry the same secret.
 */
const SENSITIVE_KEYS = new Set([
  "password",
  "passwd",
  "pwd",
  "pin",
  "cvv",
  "cvv2",
  "cvc",
  "cvc2",
  "secret",
  "clientsecret",
  "token",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authorization",
  "apikey",
  "privatekey",
  "cardnumber",
  "pan"
]);

function normaliseKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type RedactionResult = { ok: true; value: unknown } | { ok: false; reason: string };

/**
 * Deep-copy a JSON-compatible value with secrets replaced.
 *
 * The copy is important: the caller's object must not be mutated, because the
 * same object may still be needed by the business operation whose evidence this
 * is. Anything that cannot be represented unambiguously as JSON is refused
 * rather than stringified, so evidence never contains `[object Object]` or a
 * locale-dependent date.
 */
export function redactAuditValue(value: unknown): RedactionResult {
  return redact(value, 0, new WeakSet<object>());
}

function redact(value: unknown, depth: number, seen: WeakSet<object>): RedactionResult {
  if (depth > AUDIT_MAX_DEPTH) {
    return { ok: false, reason: `nested deeper than ${AUDIT_MAX_DEPTH} levels` };
  }

  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return { ok: true, value };
  }

  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { ok: true, value }
      : { ok: false, reason: "numbers must be finite" };
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return { ok: false, reason: "circular reference" };
    seen.add(value);
    const copy: unknown[] = [];
    for (const item of value) {
      const result = redact(item, depth + 1, seen);
      if (!result.ok) return result;
      copy.push(result.value);
    }
    seen.delete(value);
    return { ok: true, value: copy };
  }

  if (typeof value === "object") {
    if (value instanceof Date) {
      return { ok: false, reason: "dates must be supplied as ISO strings" };
    }
    if (seen.has(value)) return { ok: false, reason: "circular reference" };
    seen.add(value);

    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue; // same meaning as JSON.stringify
      if (SENSITIVE_KEYS.has(normaliseKey(key))) {
        copy[key] = REDACTED;
        continue;
      }
      const result = redact(entry, depth + 1, seen);
      if (!result.ok) return result;
      copy[key] = result.value;
    }

    seen.delete(value);
    return { ok: true, value: copy };
  }

  // function, symbol, bigint, undefined at the top level.
  return { ok: false, reason: `unsupported value of type ${typeof value}` };
}

// ── Validation and assembly ──────────────────────────────────────────────────

function requireText(errors: AuditInputError[], field: string, value: unknown, maxLength: number): void {
  if (typeof value !== "string" || value === "") {
    errors.push({ field, message: `${field} must be a non-empty string.` });
    return;
  }
  if (value.length > maxLength) {
    errors.push({ field, message: `${field} must be at most ${maxLength} characters.` });
  }
}

/** Redact and bound one structured field, collecting any refusal. */
function structuredField(errors: AuditInputError[], field: string, value: unknown): unknown {
  if (value === undefined) return null;
  const redacted = redactAuditValue(value);
  if (!redacted.ok) {
    errors.push({ field, message: `${field} cannot be stored: ${redacted.reason}.` });
    return null;
  }
  const bytes = Buffer.byteLength(JSON.stringify(redacted.value), "utf8");
  if (bytes > AUDIT_MAX_JSON_BYTES) {
    errors.push({ field, message: `${field} must be at most ${AUDIT_MAX_JSON_BYTES} bytes when serialised.` });
    return null;
  }
  return redacted.value;
}

export function validateAuditEventInput(input: AuditEventInput): AuditInputError[] {
  const errors: AuditInputError[] = [];

  if (!(AUDIT_SCOPES as readonly string[]).includes(input.scope)) {
    errors.push({ field: "scope", message: `scope must be one of: ${AUDIT_SCOPES.join(", ")}.` });
  }

  if (input.scope === "TENANT") {
    if (typeof input.tenantId !== "string" || !isUuid(input.tenantId)) {
      errors.push({ field: "tenantId", message: "tenantId must be the tenant's UUID for TENANT scope." });
    }
  } else if (input.scope === "PLATFORM" && input.tenantId != null) {
    errors.push({ field: "tenantId", message: "tenantId must be absent for PLATFORM scope." });
  }

  if (!(AUDIT_EVENT_TYPES as readonly string[]).includes(input.eventType)) {
    errors.push({ field: "eventType", message: `eventType must be one of: ${AUDIT_EVENT_TYPES.join(", ")}.` });
  }

  if (typeof input.action !== "string" || !isAuditAction(input.action)) {
    errors.push({
      field: "action",
      message: "action must be a lowercase dotted verb such as case.created, at most 100 characters."
    });
  }

  if (!isAuditOutcome(input.outcome)) {
    errors.push({ field: "outcome", message: `outcome must be one of: ${AUDIT_OUTCOMES.join(", ")}.` });
  }

  if (input.actor === null || typeof input.actor !== "object") {
    errors.push({ field: "actor", message: "actor is required." });
  } else {
    if (!(AUDIT_ACTOR_TYPES as readonly string[]).includes(input.actor.type)) {
      errors.push({ field: "actor.type", message: `actor.type must be one of: ${AUDIT_ACTOR_TYPES.join(", ")}.` });
    }
    requireText(errors, "actor.id", input.actor.id, 200);
    if (input.actor.effectiveId != null) {
      requireText(errors, "actor.effectiveId", input.actor.effectiveId, 200);
    }
  }

  if (typeof input.resourceType !== "string" || !isAuditResourceType(input.resourceType)) {
    errors.push({
      field: "resourceType",
      message: "resourceType must be an uppercase type such as CASE or AUDIT_LOG, at most 64 characters."
    });
  }
  requireText(errors, "resourceId", input.resourceId, 200);

  if (typeof input.sourceModule !== "string" || !SOURCE_MODULE.test(input.sourceModule) || input.sourceModule.length > 64) {
    errors.push({
      field: "sourceModule",
      message: "sourceModule must be a lowercase module name such as tovaryn-api, at most 64 characters."
    });
  }

  if (input.occurredAt !== undefined && !isIsoTimestamp(input.occurredAt)) {
    errors.push({ field: "occurredAt", message: "occurredAt must be an ISO-8601 UTC timestamp." });
  }

  for (const field of ["correlationId", "requestId"] as const) {
    const value = input[field];
    if (value != null && (typeof value !== "string" || !isSafeAuditId(value))) {
      errors.push({ field, message: `${field} must match ${SAFE_ID.source}.` });
    }
  }

  if (input.channel != null) requireText(errors, "channel", input.channel, 64);
  if (input.reason != null) requireText(errors, "reason", input.reason, 2000);

  if (input.workflowInstanceId != null && !isUuid(input.workflowInstanceId)) {
    errors.push({ field: "workflowInstanceId", message: "workflowInstanceId must be a UUID." });
  }

  // Structural fields are redacted here, not by the store, so a caller cannot
  // reach SQL with an unredacted payload by forgetting a step.
  structuredField(errors, "beforeState", input.beforeState);
  structuredField(errors, "afterState", input.afterState);
  structuredField(errors, "metadata", input.metadata ?? {});

  return errors;
}

/**
 * Validate, redact and assemble an event. `id` is minted by the store when the
 * event is appended, so one fact has exactly one id (§6).
 */
export function buildAuditEvent(input: AuditEventInput, id: string): AuditEventDraft {
  const errors = validateAuditEventInput(input);
  if (errors.length > 0) throw new AuditEventInputError(errors);

  const redactField = (value: unknown): unknown => {
    if (value === undefined) return null;
    const result = redactAuditValue(value);
    // Validation above has already refused anything that would fail here; this
    // branch exists so the type is honest rather than asserted away.
    if (!result.ok) throw new AuditEventInputError([{ field: "value", message: result.reason }]);
    return result.value;
  };

  return {
    id,
    scope: input.scope,
    tenantId: input.scope === "TENANT" ? (input.tenantId as string) : null,
    eventType: input.eventType,
    action: input.action,
    outcome: input.outcome,
    actor: {
      type: input.actor.type,
      id: input.actor.id,
      effectiveId: input.actor.effectiveId ?? null
    },
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    sourceModule: input.sourceModule,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    correlationId: input.correlationId ?? null,
    requestId: input.requestId ?? null,
    channel: input.channel ?? null,
    reason: input.reason ?? null,
    workflowInstanceId: input.workflowInstanceId ?? null,
    beforeState: redactField(input.beforeState),
    afterState: redactField(input.afterState),
    metadata: redactField(input.metadata ?? {})
  };
}

// ── Query cursors (§5-§11) ───────────────────────────────────────────────────

export interface AuditCursor {
  occurredAt: string;
  id: string;
}

/**
 * Cursors are opaque to clients (§7) and contain no secret (§8): just the sort
 * key of the last row. They are not signed, because forging one can only move a
 * client within the result set it is already authorized to read.
 */
export function encodeAuditCursor(cursor: AuditCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.occurredAt, i: cursor.id }), "utf8").toString("base64url");
}

const CURSOR_RAW = /^[A-Za-z0-9_-]{1,1024}$/;

export function decodeAuditCursor(raw: string): AuditCursor | null {
  if (!CURSOR_RAW.test(raw)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object") return null;
  const { t, i } = parsed as { t?: unknown; i?: unknown };
  if (typeof t !== "string" || typeof i !== "string") return null;
  if (!isIsoTimestamp(t) || !isUuid(i)) return null;

  return { occurredAt: t, id: i };
}

export interface AuditQuery {
  tenantId: string;
  /** Inclusive. */
  occurredFrom: Date;
  /** Exclusive, per docs/06-API/04 §24's recommended convention. */
  occurredTo: Date;
  action?: string;
  actorId?: string;
  resourceType?: string;
  resourceId?: string;
  outcome?: AuditOutcome;
  correlationId?: string;
  limit: number;
  cursor?: AuditCursor | null;
}

export interface AuditPage {
  events: AuditEventRecord[];
  /** The raw sort key of the last returned row, or null on the last page. */
  nextCursor: AuditCursor | null;
}
