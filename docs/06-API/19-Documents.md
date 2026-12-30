---
id: BOS-API-DOCUMENT-001
title: Documents API
version: 0.1.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-12-30
---

# TOVARYN Documents API

Steps 1 and 2 of [document management r1](../11-Build-Packs/document-management/r1/README.md):
create a document, send its file and have it scanned for viruses. The API answers 404 to all of it unless the
deployment sets `TOVARYN_DOCUMENTS=on`.

**Nobody can open an uploaded file yet**, not even a clean one; that is step 3. Use
made-up files only.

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

## Rules

- The caller must be able to open the linked record, on create and again on upload.
- Only the person who created the version can send its file.
- The kind of file is decided from its first bytes and must match `Content-Type`.
- `Content-Length` is required. Size, kind and permission are refused before the file is read.
- Four files at once for each API process, and 60 new documents an hour for each person.
- The audit trail and events carry IDs, states, kind and size. Titles, file names and
  hashes stay out of them and out of logs.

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
| `BANKOS_RATE_LIMITED` | 429 | Too many uploads |
| `BANKOS_PROVIDER_UNAVAILABLE` | 503 | Storage or the core banking system did not answer |

## Where it is

- Rules `apps/api/src/domain/document.ts`; encryption `document-crypto.ts` beside it.
- Records `apps/api/src/persistence/document-service.ts`; routes `apps/api/src/http/document-routes.ts`.
- Storage client `packages/document-store-s3`. `npm run test:documents` runs it against
  a real storage service and needs Docker.
- Scanning `apps/api/src/persistence/document-scan.ts`; scanner client `packages/document-scanner`.
  `npm run test:scanner` runs it against a real scanner and needs Docker.
- Running it: `ops/runbooks/document-scan-worker.md`.
- Settings: `.env.example`.
