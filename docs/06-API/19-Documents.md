---
id: BOS-API-DOCUMENT-001
title: Documents API
version: 0.3.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-12-31
---

# TOVARYN Documents API

Steps 1 to 4 of [document management r1](../11-Build-Packs/document-management/r1/README.md):
send a document, have it scanned for viruses, then open, replace, check and link it, with the staff screens for all of that. The API answers 404 to all of it unless the
deployment sets `TOVARYN_DOCUMENTS=on`.

The screens show nothing about documents while it answers 404. Use made-up files only.

## Sending a document

1. `GET /document-types` lists what the institution has approved. None are built in, so
   until an operator loads some, nothing can be uploaded.
2. `POST /documents` with a type, a title, the file's name and dates, and the case,
   customer or request it belongs to. The version starts as `AWAITING_CONTENT`.
3. `PUT /documents/{documentId}/versions/{versionId}/content` with the raw file:
   PDF, JPEG or PNG, at most 10 MB. It answers 202 and the version becomes `SCANNING`.

A separate worker then scans it. The version becomes `AVAILABLE`, `QUARANTINED` (a virus
was found) or `REFUSED` (it could not be checked, usually because it has a password). It
stays `SCANNING` for as long as there is no definite answer. A version with no file after
24 hours becomes `ABANDONED`.

After a 503 or a lost connection, send the same file again. If it had been saved, the
answer is 200.

## Working with a document

| To | Call | Needs |
| --- | --- | --- |
| List | `GET /documents` | `document.view` |
| See its versions and links | `GET /documents/{documentId}` | `document.view` |
| Download a file | `GET .../versions/{versionId}/content` | `document.view` |
| Replace the file | `POST .../versions`, then send the file as above | `document.upload` |
| Record a check | `POST .../versions/{versionId}/verify` or `/reject` | `document.verify` |
| Link to another record | `POST .../links` | `document.link` |
| Remove a link | `POST .../links/{linkId}/remove` | `document.link` |

- **List.** Give `linked_type` and `linked_id` for one record's documents. Without them, a
  document linked only to a customer is not listed.
- **Current version** is the newest `AVAILABLE` one. A replacement still being scanned does
  not displace it.
- **Download.** Always a saved file, never shown in the page. Integrity is confirmed and the
  audit record written before the first byte is sent.
- **Check.** Never by the person who uploaded the file. An expired document cannot be
  verified. A rejection is final, so the fix is a new version. A check never approves a customer.
- **Links.** The last link cannot be removed, nor a link to a case that uses the document as
  evidence. Removed links stay in the history.
- **Case evidence** can name one exact version: see
  [case annotations](17-Case_Annotations.md#63-add-evidence).

## Rules

- Every action needs its permission and at least one linked record the caller can open.
  Otherwise the answer is 404, as if the document did not exist. A `RESTRICTED` document also
  needs `document.view_restricted`, unless the caller uploaded it; see
  [permissions](../11-Build-Packs/document-management/r1/permissions.md).

- The caller must be able to open the linked record, on create and again on upload.
- Only the person who created the version can send its file.
- The kind of file is decided from its first bytes and must match `Content-Type`.
- `Content-Length` is required. Size, kind and permission are refused before the file is read.
- Four uploads and four downloads at once for each API process. 60 new documents or versions
  an hour for each person.
- The audit trail and events carry IDs, states, kind and size. Titles, file names, reasons
  and hashes stay out of them and out of logs.
- `document.download` in the audit trail records every download, with the outcome
  `SUCCEEDED`, `DENIED` or `FAILED`.

## Errors

| Code | Status | Meaning |
| --- | --- | --- |
| `BANKOS_VALIDATION_ERROR` | 400 | A field is wrong, the type is unknown, or an expiry date is missing or not allowed |
| `BANKOS_LENGTH_REQUIRED` | 411 | No `Content-Length` |
| `BANKOS_PAYLOAD_TOO_LARGE` | 413 | Over 10 MB |
| `BANKOS_DOCUMENT_KIND_NOT_ALLOWED` | 415 | Not a PDF, JPEG or PNG, or not what it claims to be |
| `BANKOS_DOCUMENT_NOT_FOUND` | 404 | No such document for this caller |
| `BANKOS_DOCUMENT_LINK_NOT_FOUND` | 404 | The case, customer or request was not found for this caller |
| `BANKOS_DOCUMENT_CONTENT_CONFLICT` | 409 | The version already has a different file |
| `BANKOS_AUTH_PERMISSION_DENIED` | 403 | The permission is missing, or the file is restricted and someone else uploaded it |
| `BANKOS_DOCUMENT_OWN_UPLOAD` | 409 | You uploaded this file, so someone else must check it |
| `BANKOS_INVALID_STATE` | 409 | The file, check or link is not in a state that allows this, or someone else acted first |
| `BANKOS_RATE_LIMITED` | 429 | Too many uploads or downloads |
| `BANKOS_DOCUMENT_UNREADABLE` | 503 | The stored file is missing or was changed. Nothing is sent, and an alert is logged |
| `BANKOS_DOCUMENT_STORAGE_FULL` | 503 | Free disk is under the limit, so no new file is accepted. Files already stored still open |
| `BANKOS_PROVIDER_UNAVAILABLE` | 503 | Storage or the core banking system did not answer |

## Where it is

- Rules `apps/api/src/domain/document.ts`; encryption `document-crypto.ts` beside it.
- Who may open what `apps/api/src/persistence/document-access.ts`, used by every action.
- Uploads `apps/api/src/persistence/document-service.ts`; everything after `document-work.ts`
  beside it; routes `apps/api/src/http/document-routes.ts`.
- Storage client `packages/document-store-s3`. `npm run test:documents` runs it against
  a real storage service and needs Docker.
- Scanning `apps/api/src/persistence/document-scan.ts`; scanner client `packages/document-scanner`.
  `npm run test:scanner` runs it against a real scanner and needs Docker.
- Running it: `ops/runbooks/document-scan-worker.md`.
- Screens `apps/web/components/documents.tsx` (the list and the upload form on a case, customer or
  request), `apps/web/app/documents/[documentId]/page.tsx`, `apps/web/components/case-evidence.tsx`.
- The web proxy `apps/web/app/api/[...path]/route.ts` takes 10 MB on the upload path only, four
  uploads at once, and returns the file's name on the download path only.
- Settings: `.env.example`.
