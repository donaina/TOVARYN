// Who may open a document (W4.3). Rules: docs/11-Build-Packs/document-management/r1/permissions.md
//
// Two checks, both required: the permission, and at least one linked record the
// person can already open by that record's own rule. Every document action goes
// through here, so none can forget one. A refusal looks like a missing document.

import type { Pool } from "pg";

import { branchAllowed, hasPermission, tenantAllowed } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import type { DocumentClassification, LinkTarget, LinkedType } from "../domain/document.js";
import { binder, canSeeCase, type Bind } from "./case-access.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OpenDocument {
  documentId: string;
  classification: DocumentClassification;
}

/** Remembers customer answers for one request, so each customer is asked about once. */
export type CustomerMemo = Map<string, Promise<boolean>>;

export interface DocumentAccess {
  /** Rejects when the core banking system cannot say whether a customer exists. */
  canOpenLink(_principal: Principal, _tenantId: string, _link: LinkTarget, _memo?: CustomerMemo): Promise<boolean>;
  canReach(_principal: Principal, _tenantId: string, _documentId: string, _memo?: CustomerMemo): Promise<boolean>;
  open(_principal: Principal, _tenantId: string, _documentId: string, _memo?: CustomerMemo): Promise<OpenDocument | null>;
}

/** A restricted file is for people with the extra permission, and whoever uploaded that file. */
export function mayOpenFile(principal: Principal, classification: DocumentClassification, uploadedBySubject: string): boolean {
  return classification !== "RESTRICTED"
    || hasPermission(principal, "document.view_restricted")
    || uploadedBySubject === principal.subject;
}

/** The same rule for document `d` in a query: ones this person may know about. */
export function mayListDocument(principal: Principal, bind: Bind): string {
  if (hasPermission(principal, "document.view_restricted")) return "true";
  return `(d.classification <> 'RESTRICTED' OR EXISTS (
            SELECT 1 FROM staff_user s WHERE s.tenant_id = d.tenant_id AND s.external_subject = ${bind(principal.subject)}
               AND (s.id = d.created_by OR EXISTS (SELECT 1 FROM document_version o WHERE o.document_id = d.id AND o.uploaded_by = s.id))))`;
}

export interface CustomerDocument {
  linkId: string;
  documentId: string;
  documentType: string;
  classification: DocumentClassification;
  title: string;
  addedAt: string;
  addedBySubject: string;
}

/**
 * Documents linked to a customer now, or null when the core banking system cannot say
 * whether the customer exists. It is not asked when there is nothing to show.
 */
export async function readCustomerDocuments(
  pool: Pool, access: DocumentAccess, principal: Principal, tenantId: string, customerNumber: string, more: (_bind: Bind) => string
): Promise<CustomerDocument[] | null> {
  if (!hasPermission(principal, "document.view")) return [];
  const values: unknown[] = [];
  const bind = binder(values);
  const { rows } = await pool.query<{
    id: string; document_id: string; document_type: string; classification: DocumentClassification; title: string; added_at: Date; subject: string;
  }>(
    `SELECT l.id, l.document_id, d.document_type, d.classification, d.title, l.added_at, a.external_subject AS subject
       FROM document_link l
       JOIN document d ON d.tenant_id = l.tenant_id AND d.id = l.document_id
       JOIN staff_user a ON a.id = l.added_by
      WHERE l.tenant_id = ${bind(tenantId)} AND l.linked_type = 'CUSTOMER' AND l.linked_id = ${bind(customerNumber)} AND l.removed_at IS NULL
        AND ${mayListDocument(principal, bind)} ${more(bind)}`,
    values
  );
  if (rows.length === 0) return [];
  let exists: boolean;
  try {
    exists = await access.canOpenLink(principal, tenantId, { linkedType: "CUSTOMER", linkedId: customerNumber });
  } catch {
    return null;
  }
  if (!exists) return [];
  return rows.map((row) => ({
    linkId: row.id, documentId: row.document_id, documentType: row.document_type, classification: row.classification, title: row.title,
    addedAt: row.added_at.toISOString(), addedBySubject: row.subject
  }));
}

export function createDocumentAccess(
  pool: Pool,
  /** Asks the core banking system. Rejects when it cannot answer. */
  customerExists: (_tenantId: string, _customerId: string) => Promise<boolean>
): DocumentAccess {
  const canOpenLink: DocumentAccess["canOpenLink"] = async (principal, tenantId, link, memo) => {
    if (!tenantAllowed(principal, tenantId)) return false;
    switch (link.linkedType) {
      case "CASE": {
        if (!hasPermission(principal, "case.view") || !UUID.test(link.linkedId)) return false;
        return canSeeCase(pool, principal, tenantId, link.linkedId);
      }
      case "REQUEST": {
        if (!hasPermission(principal, "request.view") || !UUID.test(link.linkedId)) return false;
        const { rows } = await pool.query<{ branch_reference: string | null }>(
          `SELECT branch_reference FROM operational_request WHERE tenant_id = $1 AND id = $2`,
          [tenantId, link.linkedId]
        );
        const row = rows[0];
        return row !== undefined && (row.branch_reference === null || branchAllowed(principal, row.branch_reference));
      }
      case "CUSTOMER": {
        if (!hasPermission(principal, "customer.read")) return false;
        const known = memo?.get(link.linkedId) ?? customerExists(tenantId, link.linkedId);
        memo?.set(link.linkedId, known);
        return known;
      }
    }
  };

  const canReach: DocumentAccess["canReach"] = async (principal, tenantId, documentId, memo) => {
    const { rows } = await pool.query<{ linked_type: LinkedType; linked_id: string }>(
      `SELECT linked_type, linked_id FROM document_link
        WHERE tenant_id = $1 AND document_id = $2 AND removed_at IS NULL
        ORDER BY linked_type = 'CUSTOMER', added_at`,
      [tenantId, documentId]
    );
    for (const row of rows) {
      if (await canOpenLink(principal, tenantId, { linkedType: row.linked_type, linkedId: row.linked_id }, memo)) return true;
    }
    return false;
  };

  return {
    canOpenLink,
    canReach,

    async open(principal, tenantId, documentId, memo) {
      if (!hasPermission(principal, "document.view") || !tenantAllowed(principal, tenantId) || !UUID.test(documentId)) return null;
      const { rows } = await pool.query<{ classification: DocumentClassification; own: boolean }>(
        `SELECT d.classification,
                EXISTS (SELECT 1 FROM staff_user s
                         WHERE s.tenant_id = d.tenant_id AND s.external_subject = $3
                           AND (s.id = d.created_by
                                OR EXISTS (SELECT 1 FROM document_version v WHERE v.document_id = d.id AND v.uploaded_by = s.id))) AS own
           FROM document d WHERE d.tenant_id = $1 AND d.id = $2`,
        [tenantId, documentId, principal.subject]
      );
      const row = rows[0];
      if (row === undefined) return null;
      if (row.classification === "RESTRICTED" && !row.own && !hasPermission(principal, "document.view_restricted")) return null;
      return (await canReach(principal, tenantId, documentId, memo)) ? { documentId, classification: row.classification } : null;
    }
  };
}
