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

## Scripts

- `scripts/backup.sh` — dump, encrypt, store off-host, prune by retention.
- `scripts/restore.sh` — locate, decrypt, restore into clean stack, verify,
  record recovery time.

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

Restore steps:
1. Locate the backup by file path or `b30-*` id.
2. Decrypt with OpenSSL AES-256-CBC + PBKDF2.
3. Start a clean `db-tovaryn` container and apply pending migrations.
4. Load the decrypted dump into a fresh `public` schema.
5. Verify: all expected tables present, `schema_migrations` current,
   `external_links` integrity (no dangling or blank references), row counts.
6. Record recovery time (start → end) in `$BACKUP_DIR/<restore-id>.restore.manifest.json`.

## Verification after restore

The restore script checks:

- **Expected tables present** — every table in the B06/B05a baseline plus
  `external_link`, notification, and retention tables exists in `public`.
- **Schema migrations current** — `schema_migrations` count is not below the
  count recorded in the backup manifest.
- **external_links integrity** — no row references a missing
  `operational_request` or `case_record`, and no `source_entity_id` is blank.
  This confirms DB and external-link consistency after restore.

Any failure aborts with a non-zero exit and leaves the stack running for
inspection.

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
