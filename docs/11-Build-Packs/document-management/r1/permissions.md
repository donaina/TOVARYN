---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1-PERMISSIONS
title: Document management permissions — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document management permissions — r1

Deny by default. Every check happens in the API and again in the store.

## Two checks, both required

1. **Permission** for the action.
2. **The linked record.** The caller must be able to open at least one case, customer
   or request the document is currently linked to, by that record's own existing
   rule. A document always starts with one link, so none is ever unattached.

| Linked to | Existing rule reused | Branch check |
|---|---|---|
| Case | `case.view`, and the caller can see that case | Yes, and restricted cases, since W5.1: [case permissions](../../case-management/r1/permissions.md) |
| Request | `request.view` | Yes, the request's branch |
| Customer | `customer.read`, and the customer is found | As the customer page today |

## Matrix

New permissions are marked *new*. Grants are provisional, like the existing role matrix (D06).

| Action | Permission | Officer | Manager | Compliance |
|---|---|---|---|---|
| List, see details, download | `document.view` *new* | Yes | Yes | Yes |
| The same for a `RESTRICTED` type | `document.view_restricted` *new* | Only their own uploads | Yes | Yes |
| Upload, add a version | `document.upload` *new* | Yes | Yes | No |
| Link, remove a link | `document.link` *new* | Yes | Yes | No |
| Verify, reject | `document.verify` (exists) | No | Yes *(new grant)* | Yes |

- The compliance role has neither `customer.read` nor `request.view` today, so it
  reaches documents linked to cases only.
- **Two people:** whoever uploaded a version cannot verify or reject it (409).
- Linking needs permission to open both the document and the target record.
- The last link cannot be removed, nor a link to a case that uses the document as evidence.
- "Their own uploads" means: whoever created a restricted document or uploaded any version
  sees its details and history, but downloads only the files they uploaded themselves.
- Attaching to a case as evidence needs `case.evidence`, and a closed case refuses it.
  `document.link` is needed too, unless the document is already linked to that case.
- Only the person who created a version may send its file. To anyone else it answers 404.

## Services

| Service | May | May not |
|---|---|---|
| Scan worker | Read files waiting for a scan; record a result | Serve files, verify, link |
| Scanner | Receive bytes and answer | Reach storage, the database or any secret |

## Refusals

- Another institution's document, a missing one, and one whose linked records the
  caller cannot open all answer **404**, so existence is not revealed.
- A missing permission answers 403.
- Lists silently leave out what the caller cannot open, and never return a count of it.
- A refused download is recorded in the audit trail.
