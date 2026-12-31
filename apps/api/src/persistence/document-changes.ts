// The evidence for every document state change (W4): one audit record and one
// event, written in the caller's transaction. Both carry ids and states only,
// never a title, file name or hash.

import type { PoolClient } from "pg";

import type { AuditActor, AuditEventType } from "../domain/audit.js";
import type { CheckState, ContentState } from "../domain/document.js";
import { appendAuditEvent } from "./audit-store.js";
import { enqueueEvent } from "./outbox-store.js";

export const DOCUMENT_EVENT_TYPE = "document.version.changed";

export interface DocumentChange {
  actor: AuditActor;
  /** The process that made the change. */
  source: string;
  tenantId: string;
  documentId: string;
  versionId: string;
  action: string;
  eventType?: AuditEventType;
  contentState: ContentState;
  checkState?: CheckState;
  at: string;
  correlationId: string;
  metadata: Record<string, unknown>;
}

export async function recordDocumentChange(client: PoolClient, change: DocumentChange): Promise<void> {
  await appendAuditEvent(client, {
    scope: "TENANT",
    tenantId: change.tenantId,
    eventType: change.eventType ?? "BUSINESS_CONTROL",
    action: change.action,
    outcome: "SUCCEEDED",
    actor: change.actor,
    resourceType: "DOCUMENT",
    resourceId: change.documentId,
    correlationId: change.correlationId,
    sourceModule: change.source,
    metadata: { document_version_id: change.versionId, ...change.metadata }
  });
  await enqueueEvent(client, {
    tenantId: change.tenantId,
    aggregateType: "DOCUMENT",
    aggregateId: change.documentId,
    eventType: DOCUMENT_EVENT_TYPE,
    eventVersion: "0.1",
    producer: change.source,
    occurredAt: change.at,
    correlationId: change.correlationId,
    payload: {
      document_id: change.documentId,
      document_version_id: change.versionId,
      content_state: change.contentState,
      check_state: change.checkState ?? "UNVERIFIED"
    }
  });
}
