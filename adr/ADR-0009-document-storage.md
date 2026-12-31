---
id: ADR-0009
title: Document storage
version: 1.0.0
status: Accepted
owner: Architecture
category: Architecture Decision Record
parent: TOVARYN Architecture
last_updated: 2026-12-30
---

# ADR-0009: Document storage

## Status

**Accepted by the owner on 2026-12-30 for the reference build with made-up data
only.** It does not authorize real documents or a production deployment. An
institution's security, privacy and legal owners must review it before a pilot.

## Context

Staff type a reference to evidence today; they cannot attach the document. The
Enterprise Document Management module needs somewhere to keep the files.

What the choice must satisfy:

- TOVARYN has to work in any country, so an institution must be able to keep its
  files in its own country, on its own servers or with its own provider.
- Files can be identity documents: `RESTRICTED` under
  `docs/07-Database/13-Data_Classification.md`.
- `docs/07-Database/01-Database_Architecture.md` section 20 says large binary
  content generally belongs in object storage, not in database columns.
- Nothing may be deleted until retention is decided (D12, D15).
- The reference server is small and shared: 2 CPUs, 12 GB of memory.

## Options

| Option | For | Against |
|---|---|---|
| A. Files on the server's disk, through our own code | Fewest parts | Ties TOVARYN to one machine; an institution's provider would need new code |
| B. Files inside PostgreSQL | One backup, always consistent | Against the database standard; database and backups grow quickly |
| C. **Any storage that speaks the S3 protocol, behind a small TOVARYN interface** | The same code works on a private server or with most cloud providers, in any country | One more service to run and patch when self-hosted |
| D. A managed document platform | Many features ready-made | Ties TOVARYN to one vendor and its countries; duplicates our permissions and audit |

## Recommendation: option C

1. TOVARYN talks to storage through its own `DocumentStore` interface with four
   operations: put once, get, head, list. There is no delete.
2. Each institution's deployment chooses the S3-compatible provider and country.
3. **TOVARYN encrypts every file before it leaves the API**, with a separate key per
   file. The storage service only ever holds unreadable data, so a fault in it, or a
   change of provider, does not expose documents.
4. The storage service has no public address. Files pass through the TOVARYN API,
   which checks permission and records each download. There are no direct links.
5. Versions, holds and history live in TOVARYN's database, not in storage features
   that differ between providers.

### Which service for the synthetic reference server

Read from each project's repository or documentation on 2026-12-30:

| Service | Finding | Fit |
|---|---|---|
| MinIO community | Repository archived; its README says it is no longer maintained | Ruled out |
| Garage 2.6.0 | Maintained. Its compatibility page lists no object versioning or object lock | Possible, but its page does not cover write-once puts |
| SeaweedFS 4.59 | Apache 2.0, very complete. 58 security advisories published in 2026, 19 rated critical | More than we need, with more exposed services to secure |
| **VersityGW 1.12.0** | Apache 2.0, amd64 and arm64 images, one process over an ordinary folder, supports `If-None-Match` on put. 13 published advisories, 1 critical. Its versioning is described as experimental | **Recommended**; we do not use its versioning |

An advisory count is not a safety score: it also reflects how hard a project is
looked at. It matters here because each one is work for whoever runs the server.
Pin the image by digest and read the advisories before each upgrade.

VersityGW is a choice for this server only. A pilot institution picks its own
provider, which must pass the same test suite.

## Virus scanning

Recommended: **ClamAV** in its own container, reached only by the scan worker.

- A file cannot be opened or attached as evidence until its scan is clean. If the
  scanner is down, files wait. They are never let through.
- ClamAV publishes arm64 images. Its documentation recommends at least 3 GiB of
  memory, about 1.2 GiB to hold its signatures and up to 2.4 GiB for a short time
  while they reload. Turning off concurrent reload avoids that peak; scans pause
  during a reload.
- Measured on the reference server on 2026-12-30: about 6.0 GB of memory available,
  3.1 GB of 4 GB swap already used, 68 GB of disk free.
- So it fits on paper, with little to spare beside the other workloads. **It has
  not been run there.** Measure it before enabling documents on that server (see
  the capacity gate in the build pack). If it fails, documents stay off there until
  a larger host exists.

## Consequences

- A lost encryption key means lost documents. The key needs its own backup, kept
  apart from the files.
- Database and files are backed up separately. The order is fixed (database first,
  then files) and a check compares the two after each restore.
- Files pass through the API, so size limits apply. 10 MB per file is proposed.
- Storage grows and never shrinks until retention is approved.
- ClamAV is GPL-2.0. It runs as a separate, unmodified service. An institution's
  legal owner should confirm that is acceptable for how TOVARYN is distributed.

## Evidence still required

- Conformance on arm64: passed on 2026-12-31. The capacity gate on the reference server was
  not met, so documents stay off there. See `ops/runbooks/document-storage.md`.
- For a pilot: the institution's security, privacy and legal owners (D04, D12, D15).

## Migration and rollback

Files are copied between providers unchanged, because they are already encrypted;
only the endpoint setting changes. If the feature is switched off, stored files and
their records stay where they are.

## Decision

Option C, as recommended. The owner accepted all four answers.

| Question | Recommended | Decision | Who and when |
|---|---|---|---|
| Storage approach | C: S3 protocol behind `DocumentStore` | Accepted | Ayoola Aina, Owner, 2026-12-30 |
| Encrypt in TOVARYN before storing | Yes | Accepted | Ayoola Aina, Owner, 2026-12-30 |
| Service on the reference server | VersityGW | Accepted | Ayoola Aina, Owner, 2026-12-30 |
| Virus scanner | ClamAV, subject to the capacity gate | Accepted | Ayoola Aina, Owner, 2026-12-30 |

## Sources

- [MinIO repository](https://github.com/minio/minio)
- [Garage S3 compatibility](https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/)
- [SeaweedFS repository](https://github.com/seaweedfs/seaweedfs) and its [security advisories](https://github.com/seaweedfs/seaweedfs/security/advisories)
- [VersityGW repository](https://github.com/versity/versitygw), [security advisories](https://github.com/versity/versitygw/security/advisories) and [POSIX backend notes](https://github.com/versity/versitygw/wiki/POSIX-Backend)
- [ClamAV Docker documentation](https://docs.clamav.net/manual/Installing/Docker.html)
