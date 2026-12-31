---
id: BOS-IMPL-BUILD-PACK-DOCUMENTS-R1-SECURITY
title: Document management screens, security and operations — r1
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Build Pack
parent: Module Build Packs
last_updated: 2026-12-30
---

# Document management screens, security and operations — r1

## Screens

No new menu item. Documents appear where the work is.

| Place | What is added |
|---|---|
| Case, customer and request pages | A "Documents" list: title, type, state, checked by, expiry; and "Add a document" |
| Document page | Current file, download, earlier versions, linked records, verify or reject, replace |

- The form shows accepted kinds, the size limit and progress, and works by keyboard with
  an ordinary file button. Dragging is an extra.
- States are written in words, never by colour alone, and changes are announced to
  screen readers. The page checks for the scan result while it is open.
- Every state in the state document has its own message saying what to do next. A
  quarantined file says to ask for a clean copy and not to open the original.
- With no approved document types, the form explains that and offers no upload.
- Buttons follow the person's permissions; the API decides.
- A download is fetched first and then saved, so a refusal is shown on the page.
- The audit trail names document actions in words even while documents are off, because
  earlier entries stay readable. (Added in step 4.)

## Threats

| Threat | Control | Test |
|---|---|---|
| Reading another institution's or colleague's document | Two checks on every read; 404 | Denial test for each permission, institution and linked record |
| Malware reaching staff | No download until clean; scanner failure means wait | Standard harmless test file; scanner stopped |
| A web page or script disguised as a photo | Three kinds only, decided from content; always downloaded, never displayed | Disguised files; response headers |
| A file that attacks the scanner | Own container and network, memory limit, no secrets, no storage access | Network test from inside the scanner |
| Storage service broken into | Files are unreadable without the master key, and any change is detected | Changed byte; files read directly from the disk |
| Swapping one file for another in storage | Institution and version bound into the encryption | Swap test |
| Filling the disk | Size limit, uploads per person per hour, stop uploads when free space is low | Limit tests |
| Tricks in file names | Name kept for display only and cleaned; never used as a path | Path and control-character names |
| Quiet browsing of identity papers | Every download recorded with who and when; refusals too | Audit test |
| Clearing one's own upload | Uploader cannot verify | 409 test, also for two at once |
| Real papers on the test server | Notice on the form; made-up files only | Review |

**Remaining risks to accept or fix:** a clean scan can miss new malware; the bytes travel
unencrypted between the scan worker and the scanner on a private network of one host;
someone allowed to download can still share the file; the master key sits in a file on
the server until a key manager is chosen (D27).

## When something is down

| Down | Effect |
|---|---|
| Storage | Lists work; upload and download answer 503. The rest of TOVARYN is unaffected, and readiness stays green with documents reported as degraded |
| Scanner | Uploads are accepted and wait |
| Scan worker | The same; its lease expires and another run picks the file up |
| Core banking system | Customer documents cannot be opened, because the customer check fails; case and request documents still can |

## Measures and alerts

Uploads and refusals by reason, waiting scans and the oldest wait, quarantined files,
signature age, storage used and free, download failures. Alert on: oldest wait over 15
minutes; any quarantine; any file that fails to open; signature age; free space under
20 GB. Labels never contain titles, names or document IDs.

## Limits proposed

Built in step 5: free space is read from the disk the API runs on, so the stop works only
where files are on that same disk, as on the reference server. Storage elsewhere needs its
own limit. Not built: showing documents as degraded in the readiness answer.

| Item | Proposal |
|---|---|
| File size | 10 MB |
| Uploads being processed at once, per API process | 4 |
| Uploads per person | 60 an hour |
| Stop accepting uploads | Free disk under 20 GB |
| Expected volume, availability, recovery targets | Not known. Each institution sets them (D28) |

## Capacity gate on the reference server

**Run on 2026-12-31 and not met:** swap grew by 237 MB. Documents are off on that server.
Results and steps are in `ops/runbooks/document-storage.md`.

Run before switching documents on. Add storage and scanner under CPU caps and the lower
CPU share used by the other TOVARYN services, then watch for 24 hours, including one
signature reload and 20 uploads of 10 MB.

It passes only if all of these hold:

- at least 2.5 GB of memory stays available;
- swap in use does not grow by more than 200 MB;
- no container is stopped for lack of memory;
- a 10 MB scan finishes within 60 seconds at the 95th percentile;
- other workloads keep the CPU they used before, as measured in the CPU cap run.

`scripts/ci/document-capacity.mjs` measures the first four. The last is for a person to judge.

If it fails: remove the scanner and storage, keep documents off, and record the result.

## Release and rollback

`TOVARYN_DOCUMENTS=off` by default. While off, the routes answer 404 and the screens show
nothing. To go back, switch it off; stored files stay.

Runbooks: `ops/runbooks/document-scan-worker.md` (a quarantined file; scanner down or out
of date) and `ops/runbooks/document-storage.md` (setup, backup, restore and comparison
check; changing the key; replacing the storage provider).

## Not decided here

D04, D06, D12, D15, D27, D28, D29 and D30 all apply before real documents. Synthetic use
needs only the decisions listed in the [README](README.md).
