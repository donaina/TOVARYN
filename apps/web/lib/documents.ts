// Documents, as the staff web app reads and sends them (issue #197).
// The feature can be switched off; the API then answers 404 to all of it.

import { API_BASE, apiErrorFrom, request } from "./api";

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export type RecordType = "CASE" | "CUSTOMER" | "REQUEST";
export type ContentState = "AWAITING_CONTENT" | "SCANNING" | "AVAILABLE" | "QUARANTINED" | "REFUSED" | "ABANDONED";
export type CheckState = "UNVERIFIED" | "VERIFIED" | "REJECTED";

export interface DocumentType {
  code: string;
  label: string;
  classification: "CONFIDENTIAL" | "RESTRICTED";
  expiry_rule: "NONE" | "OPTIONAL" | "REQUIRED";
}

export interface DocumentVersion {
  id: string;
  version_number: number;
  original_name: string;
  issue_date: string | null;
  expiry_date: string | null;
  content_state: ContentState;
  check_state: CheckState;
  expired: boolean;
  media_type: string | null;
  size_bytes: number | null;
  uploaded_by_subject: string;
  created_at: string;
  scanned_at: string | null;
  checked_by_subject: string | null;
  checked_at: string | null;
  check_reason: string | null;
  /** Other documents this person can open that hold the same file. */
  same_file_as?: string[];
}

export interface DocumentLink {
  id: string;
  linked_type: RecordType;
  linked_id: string;
  added_by_subject: string;
  added_at: string;
  removed_at: string | null;
}

export interface DocumentSummary {
  id: string;
  document_type: string;
  document_type_label: string;
  classification: "CONFIDENTIAL" | "RESTRICTED";
  title: string;
  created_at: string;
  /** The newest version that passed its virus check. */
  current_version: DocumentVersion | null;
  latest_version: DocumentVersion;
}

export interface DocumentDetail extends DocumentSummary {
  /** Newest first. */
  versions: DocumentVersion[];
  links: DocumentLink[];
}

export interface DocumentPage {
  items: DocumentSummary[];
  next_cursor: string | null;
}

export interface VersionBody {
  original_name: string;
  issue_date?: string;
  expiry_date?: string;
}

export interface DocumentBody {
  document_type: string;
  title: string;
  link: { linked_type: RecordType; linked_id: string };
  version: VersionBody;
}

const path = (tenantId: string, ...parts: string[]): string =>
  `/api/v1/tenants/${[tenantId, ...parts].map(encodeURIComponent).join("/")}`;

const post = <T>(to: string, body: object, key: string): Promise<T> =>
  request<T>(to, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body)
  });

export async function listDocumentTypes(tenantId: string): Promise<DocumentType[]> {
  return (await request<{ items: DocumentType[] }>(path(tenantId, "document-types"))).items;
}

export function listDocuments(tenantId: string, record: { type: RecordType; id: string }, limit: number, cursor?: string): Promise<DocumentPage> {
  const query = new URLSearchParams({ linked_type: record.type, linked_id: record.id, limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  return request<DocumentPage>(`${path(tenantId, "documents")}?${query}`);
}

export const getDocument = (tenantId: string, id: string) => request<DocumentDetail>(path(tenantId, "documents", id));

export const createDocument = (tenantId: string, body: DocumentBody, key: string) =>
  post<DocumentDetail>(path(tenantId, "documents"), body, key);

export const addDocumentVersion = (tenantId: string, id: string, body: VersionBody, key: string) =>
  post<DocumentVersion>(path(tenantId, "documents", id, "versions"), body, key);

export const checkDocument = (
  tenantId: string, id: string, versionId: string, action: "verify" | "reject", body: { note?: string } | { reason: string }, key: string
) => post<DocumentVersion>(path(tenantId, "documents", id, "versions", versionId, action), body, key);

export const linkDocument = (tenantId: string, id: string, body: { linked_type: RecordType; linked_id: string }, key: string) =>
  post<DocumentLink>(path(tenantId, "documents", id, "links"), body, key);

export const unlinkDocument = (tenantId: string, id: string, linkId: string, reason: string, key: string) =>
  post<DocumentLink>(path(tenantId, "documents", id, "links", linkId, "remove"), { reason }, key);

/** The three kinds the API takes, told apart by how the file starts. Null for anything else. */
export async function kindOf(file: Blob): Promise<string | null> {
  const start = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const begins = (...bytes: number[]) => bytes.every((b, i) => start[i] === b);
  if (begins(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (begins(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (begins(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return null;
}

/** Sends the file itself. Repeating it for the same version is safe. */
export function sendFile(
  tenantId: string, documentId: string, versionId: string, file: Blob, kind: string, onProgress: (_percent: number) => void
): Promise<DocumentVersion> {
  // Only XMLHttpRequest reports how much of an upload has been sent.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${API_BASE}${path(tenantId, "documents", documentId, "versions", versionId, "content")}`);
    xhr.setRequestHeader("Content-Type", kind);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(Math.floor((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(apiErrorFrom(xhr.status, xhr.responseText));
        return;
      }
      resolve(JSON.parse(xhr.responseText) as DocumentVersion);
    };
    xhr.onerror = () => reject(new Error("The connection was lost before the file arrived. Send it again; it will not be added twice."));
    xhr.send(file);
  });
}

/** The name the API gives the download, whose ending matches what the file really is. */
export function nameFrom(disposition: string | null, fallback: string): string {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  try {
    return encoded === undefined ? fallback : decodeURIComponent(encoded);
  } catch {
    return fallback;
  }
}

/** Fetches first, so a refusal is shown on the page instead of being saved as a file. */
export async function downloadFile(tenantId: string, documentId: string, version: { id: string; original_name: string }): Promise<void> {
  const res = await fetch(`${API_BASE}${path(tenantId, "documents", documentId, "versions", version.id, "content")}`, { credentials: "same-origin" });
  if (!res.ok) throw apiErrorFrom(res.status, await res.text().catch(() => ""));
  // Without its kind, no browser will try to show the file inside this app.
  const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nameFrom(res.headers.get("content-disposition"), version.original_name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
