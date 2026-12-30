---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1-DATA
title: Document management data design — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document management data design — r1

One migration, `0019_document.sql` (use the next free number when built). It only adds.

## Tables

**`document_type`** — each institution's list. Empty until an institution approves one.

| Column | Type | Rule |
|---|---|---|
| `tenant_id`, `code` | uuid, text | Primary key; code `^[a-z][a-z0-9_]{1,63}$` |
| `label` | text | 1 to 120 characters |
| `classification` | text | `CONFIDENTIAL` or `RESTRICTED`; default `RESTRICTED` |
| `expiry_rule` | text | `NONE`, `OPTIONAL` or `REQUIRED` |
| `status` | text | `ACTIVE` or `RETIRED`; never deleted |

**`document`**

| Column | Type | Rule |
|---|---|---|
| `id`, `tenant_id` | uuid | Primary key; unique together so children can reference both |
| `document_type` | text | References `document_type` |
| `classification` | text | Copied from the type when created, so a later change to the type does not loosen it |
| `title` | text | 1 to 200 characters |
| `source` | text | `STAFF_UPLOAD` only in r1 |
| `created_by`, `created_at` | uuid, timestamptz(3) | |

**`document_version`**

| Column | Type | Rule |
|---|---|---|
| `id`, `tenant_id`, `document_id` | uuid | |
| `version_number` | integer | Unique per document, from 1 |
| `content_state`, `check_state` | text | See the state document |
| `original_name` | text | Up to 200 characters, control characters and paths removed; display only |
| `issue_date`, `expiry_date` | date | |
| `object_key` | text | Unique; set once, when the file is stored |
| `media_type`, `size_bytes`, `sha256` | text, bigint, bytea | Found by TOVARYN, not taken from the browser |
| `key_id`, `wrapped_key`, `nonce` | text, bytea, bytea | Encryption details; the wrapping key itself is never stored here |
| `scan_result`, `scan_engine`, `scan_signatures`, `scanned_at` | text, text, text, timestamptz(3) | |
| `scan_attempts`, `scan_due_at`, `scan_lease_until` | integer, timestamptz(3) | Worker queue, claimed with `FOR UPDATE SKIP LOCKED` |
| `uploaded_by`, `created_at` | uuid, timestamptz(3) | |
| `checked_by`, `checked_at`, `check_reason` | uuid, timestamptz(3), text | |

A trigger refuses any change to the file columns once set, and any delete.

**`document_link`**

| Column | Type | Rule |
|---|---|---|
| `id`, `tenant_id`, `document_id` | uuid | |
| `linked_type` | text | `CASE`, `CUSTOMER` or `REQUEST` |
| `linked_id` | text | TOVARYN ID, or the core banking customer number |
| `added_by`, `added_at` | uuid, timestamptz(3) | |
| `removed_by`, `removed_at`, `removed_reason` | uuid, timestamptz(3), text | Removing fills these in; the row stays |

One current link per document and record. The last current link cannot be removed.

**`case_evidence`** gains `document_version_id` (nullable). Evidence points at one exact
version, so replacing a file never changes what a case relied on. Existing typed
references stay as they are and are shown as references.

## Indexes

Links by record and by document; versions by document; versions waiting for a scan;
versions by expiry date; `sha256` within an institution, for the duplicate warning.

## Files

- Name: `tenants/{tenant_id}/{version_id}/{attempt_id}`. No customer number, title or file name.
- Encrypted with AES-256-GCM. New random key and nonce for every attempt. The
  institution and version IDs are bound in, so a file moved to another record fails to open.
- The per-file key is wrapped by a master key read from a secret file. Each record
  names its master key, so changing it means re-wrapping small keys, not files.

## Classification

| Data | Class | Note |
|---|---|---|
| File content | Per type, `RESTRICTED` by default | Never in logs, events or AI prompts |
| Title, file name | `CONFIDENTIAL` | People write names in them. Never in logs or events |
| `sha256` | `CONFIDENTIAL` | Could confirm that someone holds a known file. Not returned by the API |
| Keys | `RESTRICTED` | |

## Retention, hold and deletion

Nothing is deleted, including quarantined and leftover files, which stay encrypted. No
period is proposed. Category name `document` is reserved for retention policies (D12,
D15). Before any deletion is built, `retention_hold` must cover a single document.

## Backup and restore

1. Back up the database first, then copy the files. Files never change, so the copy
   always contains every file that the database names.
2. The master key is backed up separately and never beside either of them.
3. After a restore, the comparison check lists records without a file, files without a
   record, and any file that fails to open. The restore passes only if the first and
   third lists are empty.

## Rollback

Switch the feature off, or run the previous release: it ignores the new tables. Do not
drop them once a file has been stored.
