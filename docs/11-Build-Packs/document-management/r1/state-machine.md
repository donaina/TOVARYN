---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1-STATEMACHINE
title: Document management states — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document management states — r1

A version has two separate states: is the file safe to open, and has someone checked it.

## File state

```text
AWAITING_CONTENT --file stored--> SCANNING --clean--> AVAILABLE
        |                            |---malware---> QUARANTINED   (final)
        |                            `---unreadable-> REFUSED      (final)
        `--no file for 24 hours--> ABANDONED                       (final)
```

| State | Shown to staff as | Can be downloaded |
|---|---|---|
| `AWAITING_CONTENT` | Upload not finished | No |
| `SCANNING` | Being checked for viruses | No |
| `AVAILABLE` | Ready | Yes |
| `QUARANTINED` | Locked: a virus was found | No, by anyone |
| `REFUSED` | Could not be checked: password-protected, or too complex for the scanner | No |
| `ABANDONED` | Upload not finished | No |

Nothing returns from a final state. The fix is always a new version. The database refuses
the last three scan outcomes unless the matching scan result is recorded with them.

The scanner does not notice a damaged file: ClamAV 1.5.5 calls a cut-off PDF clean. Such
a file becomes `AVAILABLE` and simply does not open properly. (Corrected in step 2.)

## Check state

| From | To | Who | Needs |
|---|---|---|---|
| `UNVERIFIED` | `VERIFIED` | A verifier other than the uploader | File is `AVAILABLE`, not past its expiry date |
| `UNVERIFIED` | `REJECTED` | The same | A reason, 1 to 1000 characters |
| `VERIFIED` | `REJECTED` | The same | A reason; corrects a mistake |

`REJECTED` is final. The version keeps the latest reason only: rejecting a verified version
replaces the verifier's note. Who decided and when stays in the audit trail, without the text.

**Expired** is worked out from the expiry date when read, using the
institution's time zone if it has one and UTC until then; it is never stored, so it
cannot be out of date. An expired document is always labelled expired, even if verified.

## Current version

The newest `AVAILABLE` version. A replacement that is still being scanned, or fails its
scan, does not displace the one in use. A new current version starts `UNVERIFIED`, and
the screen says that the check applied to the earlier one.

## Rules when things happen at once

- Each change is one conditional update; if two people decide together, one gets 409.
- Every changing request except the file upload carries an `Idempotency-Key`.
- The file upload is naturally repeatable: the same bytes for the same version answer
  200, different bytes answer 409.
- State, audit record and outbox event commit in one transaction.

## Uncertain outcomes

Storing a file has no effect outside TOVARYN, so there is no `UNKNOWN` state here.
If storage does not answer, the version stays `AWAITING_CONTENT` and the person tries
again. Each try uses a new key and a new object name, so a late write from the first
cannot replace the second. A leftover object is reported by the comparison check.
