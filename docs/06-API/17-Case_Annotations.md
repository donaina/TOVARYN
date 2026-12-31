---
id: BOS-API-CASE-002
title: Case Annotations API
version: 1.0.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-10-20
---

# TOVARYN Case Annotations API

## 1. Purpose

This document defines the annotation contract delivered by ticket B25b: internal
case comments and append-only evidence references. It extends
`16-Case_Management.md` and implements the annotation parts of
`docs/03-Modules/Case_and_Complaint_Management_PRD.md`:

- **BANKOS-CASE-160** — authorized users may add internal case comments.
- **BANKOS-CASE-161** — customer-facing communication must remain
  distinguishable. It is **not** implemented here; sending needs the governed
  channel path in B27.
- **BANKOS-CASE-180** — evidence is referenced through the Enterprise Document
  platform.
- **BANKOS-CASE-181** — historical evidence shall not be silently replaced.

The lifecycle (creation, assignment, transitions, closure) remains in `16`.

---

## 2. Scope

Implemented by B25b:

- add and list internal comments;
- add and list evidence references;
- append-only storage for both;
- same-transaction audit evidence;
- idempotent additions;
- tenant scoping and keyset pagination.

Deliberately absent, with the reason:

| Absent | Reason |
| --- | --- |
| Customer-facing comments | B27 owns the governed send path and delivery evidence (BANKOS-CASE-161). |
| Comment editing or deletion | The reviewed B25b decision is append-only. A correction is a new comment. |
| Document upload, storage, scanning or hash verification | The Enterprise Document platform owns bytes and integrity. TOVARYN stores a reference and claims nothing more (BANKOS-CASE-180). |
| Tasks and timeline | Tasks are B25 later; the timeline is projected from `audit_event` rather than duplicated. |
| General case associations | The narrow evidence association is implemented; the general model remains deferred. |
| Read-access auditing | B10 data-access auditing; the audit writer is ready. |

---

## 3. Reviewed decisions (2026-10-20)

Reviewed before implementation; all recommended answers were accepted.

1. **Capability** — a new `case.comment` capability gates comments; reading still
   needs `case.view`. A compliance officer can comment without gaining
   status-change rights.
2. **Mutability** — comments are append-only in B25b. There is no edit or delete
   endpoint.
3. **Evidence shape** — a governed reference only: `document_reference`, a
   required `title`, an optional `note`, the actor and the time. No bytes, no hash
   claim, no silent replacement.
4. **Closed cases** — no annotations on a `CLOSED` case; reopening is the audited
   path and preserves the prior closure.

Implementation decisions recorded for institutional review:

- **`case.evidence` is a sibling capability** rather than overloading
  `case.comment`. It follows the least-privilege answer to decision 1. The
  provisional grants are the same for now and belong to the role-matrix review.
- **One document once per case.** `(tenant, case, document_reference)` is unique.
  A new document version is a new reference minted by the document platform;
  TOVARYN does not version documents in place.
- **Pages are oldest first.** A thread reads in order; the cursor is the same
  opaque keyset shape as the case list.

---

## 4. Authorization

Deny by default (`docs/06-API/02` §2, §17–§22). Every route requires a bearer
token, a tenant match and one capability:

| Operation | Capability |
| --- | --- |
| list comments | `case.view` |
| add comment | `case.comment` |
| list evidence | `case.view` |
| add evidence | `case.evidence` |

Provisional role grants (subject to the institutional role-matrix review):

| Role | `case.comment` | `case.evidence` |
| --- | --- | --- |
| `staff.operations_officer` | yes | yes |
| `staff.operations_manager` | yes | yes |
| `staff.compliance_officer` | yes | yes |
| `staff.platform_administrator` | all permissions | all permissions |

The store re-checks the capability against the loaded case's tenant, so a worker
performing the same action gets the same decision. A subject with no `staff_user`
row in the tenant cannot author an annotation (`unknown_actor`).

---

## 5. Data shape

### 5.1 Comment

```json
{
  "id": "44444444-0000-0000-0000-000000000004",
  "tenant_id": "11111111-1111-1111-1111-111111111111",
  "case_id": "33333333-0000-0000-0000-000000000003",
  "visibility": "INTERNAL",
  "purpose": "COMMENT",
  "body": "Customer called back and confirmed the debit.",
  "author_subject": "user:staff-1",
  "created_at": "2026-10-20T10:00:00.000Z"
}
```

`visibility` is the closed MVP vocabulary `INTERNAL`. Storing it explicitly means
a future B27 migration cannot mistake an MVP comment for an external one. The
database check permits only `INTERNAL` today.

`purpose` is `COMMENT` for one written by hand. `BRANCH_MOVED` is the reason given when the
case moved to another branch (W5.1).

`body` is 1–4000 characters and must not be blank.

### 5.2 Evidence reference

```json
{
  "id": "55555555-0000-0000-0000-000000000005",
  "tenant_id": "11111111-1111-1111-1111-111111111111",
  "case_id": "33333333-0000-0000-0000-000000000003",
  "document_reference": "DOC-1001",
  "document_id": null,
  "document_version_id": null,
  "title": "Signed complaint form",
  "note": "Uploaded by the branch.",
  "added_by_subject": "user:staff-1",
  "added_at": "2026-10-20T10:00:00.000Z"
}
```

- `document_reference` is a typed reference to a paper kept elsewhere. It is not
  checked: no format is imposed beyond 1–200 characters.
- For a document held in TOVARYN (issue #195), `document_id` and
  `document_version_id` name it, and `document_reference` repeats the version id.
- `title` is 1–200 characters; `note` is optional and 1–2000 characters when
  supplied.
- **No bytes, no content hash and no verification claim.** The integrity,
  retention and access rules of the document belong to the document platform.

---

## 6. Endpoints

All paths are under `/api/v1/tenants/{tenantId}/cases/{caseId}`.

### 6.1 Add a comment

`POST .../comments` — requires `case.comment` and `Idempotency-Key`.

```json
{ "body": "Customer called back and confirmed the debit." }
```

Returns `201` with the comment. A same-key replay returns the same comment with
`200`.

Unknown body fields are rejected. `visibility` is not caller-settable.

### 6.2 List comments

`GET .../comments?limit=&cursor=`

- Oldest first, keyset paginated by `(created_at, id)`.
- `limit` is 1–200, default 50.
- `page` echoes `limit`, `next_cursor` and `has_more`.
- A missing case is `404 BANKOS_CASE_NOT_FOUND`, not an empty page.

### 6.3 Add evidence

`POST .../evidence` — requires `case.evidence` and `Idempotency-Key`.

```json
{
  "document_reference": "DOC-1001",
  "title": "Signed complaint form",
  "note": "Uploaded by the branch."
}
```

Returns `201` with the reference. A same-key replay is `200`. The same
`document_reference` on the same case is `409 BANKOS_CASE_EVIDENCE_DUPLICATE`.

To use a document held in TOVARYN, send `document_version_id` instead of
`document_reference`, never both. That version must have passed its virus check
and the caller must be able to open it. If the document is not linked to the case
yet, it is linked in the same transaction, which needs `document.link`. A later
replacement does not change the evidence. With documents switched off the answer
is `404`.

### 6.4 List evidence

`GET .../evidence?limit=&cursor=`

Oldest first, keyset paginated by `(added_at, id)`, with the same bounds and page
shape as comments.

---

## 7. Closure rule

A `CLOSED` case refuses both additions with `409 BANKOS_INVALID_STATE`. The
message names reopening. Reopening is already audited and keeps the prior closure
in append-only audit evidence (BANKOS-CASE-241). Adding material after closure
would change the closed record silently, so it is not allowed.

The closure check runs after authorization and before validation, so a caller
without the capability learns nothing about the case's state.

---

## 8. Idempotency

Both additions require `Idempotency-Key` (`docs/06-API/05` §6, §27). The rules
match the case lifecycle:

- Scope is tenant + authenticated client (`azp`, falling back to the subject) +
  operation + key.
- The operation names are `case.comment` and `case.evidence`.
- The fingerprint covers the tenant, the case and the body. Reusing a key with
  different data is `409 BANKOS_IDEMPOTENCY_KEY_REUSED`.
- The produced annotation id is stored in
  `idempotency_record.response_reference`; `request_id` is null because an
  annotation is not an operational request.
- A same-key replay returns the recorded annotation with `200` and writes no
  second row and no second audit event.
- Retention is `expires_at = null`: no institutional window is agreed
  (decision register D11/D15).
- A failed addition rolls back its claim, so a corrected retry can use the same
  key.

---

## 9. Audit evidence

Every addition writes one append-only `audit_event` **inside the same
transaction**:

| Operation | Action |
| --- | --- |
| add comment | `case.comment_added` |
| add evidence | `case.evidence_added` |

`resource_type = CASE` and `resource_id = caseId`; the annotation id is in
metadata. The comment body is deliberately **not** copied into the audit record,
so audit metadata does not become a second, less-protected copy of case content.
The evidence metadata includes the opaque document reference.

The actor is `Principal.subject`. If the audit write fails, the annotation fails
with it.

Reads are not self-audited here; that remains the B10 data-access work.

---

## 10. Append-only enforcement

`case_comment` and `case_evidence` both reject `UPDATE`, `DELETE` and `TRUNCATE`
with a database trigger, including `TRUNCATE`, which row triggers do not cover.
This is mutation resistance at the ordinary write path, not cryptographic
integrity.

Deployment must withhold `UPDATE`/`DELETE`/`TRUNCATE` on both tables from the
application role, as for `audit_event`. A future retention or legal-hold
mechanism must use the same controlled, audited path as audit evidence
(`docs/07-Database/09-Data_Retention_and_Archival.md` §65); no retention period is
invented here (decision register D15).

---

## 11. Errors

| Code | Status | Meaning |
| --- | --- | --- |
| `BANKOS_VALIDATION_ERROR` | 400 | Field, body or query shape |
| `BANKOS_IDEMPOTENCY_KEY_REQUIRED` | 400 | Missing header |
| `BANKOS_IDEMPOTENCY_KEY_INVALID` | 400 | Key outside 8–255 characters |
| `BANKOS_AUTH_INVALID_TOKEN` | 401 | No or invalid token |
| `BANKOS_AUTH_PERMISSION_DENIED` | 403 | Missing capability, wrong tenant, or no staff record |
| `BANKOS_CASE_NOT_FOUND` | 404 | No such case in the caller's tenant |
| `BANKOS_DOCUMENT_NOT_FOUND` | 404 | No such document version for this caller |
| `BANKOS_INVALID_STATE` | 409 | The case is `CLOSED`, the document has not passed its virus check, or a keyed request is in progress / unknown |
| `BANKOS_CASE_EVIDENCE_DUPLICATE` | 409 | The document is already attached to this case |
| `BANKOS_IDEMPOTENCY_KEY_REUSED` | 409 | Same key, different payload |
| `BANKOS_IDEMPOTENCY_RECORD_EXPIRED` | 409 | Key past its retention window |

---

## 12. Implementation notes

- Pure rules: `apps/api/src/domain/case-annotations.ts`.
- Store: `apps/api/src/persistence/case-annotation-store.ts`, sharing the
  transaction and idempotency plumbing in `case-support.ts` with the lifecycle
  store.
- Routes: `apps/api/src/http/case-routes.ts`, mounted only when a case service is
  supplied.
- Schema: `db/migrations/0009_case_annotations.sql`.
- Contract: `schemas/openapi/mvp-read-and-status.openapi.json`
  (`0.6.0-draft`); the visibility vocabulary and page bounds are tied to the
  domain by a contract test.
- The domain works in subjects; the store translates to `staff_user` rows for
  the author/adder foreign keys.

---

## 13. Known gaps and follow-ups

1. **Customer-facing comments** — B27 (BANKOS-CASE-161); needs a governed send
   path and delivery evidence.
2. **Document upload and verification** — the Enterprise Document platform. Until
   it exists, callers supply a reference that TOVARYN cannot validate.
3. **Comment editing** — deliberately absent in B25b; revisit with a reviewed
   edit-history design.
4. **Read-access auditing** — B10.
5. **Retention and legal hold** — D15; mechanism must not seed a duration.
6. **Role-matrix review** — `case.comment` and `case.evidence` are provisional,
   like the rest of the grants.
7. **General associations** — the narrow evidence table is not the general model
   in LDM §25.

---

## 14. Acceptance criteria

- [x] A caller without the specific capability cannot add the annotation; a
      compliance officer can comment without `case.update`.
- [x] A `CLOSED` case refuses both additions and writes nothing.
- [x] Comments and evidence are append-only at the database, including
      `TRUNCATE`.
- [x] Adding the same document twice is a `409`, including concurrently.
- [x] Every addition writes its audit event in the same transaction.
- [x] A keyed addition applies once and replays the recorded annotation.
- [x] Tenant isolation and keyset pagination hold.
- [x] `npm test` and `npm run test:db` pass locally (recorded in the PR).
