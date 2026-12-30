// Notifications, pure part (ticket B27a).
//
// Grounded in docs/03-Modules/Notification_Platform_PRD.md:
//   * BANKOS-NOT-101 — callers submit a notification request, not a provider call.
//   * BANKOS-NOT-102 — every notification has its own identity.
//   * BANKOS-NOT-110/111 — channels are configurable and eligibility is explicit.
//   * BANKOS-NOT-120/121/122 — templates are governed and versioned.
//   * BANKOS-NOT-130/131 — delivery state is explicit and acceptance is not
//     delivery.
//   * BANKOS-NOT-140/141 — attempts are tracked, retries are bounded.
//   * BANKOS-NOT-170/171 — provider acceptance is never reported as recipient
//     delivery.
//   * BANKOS-NOT-180/181/182 — retry policy and non-retryable failures.
//
// B27a is deliberately the reference sandbox only. Decision register D16
// (channels, consent, provisional wording and provider) is still open, so every
// policy here is labelled provisional and no real recipient can be contacted.
//
// This module is pure and deterministic: no I/O, no clock. The store supplies
// timestamps and resolves the template row.

import type { RequestCursor } from "./request-read.js";
import { authorize } from "../auth/authorize.js";
import type { AuthorizationDecision } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";

export const NOTIFICATION_CHANNELS = ["EMAIL"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * Who receives the message. CUSTOMER is the governed external path; STAFF is an
 * operational message and is the only audience permitted for a provisional
 * outcome until D16 defines the customer wording.
 */
export const NOTIFICATION_AUDIENCES = ["CUSTOMER", "STAFF"] as const;
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCES)[number];

/**
 * Whether the business fact behind the notification is settled. `PROVISIONAL`
 * covers PENDING/UNKNOWN outcomes; it must never carry definitive success
 * wording.
 */
export const NOTIFICATION_OUTCOME_BASES = ["KNOWN", "PROVISIONAL"] as const;
export type NotificationOutcomeBasis = (typeof NOTIFICATION_OUTCOME_BASES)[number];

/**
 * BANKOS-NOT-170's states, narrowed to the reference sandbox. `QUEUED` is the
 * creation state: the durable outbox event is the queue. `PROVIDER_ACCEPTED` is
 * not terminal; only a receipt makes it `DELIVERED` (BANKOS-NOT-171).
 */
export const NOTIFICATION_STATUSES = [
  "QUEUED",
  "SENDING",
  "PROVIDER_ACCEPTED",
  "DELIVERED",
  "FAILED",
  "EXPIRED",
  "CANCELLED"
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const NOTIFICATION_DELIVERY_STATUSES = ["ACCEPTED", "FAILED"] as const;
export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export const NOTIFICATION_RECEIPT_STATUSES = ["DELIVERED", "FAILED"] as const;
export type NotificationReceiptStatus = (typeof NOTIFICATION_RECEIPT_STATUSES)[number];

export const NOTIFICATION_TEMPLATE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type NotificationTemplateStatus = (typeof NOTIFICATION_TEMPLATE_STATUSES)[number];

export const NOTIFICATION_PRIORITIES = ["LOW", "NORMAL", "HIGH"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const TEMPLATE_VARIABLE_MAX = 20;
export const TEMPLATE_VARIABLE_VALUE_MAX = 200;
export const TEMPLATE_SUBJECT_MAX = 200;
export const TEMPLATE_BODY_MAX = 4000;

/**
 * D16 is open, so the only recipients the reference provider may contact are
 * synthetic ones under the reserved `.test` TLD (RFC 2606). This is also checked
 * in the provider, not only at the API boundary.
 */
export const SANDBOX_RECIPIENT_PATTERN =
  /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)*example\.test$/i;

/** `request.decision.approved`; the same shape as an event name (3+ segments). */
export const TEMPLATE_KEY_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/;
export const TEMPLATE_VARIABLE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
export const TEMPLATE_VARIABLE_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._:/@-]{0,199}$/;
export const BUSINESS_REFERENCE_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
export const CORRELATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const LOCALE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const PLACEHOLDER = /\{\{([a-z][a-z0-9_]{0,63})\}\}/g;

export type NotificationServiceErrorCode =
  | "missing_permission"
  | "tenant_mismatch"
  | "out_of_scope_branch"
  | "not_found"
  | "template_not_found"
  | "template_invalid"
  | "variable_missing"
  | "variable_unknown"
  | "variable_invalid"
  | "recipient_blocked"
  | "provisional_contact_refused"
  | "scheduled_unsupported"
  | "expired"
  | "unknown_actor"
  | "invalid_state"
  | "receipt_invalid"
  | "idempotency_conflict"
  | "idempotency_expired"
  | "idempotency_in_progress"
  | "unknown_outcome";

/** The service-error shape both the store and the route share. */
export interface NotificationServiceError {
  code: NotificationServiceErrorCode;
  message: string;
  /** Dotted field path when the refusal is about one supplied value. */
  field?: string;
}

export interface CreateNotificationRequest {
  templateKey: string;
  channel: NotificationChannel;
  audience: NotificationAudience;
  outcomeBasis: NotificationOutcomeBasis;
  locale: string;
  recipientReference: string;
  variables: Record<string, string>;
  businessReferenceType: string;
  businessReferenceId: string;
  priority: NotificationPriority;
  expiresAt: string | null;
  correlationId: string;
}

export interface NotificationTemplateDefinition {
  templateKey: string;
  channel: NotificationChannel;
  audience: NotificationAudience;
  outcomeBasis: NotificationOutcomeBasis;
  locale: string;
  version: number;
  subject: string;
  body: string;
  variables: readonly string[];
}

export interface NotificationDelivery {
  deliveryId: string;
  notificationId: string;
  attemptNumber: number;
  provider: string;
  status: NotificationDeliveryStatus;
  providerReference: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  acceptedAt: string | null;
  failedAt: string | null;
  createdAt: string;
}

export interface NotificationReceipt {
  receiptId: string;
  notificationId: string;
  providerReference: string;
  status: NotificationReceiptStatus;
  receivedAt: string;
  recordedAt: string;
}

export interface NotificationView {
  notificationId: string;
  tenantId: string;
  channel: NotificationChannel;
  audience: NotificationAudience;
  outcomeBasis: NotificationOutcomeBasis;
  /** Masked at the mapping boundary. The raw address never leaves the store. */
  recipientMasked: string;
  templateKey: string;
  templateVersion: number;
  status: NotificationStatus;
  priority: NotificationPriority;
  businessReferenceType: string;
  businessReferenceId: string;
  expiresAt: string | null;
  attemptCount: number;
  lastError: string | null;
  correlationId: string;
  createdBySubject: string;
  createdAt: string;
  updatedAt: string;
  acceptedAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  deliveries: NotificationDelivery[];
  receipt: NotificationReceipt | null;
}

export type NotificationOutcome =
  | { ok: true; view: NotificationView; replayed?: boolean }
  | { ok: false; error: NotificationServiceError };

export interface RecordNotificationReceiptRequest {
  providerReference: string;
  status: NotificationReceiptStatus;
  receivedAt: string;
}

export type NotificationReceiptOutcome =
  | { ok: true; view: NotificationView; replayed?: boolean }
  | { ok: false; error: NotificationServiceError };

export type NotificationIdempotency = {
  key: string;
  operation: string;
  fingerprint: string;
  at: string;
};

export const NOTIFICATION_PAGE_LIMIT_DEFAULT = 50;
export const NOTIFICATION_PAGE_LIMIT_MAX = 200;

export interface NotificationQuery {
  tenantId: string;
  status?: NotificationStatus;
  /** The record the message is about. */
  businessReferenceId?: string;
  limit: number;
  cursor?: RequestCursor | null;
}

/** Newest first. */
export interface NotificationViewPage {
  views: NotificationView[];
  nextCursor: RequestCursor | null;
}

export interface NotificationService {
  create(
    _principal: Principal,
    _tenantId: string,
    _request: CreateNotificationRequest,
    _idempotency?: NotificationIdempotency
  ): Promise<NotificationOutcome>;
  get(_tenantId: string, _notificationId: string): Promise<NotificationView | null>;
  list(_query: NotificationQuery): Promise<NotificationViewPage>;
  /**
   * Internal receipt path. B27a does not expose a public provider callback;
   * D16 must settle that contract first. Tests use this seam to prove that
   * provider acceptance and recipient delivery are distinct facts.
   */
  recordReceipt(
    _tenantId: string,
    _notificationId: string,
    _request: RecordNotificationReceiptRequest
  ): Promise<NotificationReceiptOutcome>;
}

// ── Authorization ────────────────────────────────────────────────────────────

export function authorizeNotificationSend(
  principal: Principal,
  tenantId: string
): AuthorizationDecision {
  return authorize(principal, { permission: "notification.send", tenantId });
}

export function authorizeNotificationView(
  principal: Principal,
  tenantId: string
): AuthorizationDecision {
  return authorize(principal, { permission: "notification.view", tenantId });
}

// ── State rules ──────────────────────────────────────────────────────────────

const TRANSITIONS: Record<NotificationStatus, readonly NotificationStatus[]> = {
  QUEUED: ["SENDING", "EXPIRED", "CANCELLED"],
  SENDING: ["QUEUED", "PROVIDER_ACCEPTED", "FAILED", "EXPIRED"],
  PROVIDER_ACCEPTED: ["DELIVERED", "FAILED"],
  DELIVERED: [],
  FAILED: [],
  EXPIRED: [],
  CANCELLED: []
};

export function canTransitionNotification(
  from: NotificationStatus,
  to: NotificationStatus
): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Terminal here includes `PROVIDER_ACCEPTED`? No: a receipt can still arrive. */
export function isNotificationTerminal(status: NotificationStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** A state in which no provider attempt may be made. */
export function isNotificationSendable(status: NotificationStatus): boolean {
  return status === "QUEUED" || status === "SENDING";
}

// ── Validation and rendering ─────────────────────────────────────────────────

function fail(
  code: NotificationServiceErrorCode,
  message: string,
  field?: string
): NotificationServiceError {
  return field === undefined ? { code, message } : { code, message, field };
}

export function isKnownOutcome(value: string): value is NotificationOutcomeBasis {
  return (NOTIFICATION_OUTCOME_BASES as readonly string[]).includes(value);
}

export function isNotificationChannel(value: string): value is NotificationChannel {
  return (NOTIFICATION_CHANNELS as readonly string[]).includes(value);
}

export function isNotificationAudience(value: string): value is NotificationAudience {
  return (NOTIFICATION_AUDIENCES as readonly string[]).includes(value);
}

export function isNotificationPriority(value: string): value is NotificationPriority {
  return (NOTIFICATION_PRIORITIES as readonly string[]).includes(value);
}

/** Recipient policy for the reference sandbox (D16 open). */
export function sandboxRecipientError(recipient: string): NotificationServiceError | null {
  if (recipient.length < 3 || recipient.length > 254) {
    return fail(
      "recipient_blocked",
      "A recipient reference must be 3-254 characters.",
      "recipient_reference"
    );
  }
  if (!SANDBOX_RECIPIENT_PATTERN.test(recipient)) {
    return fail(
      "recipient_blocked",
      "Only synthetic recipients under example.test are accepted in the notification sandbox (D16 open).",
      "recipient_reference"
    );
  }
  return null;
}

/**
 * Reviewed B27a decision: a provisional outcome must not contact a customer.
 * The staff operational message is the safe path until D16 defines the customer
 * wording and consent basis.
 */
export function provisionalContactError(
  audience: NotificationAudience,
  outcomeBasis: NotificationOutcomeBasis
): NotificationServiceError | null {
  if (outcomeBasis === "PROVISIONAL" && audience === "CUSTOMER") {
    return fail(
      "provisional_contact_refused",
      "A provisional/unknown outcome must not contact a customer; use a staff notification (D16 open).",
      "outcome_basis"
    );
  }
  return null;
}

/**
 * The invariant checks the store and any future worker share. The route checks
 * shapes; this checks meaning. It deliberately does not resolve the template.
 */
export function createNotificationError(
  request: CreateNotificationRequest,
  at: string
): NotificationServiceError | null {
  if (!TEMPLATE_KEY_PATTERN.test(request.templateKey)) {
    return fail(
      "template_not_found",
      "template_key must be a dotted lowercase key such as request.decision.approved.",
      "template_key"
    );
  }
  if (!isNotificationChannel(request.channel)) {
    return fail("template_not_found", "channel is not supported.", "channel");
  }
  if (!isNotificationAudience(request.audience)) {
    return fail("template_not_found", "audience is not supported.", "audience");
  }
  if (!isKnownOutcome(request.outcomeBasis)) {
    return fail("template_not_found", "outcome_basis is not supported.", "outcome_basis");
  }
  if (!LOCALE_PATTERN.test(request.locale)) {
    return fail("template_not_found", "locale is not supported.", "locale");
  }
  if (
    request.variables === null ||
    typeof request.variables !== "object" ||
    Array.isArray(request.variables)
  ) {
    return fail("variable_invalid", "variables must be an object of string values.", "variables");
  }
  if (Object.keys(request.variables).length > TEMPLATE_VARIABLE_MAX) {
    return fail(
      "variable_invalid",
      `variables must contain at most ${TEMPLATE_VARIABLE_MAX} entries.`,
      "variables"
    );
  }
  if (!BUSINESS_REFERENCE_TYPE_PATTERN.test(request.businessReferenceType)) {
    return fail(
      "template_invalid",
      "business_reference_type must be an uppercase code such as OPERATIONAL_REQUEST.",
      "business_reference_type"
    );
  }
  if (!UUID_PATTERN.test(request.businessReferenceId)) {
    return fail(
      "template_invalid",
      "business_reference_id must be a UUID.",
      "business_reference_id"
    );
  }
  if (!isNotificationPriority(request.priority)) {
    return fail("template_invalid", "priority is not supported.", "priority");
  }
  if (!CORRELATION_ID_PATTERN.test(request.correlationId)) {
    return fail(
      "template_invalid",
      "correlation_id must be 1-128 safe characters.",
      "correlation_id"
    );
  }
  if (request.expiresAt !== null) {
    if (!ISO_UTC.test(request.expiresAt) || Number.isNaN(Date.parse(request.expiresAt))) {
      return fail("expired", "expires_at must be an ISO-8601 UTC timestamp.", "expires_at");
    }
    if (Date.parse(request.expiresAt) <= Date.parse(at)) {
      return fail("expired", "expires_at must be in the future.", "expires_at");
    }
  }

  const provisional = provisionalContactError(request.audience, request.outcomeBasis);
  if (provisional !== null) return provisional;

  return sandboxRecipientError(request.recipientReference);
}

function placeholdersIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    found.push(match[1] as string);
  }
  return found;
}

/**
 * A template is valid only when its declared variables and its placeholders are
 * exactly the same set, and no stray braces remain. This prevents a published
 * version from rendering with an unfilled hole.
 */
export function templateDefinitionError(
  definition: NotificationTemplateDefinition
): NotificationServiceError | null {
  const variables = definition.variables;
  if (variables.length > TEMPLATE_VARIABLE_MAX) {
    return fail("template_invalid", "A template may declare at most 20 variables.");
  }
  const declared = new Set<string>();
  for (const name of variables) {
    if (!TEMPLATE_VARIABLE_NAME_PATTERN.test(name)) {
      return fail("template_invalid", `Template variable '${name}' has an invalid name.`);
    }
    if (declared.has(name)) {
      return fail("template_invalid", `Template variable '${name}' is declared twice.`);
    }
    declared.add(name);
  }

  const used = new Set([...placeholdersIn(definition.subject), ...placeholdersIn(definition.body)]);
  for (const name of used) {
    if (!declared.has(name)) {
      return fail("template_invalid", `Template placeholder '${name}' is not declared.`);
    }
  }
  for (const name of declared) {
    if (!used.has(name)) {
      return fail("template_invalid", `Template variable '${name}' is never used.`);
    }
  }

  const afterSubject = definition.subject.replace(PLACEHOLDER, "");
  const afterBody = definition.body.replace(PLACEHOLDER, "");
  if (afterSubject.includes("{{") || afterSubject.includes("}}")) {
    return fail("template_invalid", "Template subject contains an unclosed placeholder.");
  }
  if (afterBody.includes("{{") || afterBody.includes("}}")) {
    return fail("template_invalid", "Template body contains an unclosed placeholder.");
  }
  if (definition.subject.length < 1 || definition.subject.length > TEMPLATE_SUBJECT_MAX) {
    return fail("template_invalid", "Template subject is outside its bound.");
  }
  if (definition.body.length < 1 || definition.body.length > TEMPLATE_BODY_MAX) {
    return fail("template_invalid", "Template body is outside its bound.");
  }
  return null;
}

export type RenderResult =
  | { ok: true; subject: string; body: string }
  | { ok: false; error: NotificationServiceError };

/**
 * Render a governed template with an exact variable set. Unknown, missing or
 * unsafe values are refused rather than silently blanked.
 */
export function renderNotificationTemplate(
  definition: NotificationTemplateDefinition,
  values: Record<string, string>
): RenderResult {
  const invalid = templateDefinitionError(definition);
  if (invalid !== null) return { ok: false, error: invalid };

  const declared = new Set(definition.variables);
  const supplied = new Set(Object.keys(values));

  const missing = [...declared].filter((name) => !supplied.has(name));
  if (missing.length > 0) {
    return {
      ok: false,
      error: fail(
        "variable_missing",
        `Missing template variables: ${missing.join(", ")}.`,
        `variables.${missing[0]}`
      )
    };
  }

  const unknown = [...supplied].filter((name) => !declared.has(name));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: fail(
        "variable_unknown",
        `Unknown template variables: ${unknown.join(", ")}.`,
        `variables.${unknown[0]}`
      )
    };
  }

  for (const name of definition.variables) {
    const value = values[name];
    if (typeof value !== "string") {
      return {
        ok: false,
        error: fail(
          "variable_invalid",
          `Template variable '${name}' must be a string.`,
          `variables.${name}`
        )
      };
    }
    if (!TEMPLATE_VARIABLE_VALUE_PATTERN.test(value)) {
      return {
        ok: false,
        error: fail(
          "variable_invalid",
          `Template variable '${name}' must be 1-200 safe characters.`,
          `variables.${name}`
        )
      };
    }
  }

  const replace = (text: string): string =>
    text.replace(PLACEHOLDER, (_match, name: string) => values[name] as string);

  const subject = replace(definition.subject);
  const body = replace(definition.body);

  if (subject.length > TEMPLATE_SUBJECT_MAX) {
    return {
      ok: false,
      error: fail("variable_invalid", "The rendered subject is too long.", "subject")
    };
  }
  if (body.length > TEMPLATE_BODY_MAX) {
    return {
      ok: false,
      error: fail("variable_invalid", "The rendered body is too long.", "body")
    };
  }
  if (body.includes("{{") || body.includes("}}")) {
    return {
      ok: false,
      error: fail("template_invalid", "The rendered body contains an unresolved placeholder.")
    };
  }

  return { ok: true, subject, body };
}

/** The only representation the API returns. */
export function maskRecipient(recipient: string): string {
  const at = recipient.indexOf("@");
  if (at <= 0) return "***";
  const local = recipient.slice(0, at);
  const domain = recipient.slice(at + 1);
  if (local.length <= 1) return `***@${domain}`;
  return `${local.slice(0, 1)}***@${domain}`;
}
