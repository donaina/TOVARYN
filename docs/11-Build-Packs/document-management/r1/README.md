---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1
title: Document management release contract pack — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document management release contract pack — r1

> **Design decisions accepted by the owner on 2026-12-30, for made-up data only.
> Steps 1 to 4 of the build order are written; the feature is off by default.** No independent security, data or operations review has taken place.
> Storage follows [ADR-0009](../../../../adr/ADR-0009-document-storage.md).

## What staff will be able to do

Attach a PDF or photo to a case, a customer or a request; see it once it has been
scanned; replace it without losing the old one; and record that a second person has
checked it.

**A checked document is not an approved customer.** "Verified" here means a member of
staff compared the file with what it claims to be. It never sets a KYC, compliance or
activation status, and nothing in this release reads it to decide one.

## Scope and trace

- **Wave:** W4. **PRD:** `docs/03-Modules/Enterprise_Document_Management_PRD.md`, section 33 (MVP).
- **Owner:** Engineering Lead. The product, security, data and operations reviewers are not yet named.
- **Personas:** operations officer (uploads), operations manager and compliance officer (read and verify), auditor (reads the trail).
- **Depends on:** ADR-0009, D12 (storage, scan, hold), D06 (role matrix), B12 audit, B14 idempotency and outbox, B25b case evidence.

| Requirement | In r1 | Contract operation | Proof |
|---|---|---|---|
| ECM-101, 102 identity | Yes | `createDocument`, `addDocumentVersion` | IDs stay the same across versions |
| ECM-110, 111, 112 upload | Yes | `putDocumentContent` | Size, type and scope refusals; a failed upload never looks complete |
| ECM-120, 121 metadata | Yes | `createDocument` | Missing required date refused |
| ECM-122 custom fields | No | | Later release |
| ECM-130, 131 type and classification | Yes | `listDocumentTypes` | Unknown type refused; restricted type hidden without the permission |
| ECM-140, 141, 142 versions | Yes | `addDocumentVersion`, `getDocument` | Old version still readable; current changes only after a clean scan |
| ECM-150, 151 links | Yes | `linkDocument`, `unlinkDocument` | Link history kept |
| ECM-160 search by field | Yes | `listDocuments` | Never lists what the caller cannot open |
| ECM-161 text search | No | | Needs ADR-0010 |
| ECM-170, 171 access | Yes | all | Denial test per permission, institution and linked record |
| ECM-172 temporary access | No | | Later release |
| ECM-180, 190, 191 status and verification | Yes | `verifyDocumentVersion`, `rejectDocumentVersion` | Uploader cannot verify |
| ECM-200, 201 required sets | No | | r2; needs each institution's list (D07) |
| ECM-210, 212 expiry | Yes | `listDocuments` | Expired is never shown as valid |
| ECM-211 expiry warnings | No | | Needs D16 for notices; the list can filter by date |
| ECM-280, 281, 290 retention and hold | Reported only | | No deletion exists |
| ECM-320 download | Yes | `getDocumentContent` | Recorded before the first byte is sent |
| ECM-330 content security | Yes | scan worker | Test malware file is quarantined; scanner down means wait |
| ECM-340 integrity | Yes | `getDocumentContent` | A changed stored byte is detected and refused |
| ECM-220 to 271, 300 to 321 | No | | Templates, packages, text recognition, signatures, redaction, archive, export |

**Also excluded:** customer or partner uploads, sending documents out, any file going
to an AI provider, Office files, and viewing inside the page. Files download only.

## Journeys

1. An officer opens a case, chooses a type and a file, and uploads it. It shows
   "Being checked for viruses", then "Ready".
2. A manager opens it, compares it, and marks it verified or rejected with a reason.
3. The officer replaces a blurred photo. The new file takes over once it is clean;
   the old one stays in the history.
4. The scanner finds malware. The file is locked, nobody can download it, and the
   officer is told to get a clean copy.

## Authority and trust

- **TOVARYN owns** all document records and their files. The core banking system is
  neither read nor written by this module, apart from the existing check that a
  customer exists and is visible to the caller.
- **Institution** comes from the verified token, never from the request alone.

```text
Browser -> Caddy -> web (session, same-origin check) -> API
                                                        | permission, type, size
                                                        | encrypt
                                                        v
                                   PostgreSQL (records) + storage (unreadable files)
                                                        ^
                              scan worker: get, decrypt, send to scanner, record result
                                                        |
                                   ClamAV (own network, no secrets, no storage access)
```

## The rest of this pack

- [Permissions](permissions.md)
- [States](state-machine.md)
- [Data](data.md)
- [Storage, scanner and HTTP contract](integrations.md)
- [Screens, threats, operations and capacity](security-and-operations.md)
- `schemas/openapi/mvp-read-and-status.openapi.json`, operations tagged `Documents`
- `schemas/events/document-version-state.v0.1.schema.json`
- [What is built so far](../../../06-API/19-Documents.md)

## Decisions

Accepted as recommended by Ayoola Aina, Owner, 2026-12-30, for made-up data only. A pilot
institution decides each one again.

| # | Question | Accepted answer | Applies to |
|---|---|---|---|
| 1 | The four storage questions | See ADR-0009 | All code |
| 2 | File kinds and size | PDF, JPEG, PNG; 10 MB each | Upload |
| 3 | May the uploader verify their own document? | No, always a second person | Verify |
| 4 | Who may open restricted documents, such as identity papers? | Managers, compliance officers, and the person who uploaded that document | Read |
| 5 | Which document types exist? | None built in. Each institution approves its own; a made-up list for testing only | Upload on a real deployment |
| 6 | Is it acceptable that case documents are visible to everyone who can see cases? | Yes for made-up data; decide with D06 before a pilot. Cases have no branch today. **Replaced on 2026-12-31:** they will follow their case's branch once [cases r1](../../case-management/r1/permissions.md) step 1 is built | Pilot |

## Build order

One issue and one pull request each, with the feature switched off until the last:

1. Records, encryption, `DocumentStore` and upload. Migration, contract and conformance tests.
2. Scan worker and scanner. Quarantine, outage and restart tests.
3. Read, download, versions, links and verification, including case evidence.
4. Screens.
5. Backup, restore and comparison check, capacity measurement, then switch on for the synthetic server.

## Acceptance

| Gate | Exercise | Result | Reviewer and date |
|---|---|---|---|
| R0 design | Review this pack and ADR-0009 | Decisions accepted for made-up data. Independent review NOT RUN | Ayoola Aina, Owner, 2026-12-30 (decisions only) |
| R1 merge | Lint, types, all tests, build, migration from empty and from 0018 | NOT RUN | |
| R2 integration | Storage conformance; scanner outage; denial and duplicate tests | NOT RUN | |
| R3 synthetic release | Journeys, restore, capacity gate | NOT RUN | |
| R4 institution pilot | D04, D06, D12, D15, D27, D29, D30 and named owners | BLOCKED | |
