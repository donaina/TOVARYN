// Notification API (ticket B27a).
//
// Grounded in docs/06-API/10-Internal_API_Catalog.md §10 and the notification
// contract in docs/06-API/18-Notifications.md.
//
// The boundary follows the audit and case routes: authorization before any read
// or write, an allowlist of body fields, a service seam that can be tested
// without a database, and the standard error envelope. The POST is keyed because
// it creates a durable request and emits an outbox event.
//
// The response never contains the raw recipient, the variable values or the
// rendered body. The raw address is needed by the provider; it is not needed by
// a reader, and returning it would turn a notification query into a contact-data
// query.

import type { Express, Request, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import {
  BUSINESS_REFERENCE_TYPE_PATTERN,
  NOTIFICATION_AUDIENCES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_OUTCOME_BASES,
  NOTIFICATION_PAGE_LIMIT_DEFAULT,
  NOTIFICATION_PAGE_LIMIT_MAX,
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_STATUSES,
  TEMPLATE_KEY_PATTERN,
  TEMPLATE_VARIABLE_MAX,
  type CreateNotificationRequest,
  type NotificationQuery,
  type NotificationService,
  type NotificationServiceError,
  type NotificationView
} from "../domain/notification.js";
import {
  branchScopeDeniedError,
  idempotencyKeyInvalidError,
  idempotencyKeyRequiredError,
  idempotencyKeyReusedError,
  idempotencyRecordExpiredError,
  invalidStateError,
  notificationNotFoundError,
  notificationProvisionalContactRefusedError,
  notificationRecipientBlockedError,
  notificationTemplateInvalidError,
  notificationTemplateNotFoundError,
  permissionDeniedError,
  tenantMismatchError,
  unprovisionedActorError,
  validationError
} from "./errors.js";
import type { ApiError, ErrorDetail } from "./errors.js";
import { correlationIdOf } from "./correlation.js";
import { decodeRequestCursor, encodeRequestCursor, type RequestCursor } from "../domain/request-read.js";
import { requestFingerprint, validateIdempotencyKey } from "../domain/idempotency.js";
import { validateObject } from "./validation.js";
import type { FieldRule } from "./validation.js";

export interface NotificationRoutesOptions {
  verifier: TokenVerifier;
  service: NotificationService;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const LOCALE = /^[a-z]{2}(-[A-Z]{2})?$/;
const VARIABLE_NAME = /^[a-z][a-z0-9_]{0,63}$/;

const CREATE_FIELDS = [
  "template_key",
  "channel",
  "audience",
  "outcome_basis",
  "locale",
  "recipient_reference",
  "variables",
  "business_reference_type",
  "business_reference_id",
  "priority",
  "expires_at"
];

const CREATE_RULES: readonly FieldRule[] = [
  {
    field: "template_key",
    required: true,
    type: "string",
    maxLength: 200,
    pattern: TEMPLATE_KEY_PATTERN,
    patternMessage: "template_key must be a dotted lowercase key such as request.decision.approved."
  },
  { field: "channel", required: true, type: "string", oneOf: NOTIFICATION_CHANNELS },
  { field: "audience", required: true, type: "string", oneOf: NOTIFICATION_AUDIENCES },
  { field: "outcome_basis", required: true, type: "string", oneOf: NOTIFICATION_OUTCOME_BASES },
  {
    field: "locale",
    type: "string",
    maxLength: 5,
    pattern: LOCALE,
    patternMessage: "locale must look like en or en-GB."
  },
  {
    field: "recipient_reference",
    required: true,
    type: "string",
    maxLength: 254
  },
  {
    field: "business_reference_type",
    required: true,
    type: "string",
    pattern: BUSINESS_REFERENCE_TYPE_PATTERN,
    patternMessage: "business_reference_type must be an uppercase code such as OPERATIONAL_REQUEST."
  },
  {
    field: "business_reference_id",
    required: true,
    type: "string",
    pattern: UUID,
    patternMessage: "business_reference_id must be a UUID."
  },
  { field: "priority", type: "string", oneOf: NOTIFICATION_PRIORITIES },
  {
    field: "expires_at",
    type: "string",
    pattern: ISO_UTC,
    patternMessage: "expires_at must be an ISO-8601 UTC timestamp."
  }
];

function unknownKeys(body: unknown, allowed: readonly string[]): ErrorDetail[] {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return [];
  const allowedSet = new Set(allowed);
  return Object.keys(body as Record<string, unknown>)
    .filter((key) => !allowedSet.has(key))
    .map((key) => ({ field: key, code: "unknown_field", message: `${key} is not a supported field.` }));
}

function parseVariables(body: unknown): Record<string, string> | ErrorDetail[] {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return [{ field: "variables", code: "invalid", message: "variables must be an object of string values." }];
  }

  const entries = Object.entries(body as Record<string, unknown>);
  if (entries.length > TEMPLATE_VARIABLE_MAX) {
    return [
      {
        field: "variables",
        code: "too_many",
        message: `variables must contain at most ${TEMPLATE_VARIABLE_MAX} entries.`
      }
    ];
  }

  const errors: ErrorDetail[] = [];
  const values: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (!VARIABLE_NAME.test(name)) {
      errors.push({ field: `variables.${name}`, code: "invalid_format", message: "Variable names must be lowercase snake_case." });
      continue;
    }
    if (typeof value !== "string") {
      errors.push({ field: `variables.${name}`, code: "must_be_string", message: `${name} must be a string.` });
      continue;
    }
    if (value.length < 1 || value.length > 200) {
      errors.push({ field: `variables.${name}`, code: "invalid_length", message: `${name} must be 1-200 characters.` });
      continue;
    }
    values[name] = value;
  }

  return errors.length === 0 ? values : errors;
}

function parseCreateBody(req: Request, correlationId: string): CreateNotificationRequest | ErrorDetail[] {
  const body: unknown = req.body ?? {};
  const errors = [...unknownKeys(body, CREATE_FIELDS), ...validateObject(body, CREATE_RULES)];

  const source = (body !== null && typeof body === "object" && !Array.isArray(body)
    ? body
    : {}) as Record<string, unknown>;

  const variables = parseVariables(source.variables);
  if (Array.isArray(variables)) {
    errors.push(...variables);
  }

  if (errors.length > 0) return errors;

  return {
    templateKey: source.template_key as string,
    channel: source.channel as CreateNotificationRequest["channel"],
    audience: source.audience as CreateNotificationRequest["audience"],
    outcomeBasis: source.outcome_basis as CreateNotificationRequest["outcomeBasis"],
    locale: (source.locale as string | undefined) ?? "en",
    recipientReference: source.recipient_reference as string,
    variables: variables as Record<string, string>,
    businessReferenceType: source.business_reference_type as string,
    businessReferenceId: source.business_reference_id as string,
    priority: (source.priority as CreateNotificationRequest["priority"] | undefined) ?? "NORMAL",
    expiresAt: (source.expires_at as string | undefined) ?? null,
    correlationId
  };
}

type IdempotencyRead =
  | { ok: true; value: { key: string; operation: string; fingerprint: string; at: string } }
  | { ok: false; error: ApiError };

function readIdempotency(req: Request, operation: string, payload: unknown): IdempotencyRead {
  const validated = validateIdempotencyKey(req.header("idempotency-key"));
  if (!validated.ok) {
    return {
      ok: false,
      error:
        validated.error.code === "idempotency_key_required"
          ? idempotencyKeyRequiredError()
          : idempotencyKeyInvalidError(validated.error.message)
    };
  }

  const at = new Date().toISOString();
  return {
    ok: true,
    value: { key: validated.key, operation, fingerprint: requestFingerprint(payload), at }
  };
}

// ── Wire mapping ─────────────────────────────────────────────────────────────

function deliveryToWire(delivery: NotificationView["deliveries"][number]): Record<string, unknown> {
  return {
    attempt: delivery.attemptNumber,
    provider: delivery.provider,
    status: delivery.status,
    provider_reference: delivery.providerReference,
    error_code: delivery.errorCode,
    error_message: delivery.errorMessage,
    accepted_at: delivery.acceptedAt,
    failed_at: delivery.failedAt,
    created_at: delivery.createdAt
  };
}

function toWire(view: NotificationView): Record<string, unknown> {
  return {
    id: view.notificationId,
    tenant_id: view.tenantId,
    channel: view.channel,
    audience: view.audience,
    outcome_basis: view.outcomeBasis,
    recipient_masked: view.recipientMasked,
    template_key: view.templateKey,
    template_version: view.templateVersion,
    status: view.status,
    priority: view.priority,
    business_reference: {
      type: view.businessReferenceType,
      id: view.businessReferenceId
    },
    expires_at: view.expiresAt,
    attempt_count: view.attemptCount,
    last_error: view.lastError,
    correlation_id: view.correlationId,
    created_by_subject: view.createdBySubject,
    created_at: view.createdAt,
    updated_at: view.updatedAt,
    accepted_at: view.acceptedAt,
    delivered_at: view.deliveredAt,
    failed_at: view.failedAt,
    expired_at: view.expiredAt,
    cancelled_at: view.cancelledAt,
    deliveries: view.deliveries.map(deliveryToWire),
    receipt:
      view.receipt === null
        ? null
        : {
            status: view.receipt.status,
            provider_reference: view.receipt.providerReference,
            received_at: view.receipt.receivedAt,
            recorded_at: view.receipt.recordedAt
          }
  };
}

// ── Error mapping ────────────────────────────────────────────────────────────

function toApiError(error: NotificationServiceError): ApiError {
  switch (error.code) {
    case "missing_permission":
      return permissionDeniedError("notification.send");
    case "tenant_mismatch":
      return tenantMismatchError();
    case "out_of_scope_branch":
      return branchScopeDeniedError();
    case "not_found":
      return notificationNotFoundError();
    case "template_not_found":
      return notificationTemplateNotFoundError();
    case "template_invalid":
      return notificationTemplateInvalidError(error.message);
    case "variable_missing":
    case "variable_unknown":
    case "variable_invalid":
      return validationError([
        {
          field: error.field ?? "variables",
          code: error.code,
          message: error.message
        }
      ]);
    case "recipient_blocked":
      return notificationRecipientBlockedError(error.message);
    case "provisional_contact_refused":
      return notificationProvisionalContactRefusedError();
    case "scheduled_unsupported":
    case "expired":
    case "receipt_invalid":
      return validationError([
        { field: error.field ?? "request", code: error.code, message: error.message }
      ]);
    case "unknown_actor":
      return unprovisionedActorError();
    case "invalid_state":
      return invalidStateError(error.message);
    case "idempotency_conflict":
      return idempotencyKeyReusedError();
    case "idempotency_expired":
      return idempotencyRecordExpiredError();
    case "idempotency_in_progress":
    case "unknown_outcome":
    default:
      return invalidStateError(error.message);
  }
}

const NOTIFICATION_ID_INVALID: readonly ErrorDetail[] = [
  { field: "notificationId", code: "invalid_format", message: "notificationId must be a UUID." }
];

const LIST_FIELDS = ["status", "business_reference_id", "limit", "cursor"];

function parseListQuery(req: Request): Omit<NotificationQuery, "tenantId"> | ErrorDetail[] {
  const q = req.query as Record<string, unknown>;
  const errors = unknownKeys(q, LIST_FIELDS);
  const invalid = (field: string, message: string) => errors.push({ field, code: "invalid", message });
  const text = (field: string): string | undefined => {
    const value = q[field];
    if (value === undefined || typeof value === "string") return value;
    invalid(field, `${field} may be given once.`);
    return undefined;
  };

  const status = text("status");
  if (status !== undefined && !(NOTIFICATION_STATUSES as readonly string[]).includes(status)) {
    invalid("status", `status must be one of ${NOTIFICATION_STATUSES.join(", ")}.`);
  }
  const reference = text("business_reference_id");
  if (reference !== undefined && !UUID.test(reference)) invalid("business_reference_id", "business_reference_id must be a UUID.");

  const limitRaw = text("limit");
  const limit = limitRaw === undefined ? NOTIFICATION_PAGE_LIMIT_DEFAULT : /^\d{1,4}$/.test(limitRaw) ? Number(limitRaw) : 0;
  if (limit < 1 || limit > NOTIFICATION_PAGE_LIMIT_MAX) invalid("limit", `limit must be between 1 and ${NOTIFICATION_PAGE_LIMIT_MAX}.`);

  const cursorRaw = text("cursor");
  let cursor: RequestCursor | null = null;
  if (cursorRaw !== undefined) {
    cursor = decodeRequestCursor(cursorRaw);
    if (cursor === null) invalid("cursor", "cursor is not valid.");
  }

  if (errors.length > 0) return errors;
  return {
    limit,
    cursor,
    ...(status === undefined ? {} : { status: status as NotificationQuery["status"] }),
    ...(reference === undefined ? {} : { businessReferenceId: reference })
  };
}

// ── Routes ───────────────────────────────────────────────────────────────────

export function mountNotificationRoutes(app: Express, options: NotificationRoutesOptions): void {
  const { verifier, service, onAuthDenied } = options;
  const base = "/api/v1/tenants/:tenantId/notifications";

  const create: RequestHandler = (req, res, next) => {
    void (async () => {
      const correlationId = correlationIdOf(res);
      if (correlationId === null) throw new Error("notification route reached without a correlation id");

      const parsed = parseCreateBody(req, correlationId);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("notification route reached without a principal");

      const tenantId = req.params.tenantId as string;
      const idem = readIdempotency(req, "notification.send", {
        tenant_id: tenantId,
        body: req.body ?? {}
      });
      if (!idem.ok) {
        next(idem.error);
        return;
      }

      const result = await service.create(principal, tenantId, parsed, idem.value);
      if (!result.ok) {
        next(toApiError(result.error));
        return;
      }

      res.status(result.replayed === true ? 200 : 201).json(toWire(result.view));
    })().catch(next);
  };

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const notificationId = req.params.notificationId;
      if (typeof notificationId !== "string" || !UUID.test(notificationId)) {
        next(validationError([...NOTIFICATION_ID_INVALID]));
        return;
      }

      const view = await service.get(req.params.tenantId as string, notificationId);
      if (view === null) {
        next(notificationNotFoundError());
        return;
      }
      res.json(toWire(view));
    })().catch(next);
  };

  const readList: RequestHandler = (req, res, next) => {
    void (async () => {
      const parsed = parseListQuery(req);
      if (Array.isArray(parsed)) {
        next(validationError(parsed));
        return;
      }
      const page = await service.list({ tenantId: req.params.tenantId as string, ...parsed });
      res.json({
        data: page.views.map(toWire),
        page: {
          limit: parsed.limit,
          next_cursor: page.nextCursor === null ? null : encodeRequestCursor(page.nextCursor),
          has_more: page.nextCursor !== null
        }
      });
    })().catch(next);
  };

  app.get(base, ...protect(verifier, "notification.view", { tenantParam: "tenantId", onDenied: onAuthDenied }), readList);
  app.post(base, ...protect(verifier, "notification.send", { tenantParam: "tenantId", onDenied: onAuthDenied }), create);
  app.get(
    `${base}/:notificationId`,
    ...protect(verifier, "notification.view", { tenantParam: "tenantId", onDenied: onAuthDenied }),
    readOne
  );
}
