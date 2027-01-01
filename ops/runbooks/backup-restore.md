# Backup and restore runbook (ticket B30)

Off-host encrypted backup of TOVARYN-owned persistent data, restore into a clean
test stack, recorded recovery time and retention, with DB and external-link
consistency verification after restore.

## Scope

**Backed up:** the `db-tovaryn` PostgreSQL database only — TOVARYN-owned schema
(tenant, staff_user, case_record, workflow_*, operational_request, operation,
idempotency_record, outbox_event, processed_event, audit_event, profile_config,
notification_*, retention_*, external_link).

**Not backed up:** `db-keycloak` and `db-fineract` are vendor/CBA-owned
databases (AGENTS.md CBA boundary, Data_Ownership_Model §31). They are managed by
their own lifecycle and must not be included in TOVARYN backups.

**Document files** are backed up by `scripts/document-files.sh`, which runs this backup
first. Until documents are switched on there are none. See
[document-storage.md](document-storage.md).

## Scripts

- `scripts/backup.sh` — dump, encrypt, store off-host, prune by retention.
- `scripts/restore.sh` — locate, decrypt, restore into an **isolated throwaway
  container**, verify, record recovery time. It never touches the running stack
  (issue #144: the earlier version dropped the live `db-tovaryn` schema).

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `TOVARYN_BACKUP_DIR` | `./backups/` | Off-host backup directory (outside the compose project). |
| `TOVARYN_BACKUP_KEY_FILE` | — | Path to a file containing the encryption key (preferred). |
| `TOVARYN_BACKUP_KEY` | — | Encryption key value (mutually exclusive with KEY_FILE). |
| `TOVARYN_BACKUP_RETENTION_COUNT` | `30` | Number of most recent backups to keep. |

Never set `TOVARYN_BACKUP_KEY` on the command line (it appears in the process
list). Use `TOVARYN_BACKUP_KEY_FILE` pointing at a key file with restrictive
permissions (`chmod 600`).

## Backup

```bash
# Generate a key once and store it safely off-host (never with the backup):
head -c 32 /dev/urandom | base64 > /etc/tovaryn/backup.key
chmod 600 /etc/tovaryn/backup.key

# Run the backup (stack must be running):
TOVARYN_BACKUP_DIR=/var/backups/tovaryn \
  TOVARYN_BACKUP_KEY_FILE=/etc/tovaryn/backup.key \
  scripts/backup.sh
```

Output: an encrypted dump (`b30-<ts>.sql.gz.enc`) and a JSON manifest
(`b30-<ts>.manifest.json`) in `TOVARYN_BACKUP_DIR`. The plaintext dump is
deleted immediately after encryption. Backups older than
`TOVARYN_BACKUP_RETENTION_COUNT` are pruned automatically.

## Restore

```bash
# Restore a specific backup by file:
TOVARYN_BACKUP_DIR=/var/backups/tovaryn \
  TOVARYN_BACKUP_KEY_FILE=/etc/tovaryn/backup.key \
  scripts/restore.sh /var/backups/tovaryn/b30-20261207T210000Z.sql.gz.enc

# Or by backup id (matched against manifests):
TOVARYN_BACKUP_DIR=/var/backups/tovaryn \
  TOVARYN_BACKUP_KEY_FILE=/etc/tovaryn/backup.key \
  scripts/restore.sh b30-20261207T210000Z
```

Restore steps (each timed):
1. Locate the backup by file path or `b30-*` id; check the encrypted file
   against the manifest checksum.
2. Decrypt with OpenSSL AES-256-CBC + PBKDF2; check the plaintext checksum.
3. Start a new `postgres:16-alpine` container with `--network none` and no
   published port. It is not part of the Compose project and is removed at the
   end (`TOVARYN_RESTORE_KEEP=1` keeps it for inspection).
4. Load the dump, then check the migration count and every table's rows (below).
5. Apply any migration newer than the backup, then check the tables and links.
6. Write `<restore-id>.restore.manifest.json` (`TOVARYN_RESTORE_OUT_DIR`,
   default the backup directory) with per-phase timings.

The same command runs on any Docker host, including macOS (bash 3.2), which is
how an off-host copy is proven restorable.

**Restoring over the live database** is not done by this script. Stop the API
and all workers, take a fresh backup of the current state, restore into an
isolated container and verify it first, then load into `db-tovaryn` and run
`scripts/ci/smoke.sh`. Coordinate the CBA's own restore point first (see Limits).

## Verification after restore

The restore script checks:

- **Checksums**: the encrypted and decrypted files match the manifest.
- **Expected tables present**: every baseline table, plus the `external_link`,
  notification and retention tables.
- **Schema migrations**: the loaded count equals the manifest's.
- **Every table's row count** equals the count taken from the dump's own `COPY`
  blocks at backup time (`table_row_counts`), and every table in the manifest
  is checked. This is what detects a partial load. Rows are counted before any newer
  migration runs, because a migration can add rows.
- **external_links integrity**: no row references a missing
  `operational_request` or `case_record`, and no `source_entity_id` is blank.

Any failure exits non-zero. The live stack is never involved.

## Restoring a backup older than the release, 2027-01-01 (issue #217)

Until this fix, a backup older than the newest migration was reported as a failed
restore although its data was complete. Synthetic data, fixed script:

| Where | Backup | Result |
|---|---|---|
| VPS | 21 migrations, 4 newer applied (the one misreported before) | passed, 30 tables, 2075 rows |
| VPS | 25 migrations, none newer | passed, 39 tables, 2133 rows |
| VPS | the first one, with one count altered in its manifest | failed: `audit_event has 717 rows, dump had 718` |
| Mac, `/bin/bash` 3.2 | 25 migrations, then one that adds a row to `tenant` | passed; the old script failed it |

## Drill evidence, 2026-12-11 (issue #144)

Reference VPS, synthetic data, backup `b30-20261211T113110Z` (49 KB encrypted,
25 tables, 523 rows, 8 external links, 15 migrations):

| Where | Runs | Result | Recovery time |
|---|---|---|---|
| VPS, isolated container | 4 | all tables and rows match | 10.4 s, 13.0 s, 11.1 s, 14.2 s |
| Off-host (developer Mac, `/bin/bash` 3.2) | 2 | all tables and rows match | 12.1 s, 11.7 s |

- The live `db-tovaryn` kept the same start time and counts before and after.
  No restore container was left behind.
- **Negative checks:** a manifest with one altered row count fails
  (`audit_event has 187 rows, dump had 188`), and a wrong key fails to decrypt.
- **Defects found by the drill and fixed:**
  - `docker exec -i` in the row-count loop consumed the table list, so only one
    table was checked while the restore reported success (now guarded by a
    checked-equals-expected rule);
  - bash 3.2 broke the seconds formatting, leaving the restore manifest
    invalid (the manifest is now validated).
- Most of the time is starting PostgreSQL and verifying; loading takes about
  1 s at this size.

## Limits

- **Only TOVARYN data is backed up.** Keycloak is reproducible from the realm
  import plus `scripts/seed-synthetic-identities.sh`. Fineract is the CBA and
  owns its own backups. After a real restore, external links and operation
  outcomes refer to CBA ids as of the backup time: reconcile them against the
  CBA's restore point before reopening.
- **The VPS backup directory (`~/.tovaryn/backups`) is on the same host.** Off
  host means copying the encrypted file and manifest elsewhere (as in the
  drill), with the key kept apart.

## Recovery time

Each restore writes a `.restore.manifest.json` with `recovery_time_ms` and
`recovery_time_seconds`. Track these across restores to confirm the recovery
objective is met for the reference deployment.

## Retention

Backups are retained for `TOVARYN_BACKUP_RETENTION_COUNT` most-recent runs
(default 30). Older backups (encrypted dump + manifest) are removed on each
backup run. No automatic deletion of database rows occurs — retention here
refers to backup artifacts only. Audit-event retention/deletion is B12.2b and
remains unimplemented.

## Security

- Backups are encrypted at rest; the encryption key is never stored with the
  backup and never committed.
- The backup directory must be off-host (outside the Oracle VPS compose project)
  and access-restricted.
- Restore manifests and backup manifests contain no secrets or customer data
  (checksums and timestamps only).
