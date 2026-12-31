# Document scan worker runbook

Scope: the issue #193 process that scans uploaded documents for viruses. It is
off by default; [document-storage.md](document-storage.md) covers setting it up. Made-up files only.

Start it with `npm run start:document-scan-worker` after a build. It opens no port. It
uses the API's document settings plus the scanner's address (see `.env.example`), and
refuses to start if anything is missing. More than one copy may run.

A file nobody could scan is never released. If in doubt, leave it waiting.

## Alerts

Alerts are `document_alert` lines at level `error`. They repeat every 15 minutes while they
last, and `document_alert_ended` follows. **Nothing sends them to a person yet**: someone
must watch the log.

| `alert` | Meaning | What to do |
|---|---|---|
| `malware_found` | A file is locked for good | See below |
| `scanner_not_ready` | No answer, or it missed a test sample (`scanner_configuration`) | Check that the scanner is running. It needs about a minute to start. For `scanner_configuration`, check that `AlertEncrypted` is on |
| `signatures_old` | Older than 48 hours; scanning continues | Check that the scanner can reach its update service |
| `signatures_too_old` | Older than 7 days; **scanning has stopped** | The same. Files are scanned once it has updated |
| `oldest_wait` | A file has waited over 15 minutes | Look for one of the other alerts |
| `storage_failed` | Storage did not answer | Check the storage service |
| `space_low` | Free disk is under the limit (20 GB); **new uploads are refused**, scanning continues | Free space on the host, not in document storage. Nothing there may be deleted |
| `file_not_opened` | A stored file is missing, altered, or its key is not configured | Check the key file first. Otherwise treat it as a possible security incident and keep the evidence |

Failed files are tried again after 30 seconds, doubling to at most an hour. If the worker is
killed during a scan, that file is picked up again within five minutes.

## A quarantined file

1. Nobody can open it and it cannot be released. Do not try to extract it.
2. The audit trail has `document.quarantined` with the scanner, its signatures and what it
   found. The document shows who uploaded it.
3. Ask that person for a clean copy, and have the computer it came from checked.
4. If you believe the scanner is wrong, the person can upload a fresh copy as a new document.

## What it writes

State, audit and event are saved together. Actions: `document.scan_passed`,
`document.quarantined`, `document.scan_refused`, `document.upload_abandoned`. Logs carry ids
and states, never titles or file names.
