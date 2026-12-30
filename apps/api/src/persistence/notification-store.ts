// Notification store (ticket B27a).
//
// The write path is the important part:
//
//   POST /notifications
//     -> validate intent (template, variables, recipient, provisional policy)
//     -> INSERT notification_request       (QUEUED)
//     -> INSERT outbox_event               (notification.request.created)
//     -> INSERT audit_event                (notification.requested)
//     -> COMMIT
//
// All four happen on one `PoolClient` inside the idempotency claim's transaction
// (docs/06-API/05-Idempotency.md §32). A crash therefore cannot leave a
// notification without an intent record, an audit event without the effect, or
// an outbox event for a request that never existed.
//
// Delivery is not performed here. The dispatcher claims the outbox event and
// writes an immutable attempt; a later receipt is a separate fact, so provider
// acceptance can never be mistaken for recipient delivery (BANKOS-NOT-171).
//
// The raw recipient is stored because the provider needs it, but it is masked
// before it leaves this module. Sensitive content is not copied into audit
// metadata or the event payload.

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { Principal } from "../auth/model.js";
import { actorTypeForIdentityKind } from "../domain/audit.js";
import {
  authorizeNotificationSend,
  createNotificationError,
  NOTIFICATION_PAGE_LIMIT_MAX,
  maskRecipient,
  renderNotificationTemplate,
  type CreateNotificationRequest,
  type NotificationChannel,
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  type NotificationIdempotency,
  type NotificationOutcome,
  type NotificationPriority,
  type NotificationQuery,
  type NotificationReceipt,
  type NotificationReceiptOutcome,
  type NotificationReceiptStatus,
  type NotificationService,
  type NotificationServiceError,
  type NotificationStatus,
  type NotificationTemplateDefinition,
  type NotificationView,
  type NotificationViewPage,
  type RecordNotificationReceiptRequest
} from "../domain/notification.js";
import { appendAuditEvent } from "./audit-store.js";
import { enqueueEvent } from "./outbox-store.js";
import { withIdempotency, type IdempotencyClaim } from "./idempotency-store.js";

/** A domain refusal carried as an exception so the transaction rolls back. */
export class NotificationRuleError extends Error {
  constructor(readonly detail: NotificationServiceError) {
    super(detail.message);
    this.name = "NotificationRuleError";
  }
}

interface Queryable {
  query(_text: string, _values?: unknown[]): Promise<{ rows: unknown[] }>;
}

async function safeRollback(client: PoolClient): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // The connection is unusable; the original error is the useful one.
  }
}

async function runInTransaction<T>(
  pool: Pool,
  work: (_client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await safeRollback(client);
    throw error;
  } finally {
    client.release();
  }
}

async function staffIdFor(
  client: PoolClient,
  tenantId: string,
  subject: string
): Promise<string> {
  const { rows } = await client.query(
    `SELECT id FROM staff_user WHERE tenant_id = $1 AND external_subject = $2`,
    [tenantId, subject]
  );
  const row = rows[0] as { id: string } | undefined;
  if (row === undefined) {
    throw new NotificationRuleError({
      code: "unknown_actor",
      message: "The authenticated subject has no staff record in this tenant."
    });
  }
  return row.id;
}

function actorOf(principal: Principal) {
  return { type: actorTypeForIdentityKind(principal.kind), id: principal.subject };
}

// ── Template resolution ──────────────────────────────────────────────────────

interface TemplateRow {
  template_version_id: string;
  template_key: string;
  channel: string;
  audience: string;
  outcome_basis: string;
  locale: string;
  version: number;
  subject: string;
  body: string;
  variables: unknown;
}

interface ResolvedTemplate {
  templateVersionId: string;
  definition: NotificationTemplateDefinition;
}

async function resolveTemplate(
  db: Queryable,
  request: CreateNotificationRequest
): Promise<ResolvedTemplate> {
  const { rows } = await db.query(
    `SELECT v.id AS template_version_id, t.template_key, t.channel, t.audience,
            t.outcome_basis, t.locale, v.version, v.subject, v.body, v.variables
       FROM notification_template t
       JOIN notification_template_version v ON v.template_id = t.id
      WHERE t.template_key = $1
        AND t.channel = $2
        AND t.audience = $3
        AND t.outcome_basis = $4
        AND t.locale = $5
        AND t.status = 'PUBLISHED'
        AND v.status = 'PUBLISHED'
        AND v.version = t.current_version
      LIMIT 1`,
    [
      request.templateKey,
      request.channel,
      request.audience,
      request.outcomeBasis,
      request.locale
    ]
  );

  const row = rows[0] as TemplateRow | undefined;
  if (row === undefined) {
    throw new NotificationRuleError({
      code: "template_not_found",
      message: "No published template matches that key, channel, audience, outcome and locale.",
      field: "template_key"
    });
  }

  const variables = Array.isArray(row.variables)
    ? row.variables.filter((value): value is string => typeof value === "string")
    : [];
  if (variables.length !== (row.variables as unknown[] | null)?.length) {
    throw new NotificationRuleError({
      code: "template_invalid",
      message: "The template's variable declaration is invalid."
    });
  }

  return {
    templateVersionId: row.template_version_id,
    definition: {
      templateKey: row.template_key,
      channel: row.channel as NotificationChannel,
      audience: row.audience as CreateNotificationRequest["audience"],
      outcomeBasis: row.outcome_basis as CreateNotificationRequest["outcomeBasis"],
      locale: row.locale,
      version: row.version,
      subject: row.subject,
      body: row.body,
      variables
    }
  };
}

// ── Read mapping ─────────────────────────────────────────────────────────────

interface NotificationRow {
  id: string;
  tenant_id: string;
  channel: string;
  audience: string;
  outcome_basis: string;
  recipient_reference: string;
  template_key: string;
  template_version: number;
  status: string;
  priority: string;
  business_reference_type: string;
  business_reference_id: string;
  expires_at: Date | null;
  attempt_count: number;
  last_error: string | null;
  correlation_id: string;
  created_by_subject: string;
  created_at: Date;
  updated_at: Date;
  accepted_at: Date | null;
  delivered_at: Date | null;
  failed_at: Date | null;
  expired_at: Date | null;
  cancelled_at: Date | null;
}

interface DeliveryRow {
  id: string;
  notification_id: string;
  attempt_number: number;
  provider: string;
  status: string;
  provider_reference: string | null;
  error_code: string | null;
  error_message: string | null;
  accepted_at: Date | null;
  failed_at: Date | null;
  created_at: Date;
}

interface ReceiptRow {
  id: string;
  notification_id: string;
  provider_reference: string;
  status: string;
  received_at: Date;
  recorded_at: Date;
}

function toDelivery(row: DeliveryRow): NotificationDelivery {
  return {
    deliveryId: row.id,
    notificationId: row.notification_id,
    attemptNumber: row.attempt_number,
    provider: row.provider,
    status: row.status as NotificationDeliveryStatus,
    providerReference: row.provider_reference,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    acceptedAt: row.accepted_at === null ? null : row.accepted_at.toISOString(),
    failedAt: row.failed_at === null ? null : row.failed_at.toISOString(),
    createdAt: row.created_at.toISOString()
  };
}

function toReceipt(row: ReceiptRow): NotificationReceipt {
  return {
    receiptId: row.id,
    notificationId: row.notification_id,
    providerReference: row.provider_reference,
    status: row.status as NotificationReceiptStatus,
    receivedAt: row.received_at.toISOString(),
    recordedAt: row.recorded_at.toISOString()
  };
}

const VIEW_SELECT = `
SELECT n.id, n.tenant_id, n.channel, n.audience, n.outcome_basis,
       n.recipient_reference, n.template_key, n.status, n.priority,
       n.business_reference_type, n.business_reference_id, n.expires_at,
       n.attempt_count, n.last_error, n.correlation_id, n.created_at,
       n.updated_at, n.accepted_at, n.delivered_at, n.failed_at,
       n.expired_at, n.cancelled_at,
       v.version AS template_version,
       creator.external_subject AS created_by_subject
  FROM notification_request n
  JOIN notification_template_version v ON v.id = n.template_version_id
  JOIN staff_user creator ON creator.id = n.created_by`;

async function loadView(
  db: Queryable,
  tenantId: string,
  notificationId: string
): Promise<NotificationView | null> {
  const { rows } = await db.query(`${VIEW_SELECT} WHERE n.id = $1 AND n.tenant_id = $2`, [notificationId, tenantId]);
  return (await toViews(db, rows as NotificationRow[]))[0] ?? null;
}

/** Adds each notification's attempts and latest receipt, keeping the order. */
async function toViews(db: Queryable, rows: NotificationRow[]): Promise<NotificationView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);

  const deliveries = await db.query(
    `SELECT id, notification_id, attempt_number, provider, status,
            provider_reference, error_code, error_message, accepted_at,
            failed_at, created_at
       FROM notification_delivery
      WHERE notification_id = ANY($1::uuid[])
      ORDER BY attempt_number`,
    [ids]
  );

  const receipts = await db.query(
    `SELECT DISTINCT ON (notification_id)
            id, notification_id, provider_reference, status, received_at, recorded_at
       FROM notification_receipt
      WHERE notification_id = ANY($1::uuid[])
      ORDER BY notification_id, recorded_at DESC, id DESC`,
    [ids]
  );

  return rows.map((row) => toView(
    row,
    (deliveries.rows as DeliveryRow[]).filter((d) => d.notification_id === row.id),
    (receipts.rows as ReceiptRow[]).find((r) => r.notification_id === row.id)
  ));
}

function toView(row: NotificationRow, deliveries: DeliveryRow[], receiptRow: ReceiptRow | undefined): NotificationView {
  return {
    notificationId: row.id,
    tenantId: row.tenant_id,
    channel: row.channel as NotificationChannel,
    audience: row.audience as CreateNotificationRequest["audience"],
    outcomeBasis: row.outcome_basis as CreateNotificationRequest["outcomeBasis"],
    recipientMasked: maskRecipient(row.recipient_reference),
    templateKey: row.template_key,
    templateVersion: row.template_version,
    status: row.status as NotificationStatus,
    priority: row.priority as NotificationPriority,
    businessReferenceType: row.business_reference_type,
    businessReferenceId: row.business_reference_id,
    expiresAt: row.expires_at === null ? null : row.expires_at.toISOString(),
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    correlationId: row.correlation_id,
    createdBySubject: row.created_by_subject,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    acceptedAt: row.accepted_at === null ? null : row.accepted_at.toISOString(),
    deliveredAt: row.delivered_at === null ? null : row.delivered_at.toISOString(),
    failedAt: row.failed_at === null ? null : row.failed_at.toISOString(),
    expiredAt: row.expired_at === null ? null : row.expired_at.toISOString(),
    cancelledAt: row.cancelled_at === null ? null : row.cancelled_at.toISOString(),
    deliveries: deliveries.map(toDelivery),
    receipt: receiptRow === undefined ? null : toReceipt(receiptRow)
  };
}

// ── Idempotency ──────────────────────────────────────────────────────────────

function claimFor(
  principal: Principal,
  tenantId: string,
  idempotency: NotificationIdempotency
): IdempotencyClaim {
  return {
    tenantId,
    // §7 scope is the authenticated client, not the user. A token without
    // `azp` falls back to the subject, a narrower partition that cannot collide.
    scope: principal.clientId ?? principal.subject,
    operation: idempotency.operation,
    key: idempotency.key,
    fingerprint: idempotency.fingerprint,
    // D11/D15 are open: retaining is safer than inventing a window.
    expiresAt: null,
    at: idempotency.at
  };
}

function idempotencyFailure(
  outcome: "conflict" | "expired" | "in_progress" | "unknown_outcome" | "vanished"
): NotificationServiceError {
  switch (outcome) {
    case "conflict":
      return {
        code: "idempotency_conflict",
        message: "This Idempotency-Key was already used for a different request."
      };
    case "expired":
      return {
        code: "idempotency_expired",
        message: "This Idempotency-Key is past its retention window. Generate a new key."
      };
    case "in_progress":
      return {
        code: "idempotency_in_progress",
        message: "A request with this Idempotency-Key is still in progress."
      };
    default:
      return {
        code: "unknown_outcome",
        message: "The original request's outcome is unknown; resolve it by enquiry before retrying."
      };
  }
}

// ── Create ───────────────────────────────────────────────────────────────────

async function createInClient(
  client: PoolClient,
  principal: Principal,
  tenantId: string,
  request: CreateNotificationRequest,
  at: string
): Promise<NotificationView> {
  // Authorization is re-checked here, not only in `protect`, so a future worker
  // or internal caller cannot bypass the capability by calling the store.
  const decision = authorizeNotificationSend(principal, tenantId);
  if (!decision.allowed) {
    throw new NotificationRuleError({
      code: decision.reason,
      message:
        decision.reason === "tenant_mismatch"
          ? "The requested tenant does not match the authenticated principal."
          : "Not authorized to request a notification."
    });
  }

  const invalid = createNotificationError(request, at);
  if (invalid !== null) throw new NotificationRuleError(invalid);

  const createdBy = await staffIdFor(client, tenantId, principal.subject);
  const resolved = await resolveTemplate(client, request);
  const rendered = renderNotificationTemplate(resolved.definition, request.variables);
  if (!rendered.ok) throw new NotificationRuleError(rendered.error);

  const notificationId = randomUUID();
  const expiresAt = request.expiresAt === null ? null : new Date(request.expiresAt);

  await client.query(
    `INSERT INTO notification_request
       (id, tenant_id, channel, audience, outcome_basis, recipient_reference,
        template_version_id, template_key, status, priority, business_reference_type,
        business_reference_id, variables, scheduled_at, expires_at, correlation_id,
        created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'QUEUED', $9, $10, $11, $12,
             NULL, $13, $14, $15, $16, $16)`,
    [
      notificationId,
      tenantId,
      request.channel,
      request.audience,
      request.outcomeBasis,
      request.recipientReference,
      resolved.templateVersionId,
      request.templateKey,
      request.priority,
      request.businessReferenceType,
      request.businessReferenceId,
      JSON.stringify(request.variables),
      expiresAt,
      request.correlationId,
      createdBy,
      new Date(at)
    ]
  );

  await enqueueEvent(client, {
    tenantId,
    aggregateType: "NOTIFICATION",
    aggregateId: notificationId,
    eventType: "notification.request.created",
    eventVersion: "1.0",
    producer: "tovaryn-api",
    occurredAt: at,
    correlationId: request.correlationId,
    payload: {
      notification_id: notificationId,
      channel: request.channel,
      audience: request.audience,
      outcome_basis: request.outcomeBasis,
      template_key: request.templateKey,
      business_reference_type: request.businessReferenceType,
      business_reference_id: request.businessReferenceId
    }
  });

  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId,
    eventType: "BUSINESS_CONTROL",
    action: "notification.requested",
    outcome: "SUCCEEDED",
    actor: actorOf(principal),
    resourceType: "NOTIFICATION",
    resourceId: notificationId,
    sourceModule: "tovaryn-api",
    occurredAt: at,
    correlationId: request.correlationId,
    // No recipient and no variable values: audit is not a second content store.
    metadata: {
      template_key: request.templateKey,
      template_version: resolved.definition.version,
      channel: request.channel,
      audience: request.audience,
      outcome_basis: request.outcomeBasis,
      priority: request.priority
    }
  });

  const view = await loadView(client, tenantId, notificationId);
  if (view === null) throw new Error("inserted notification could not be read back");
  return view;
}

// ── Receipts ─────────────────────────────────────────────────────────────────

const RECEIPT_REFERENCE = /^[A-Za-z0-9._:-]{1,200}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
// Kept local so the store owns the schema-facing vocabulary check.
const NotificationReceiptStatusValues = ["DELIVERED", "FAILED"] as const;

function receiptInputError(request: RecordNotificationReceiptRequest): NotificationServiceError | null {
  if (!RECEIPT_REFERENCE.test(request.providerReference)) {
    return {
      code: "receipt_invalid",
      message: "provider_reference must be 1-200 safe characters.",
      field: "provider_reference"
    };
  }
  if (!(NotificationReceiptStatusValues as readonly string[]).includes(request.status)) {
    return {
      code: "receipt_invalid",
      message: "status must be DELIVERED or FAILED.",
      field: "status"
    };
  }
  if (!ISO_UTC.test(request.receivedAt) || Number.isNaN(Date.parse(request.receivedAt))) {
    return {
      code: "receipt_invalid",
      message: "received_at must be an ISO-8601 UTC timestamp.",
      field: "received_at"
    };
  }
  return null;
}

async function recordReceiptInClient(
  client: PoolClient,
  tenantId: string,
  notificationId: string,
  request: RecordNotificationReceiptRequest
): Promise<NotificationView> {
  const invalid = receiptInputError(request);
  if (invalid !== null) throw new NotificationRuleError(invalid);

  const { rows } = await client.query(
    `SELECT status FROM notification_request
      WHERE id = $1 AND tenant_id = $2
      FOR UPDATE`,
    [notificationId, tenantId]
  );
  const row = rows[0] as { status: string } | undefined;
  if (row === undefined) {
    throw new NotificationRuleError({
      code: "not_found",
      message: "The requested notification was not found."
    });
  }

  const existing = await client.query(
    `SELECT id FROM notification_receipt
      WHERE notification_id = $1 AND provider_reference = $2`,
    [notificationId, request.providerReference]
  );
  if (existing.rows.length > 0) {
    const view = await loadView(client, tenantId, notificationId);
    if (view === null) throw new Error("receipted notification could not be read back");
    return view;
  }

  if (row.status !== "PROVIDER_ACCEPTED") {
    throw new NotificationRuleError({
      code: "invalid_state",
      message: "A receipt can only be recorded after the provider accepted the notification."
    });
  }

  const recordedAt = new Date().toISOString();
  await client.query(
    `INSERT INTO notification_receipt
       (id, notification_id, provider_reference, status, received_at, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      randomUUID(),
      notificationId,
      request.providerReference,
      request.status,
      new Date(request.receivedAt),
      new Date(recordedAt)
    ]
  );

  const delivered = request.status === "DELIVERED";
  await client.query(
    `UPDATE notification_request
        SET status = $2,
            delivered_at = CASE WHEN $3::boolean THEN $4 ELSE delivered_at END,
            failed_at = CASE WHEN $3::boolean THEN failed_at ELSE $4 END,
            last_error = CASE WHEN $3::boolean THEN NULL ELSE 'provider reported delivery failure' END,
            updated_at = $5
      WHERE id = $1 AND tenant_id = $6`,
    [
      notificationId,
      delivered ? "DELIVERED" : "FAILED",
      delivered,
      new Date(request.receivedAt),
      new Date(recordedAt),
      tenantId
    ]
  );

  const view = await loadView(client, tenantId, notificationId);
  if (view === null) throw new Error("receipted notification could not be read back");
  return view;
}

// ── Service ──────────────────────────────────────────────────────────────────

export function createNotificationService(pool: Pool): NotificationService {
  async function create(
    principal: Principal,
    tenantId: string,
    request: CreateNotificationRequest,
    idempotency?: NotificationIdempotency
  ): Promise<NotificationOutcome> {
    try {
      if (idempotency === undefined) {
        const view = await runInTransaction(pool, (client) =>
          createInClient(client, principal, tenantId, request, new Date().toISOString())
        );
        return { ok: true, view };
      }

      let created: NotificationView | undefined;
      const outcome = await withIdempotency(
        pool,
        claimFor(principal, tenantId, idempotency),
        async (client) => {
          created = await createInClient(
            client,
            principal,
            tenantId,
            request,
            idempotency.at
          );
          return { requestId: null, responseReference: created.notificationId };
        }
      );

      if (outcome.outcome === "created") {
        if (created !== undefined) return { ok: true, view: created };
        return {
          ok: false,
          error: { code: "unknown_outcome", message: "The idempotency outcome could not be determined." }
        };
      }

      if (outcome.outcome === "replayed") {
        if (outcome.responseReference === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed notification was not found." } };
        }
        const view = await loadView(pool, tenantId, outcome.responseReference);
        if (view === null) {
          return { ok: false, error: { code: "not_found", message: "The replayed notification was not found." } };
        }
        return { ok: true, view, replayed: true };
      }

      return { ok: false, error: idempotencyFailure(outcome.outcome) };
    } catch (error) {
      if (error instanceof NotificationRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  async function get(tenantId: string, notificationId: string): Promise<NotificationView | null> {
    return loadView(pool, tenantId, notificationId);
  }

  async function list(query: NotificationQuery): Promise<NotificationViewPage> {
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > NOTIFICATION_PAGE_LIMIT_MAX) {
      throw new RangeError(`notification limit must be between 1 and ${NOTIFICATION_PAGE_LIMIT_MAX}`);
    }
    // One row more than asked for says whether there is another page.
    const { rows } = await pool.query(
      `${VIEW_SELECT}
        WHERE n.tenant_id = $1
          AND ($2::text IS NULL OR n.status = $2)
          AND ($3::uuid IS NULL OR n.business_reference_id = $3)
          AND ($4::timestamptz IS NULL OR (n.created_at, n.id) < ($4, $5::uuid))
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT $6`,
      [
        query.tenantId,
        query.status ?? null,
        query.businessReferenceId ?? null,
        query.cursor?.createdAt ?? null,
        query.cursor?.id ?? null,
        query.limit + 1
      ]
    );
    const views = await toViews(pool, (rows as NotificationRow[]).slice(0, query.limit));
    const last = views.at(-1);
    return {
      views,
      nextCursor: rows.length > query.limit && last !== undefined ? { createdAt: last.createdAt, id: last.notificationId } : null
    };
  }

  async function recordReceipt(
    tenantId: string,
    notificationId: string,
    request: RecordNotificationReceiptRequest
  ): Promise<NotificationReceiptOutcome> {
    try {
      const view = await runInTransaction(pool, (client) =>
        recordReceiptInClient(client, tenantId, notificationId, request)
      );
      return { ok: true, view };
    } catch (error) {
      if (error instanceof NotificationRuleError) return { ok: false, error: error.detail };
      throw error;
    }
  }

  return { create, get, list, recordReceipt };
}
