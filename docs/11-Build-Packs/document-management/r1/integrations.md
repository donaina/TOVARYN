---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1-INTEGRATIONS
title: Document storage, scanner and HTTP contract — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document storage, scanner and HTTP contract — r1

## Storage

`DocumentStore` is a neutral interface in `packages/contracts`; the S3 client lives in
its own package. No product name appears in `apps/`, as with the core banking adapter.

| Operation | S3 call | Notes |
|---|---|---|
| `putOnce(key, bytes)` | `PutObject` with `If-None-Match: *` and a checksum | An existing name is an error, never an overwrite |
| `get(key)` | `GetObject` | Bounded by the recorded size |
| `head(key)` | `HeadObject` | Backup and restore only |
| `list(prefix)` | `ListObjectsV2` | Backup, restore and comparison check only |

There is deliberately no delete, and the credential given to TOVARYN must not allow one.

| Case | Answer to the caller |
|---|---|
| No answer in 10 seconds, or a server error | 503; the version stays `AWAITING_CONTENT` |
| Refused credential or missing bucket | 503, and an alert: configuration fault |
| Object missing on read | 503, and an alert: possible loss |
| Bytes fail to open | 503, and a security alert: changed or wrong key |

**Conformance suite** each provider must pass: put and read back; a second put to the
same name refused, including two at once; 10 MB file; timeout before and after the
write; wrong credential; one changed byte detected; a public request refused.

**Tested:** VersityGW 1.12.0, pinned by digest, passes on amd64 (2026-12-30,
`npm run test:documents`) and on the arm64 reference server (2026-12-31). Since
step 5 the test uses the same limited account as a deployment
(`scripts/document-store-setup.mjs`): deleting a file, replacing one, or writing without
`If-None-Match` answers 403.

## Scanner

ClamAV over its own TCP protocol (`INSTREAM`), used by the scan worker only.

- Settings: reject encrypted files (`AlertEncrypted yes`), stream limit above 10 MB,
  `ConcurrentDatabaseReload no`, 3 GiB memory limit.
- The scanner needs outbound internet for signature updates. It therefore gets its own
  network and holds no secret. An institution without internet access supplies a mirror.

| Scanner says | Result |
|---|---|
| `OK` | `AVAILABLE` |
| Malware found | `QUARANTINED`, security alert |
| Encrypted, or limits exceeded | `REFUSED` |
| Error, timeout or no connection | Stays `SCANNING`; tried again with growing delays; alert after 15 minutes |
| Signatures older than 48 hours | Scans continue, alert raised; older than 7 days, scanning stops and files wait |

Password-protected files arrive as a "found" answer too, named `Heuristics.Encrypted.*`;
limits are `Heuristics.Limits.Exceeded.*`. Every other name counts as malware. Only an
exact `stream: OK` counts as clean.

Before each batch the worker sends two harmless samples, the standard test file and a PDF
with a password. If the scanner misses either, it is not trusted and files wait. This
catches a scanner started without the settings above.

**Tested:** ClamAV 1.5.5 (`1.5.5-debian-unprivileged`, pinned by digest) passes on amd64
(2026-12-30, `npm run test:scanner`). It took about a minute to start, used about 1 GB
with one signature set loaded, and scanned a 10 MB file in about a second. It also passes on the arm64
reference server (2026-12-31), where it peaked at 1.9 GB during a signature update. Signatures inside the image
are as old as the image, so a new scanner must update before anything is scanned.

The 15-minute, 48-hour and 7-day figures are proposals for the operations owner.
A clean scan means nothing known was found. It is not proof that a file is safe.

## HTTP contract

All of it is in `schemas/openapi/mvp-read-and-status.openapi.json`. Paths start with
`/api/v1/tenants/{tenantId}`.

| Operation | Method and path | Success |
|---|---|---|
| `listDocumentTypes` | GET `/document-types` | 200 |
| `listDocuments` | GET `/documents` | 200, newest first, by cursor |
| `createDocument` | POST `/documents` | 201, first version `AWAITING_CONTENT` |
| `getDocument` | GET `/documents/{documentId}` | 200 with versions and visible links |
| `addDocumentVersion` | POST `/documents/{documentId}/versions` | 201 |
| `putDocumentContent` | PUT `/documents/{documentId}/versions/{versionId}/content` | 202, `SCANNING` |
| `getDocumentContent` | GET the same path | 200, file bytes |
| `verifyDocumentVersion` | POST `.../versions/{versionId}/verify` | 200 |
| `rejectDocumentVersion` | POST `.../versions/{versionId}/reject` | 200 |
| `linkDocument` | POST `/documents/{documentId}/links` | 201 |
| `unlinkDocument` | POST `/documents/{documentId}/links/{linkId}/remove` | 200 |

Errors use the standard envelope: 400 field error, 401, 403, 404, 409 conflict, 413 too
large, 415 file kind not allowed, 429, 503.

**Upload.** The body is the raw file. `Content-Length` is required and checked first,
and the limit is enforced again while reading. The kind is decided from the first bytes
of the file; a browser's claim that disagrees is refused with 415.

**Download.** Sent as `Content-Disposition: attachment` with `nosniff`,
`Cache-Control: no-store` and a locked-down content policy. The whole file is opened and
its integrity confirmed, and the audit record committed, before the first byte is sent.
If the audit record cannot be written, there is no download. The name always ends in the
ending of the real kind, so a PDF sent as `letter.exe` is saved as `letter.exe.pdf`. Four
files at once for each API process.

**List.** With a linked record, it lists that record's documents. Without one, it lists
documents linked to a case or request the caller can open. A document linked only to a
customer appears when listing for that customer: checking every customer with the core
banking system would be slow, and skipping hidden ones would show that they exist.
(Decided in step 3.)

**Web proxy.** It accepts 64 KB today. Only the upload path gets the larger limit, and
only the download path may return `Content-Disposition`. An upload is held in the web server's
memory until the API has it, so at most four at once, 40 MB; a download is passed on as it
arrives. Step 5 must count this in the memory test. (Added in step 4.)

**Duplicate warning.** `getDocument` marks a version whose bytes match another document
the caller can open. It is a warning, not a refusal: two people can hold the same form.

## Events

`document.version.changed` v0.1 through the existing outbox, at least once, deduplicated
by event ID. It carries IDs and states only. No consumer in r1. (Corrected in step 1: the
name first proposed has an underscore, which the outbox refuses.)

## Case evidence

`addCaseEvidence` accepts either `document_version_id` or the existing
`document_reference`, never both. The version must be `AVAILABLE` and openable by the
caller. The document is linked to the case in the same transaction. That link cannot be
removed afterwards, so the evidence stays readable from its case. (Added in step 3.)
