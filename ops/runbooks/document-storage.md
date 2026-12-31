# Document storage runbook

Scope: setting up document storage and virus scanning on the reference server, switching
documents on and off, backup, restore, the document key, and moving to another provider
(issue #199). **Made-up files only.** Alerts and quarantined files are in
[document-scan-worker.md](document-scan-worker.md).

**Losing the document key loses every document.** It is not in any backup.

## What runs

Three services in the Compose profile `documents`. None has a port on the host.

| Service | Holds | Can reach |
|---|---|---|
| `document-store` | Encrypted files | Nothing |
| `document-scanner` | Virus signatures, no secret | The internet, for signatures, and the worker |
| `tovaryn-document-scan-worker` | The document key | Database, storage, scanner |

The API and the worker share an account that can add, read and list files. Storage refuses
it when it tries to delete or replace one. Only `document-store` reads the administrator's
credential, in `infra/compose/secrets/document-store/`.

## Set up and switch on

Do these in order and stop at the first failure. Steps 2 and 7 download images and virus
signatures to the server, so they need the owner's agreement.

1. Deploy the release as in [vps-deploy.md](vps-deploy.md). Documents stay off.
2. Test storage and scanner on this processor (needs a checkout with `npm ci` done):

   ```bash
   npm run test:documents
   npm run test:scanner
   ```

3. Take the "before" samples, 30 minutes with documents still off:

   ```bash
   mkdir -p ~/.tovaryn/capacity/documents
   echo before > ~/.tovaryn/capacity/documents/samples.csv.phase
   nohup scripts/ci/capacity-sample.sh ~/.tovaryn/capacity/documents/samples.csv 15 > /dev/null 2>&1 &
   ```

4. Create the key and credentials, and start storage. Safe to run again:

   ```bash
   scripts/document-setup.sh
   ```

   Copy `~/.tovaryn/document.keys` to a safe place away from this server and its backups.

5. Add the made-up document types for the test institution:

   ```bash
   docker compose -f infra/compose/docker-compose.yml exec -T db-tovaryn psql -U tovaryn -d tovaryn -c "INSERT INTO document_type (tenant_id, code, label, classification, expiry_rule) SELECT id, t.code, t.label, t.class, t.rule FROM tenant, (VALUES ('synthetic_letter','Letter (made up)','CONFIDENTIAL','NONE'), ('synthetic_identity','Identity document (made up)','RESTRICTED','REQUIRED')) t(code, label, class, rule) WHERE tenant.code = 'synthetic-reference' ON CONFLICT DO NOTHING"
   ```

6. In `infra/compose/.env` set `TOVARYN_DOCUMENTS=on` and `COMPOSE_PROFILES=documents`.
   Check that no other `COMPOSE_PROFILES` line exists.
7. Start everything. A new scanner downloads signatures first, and nothing is scanned
   until they are less than seven days old:

   ```bash
   echo documents > ~/.tovaryn/capacity/documents/samples.csv.phase
   docker compose -f infra/compose/docker-compose.yml build tovaryn-document-scan-worker
   docker compose -f infra/compose/docker-compose.yml up -d --wait
   docker compose -f infra/compose/docker-compose.yml logs --tail 20 tovaryn-document-scan-worker
   ```

## Capacity gate

Needs 24 hours with step 7 running. The limits are in
`docs/11-Build-Packs/document-management/r1/security-and-operations.md`.

```bash
node scripts/ci/document-capacity.mjs upload ~/.tovaryn/capacity/documents/uploads.json
docker exec tovaryn-document-scanner clamdscan --config-file=/run/clamav/clamd.conf --reload
```

Scanning stops during a reload, and the waiting files follow. After 24 hours:

```bash
node scripts/ci/document-capacity.mjs verdict ~/.tovaryn/capacity/documents/samples.csv ~/.tovaryn/capacity/documents/uploads.json
pkill -f '[c]apacity-sample.sh .*/capacity/documents/'
```

Record the result here and in the build pack. The 24 test files (about 240 MB) stay.

**If the gate fails:** switch off as below, stop the profile's services, and record it.

## Switch off

Remove both lines from `.env`, then:

```bash
docker compose -f infra/compose/docker-compose.yml up -d tovaryn-api
docker compose -f infra/compose/docker-compose.yml --profile documents stop document-store document-scanner tovaryn-document-scan-worker
```

Screens and routes disappear. Files and records stay. **Never remove the volume
`tovaryn_document-files`.**

## Backup

```bash
export TOVARYN_BACKUP_DIR=~/.tovaryn/backups TOVARYN_BACKUP_KEY_FILE=~/.tovaryn/backup.key
scripts/document-files.sh backup
```

It backs up the database first and then the files, so every file the backed-up database
names is in the copy. Files go to `documents/` in the backup folder, still encrypted. Only
new ones are copied, and old ones are never removed, even when old database backups are.

Nothing runs this on a schedule yet. The folder is on the same server: copy it elsewhere
for it to survive losing the server.

## Comparison check

```bash
scripts/document-files.sh check
```

Opens every file named in the database, exactly as a download would. `missing` and
`unreadable` list the version IDs and make it fail. Treat either as a possible security
incident and keep the evidence. `withoutRecord` counts files left by uploads that broke
off, and is normal.

## Restore drill

```bash
scripts/document-files.sh drill <backup-id>
```

Restores the database and files into throwaway containers with no way out, and opens every
file with the separate key copy. The running stack is not touched. Run it after setup, after
changing the key, and as often as the institution's operations owner decides.

**A real restore:** stop the API and workers. Restore the database as in
[backup-restore.md](backup-restore.md). If the key file is lost, put the separate copy back
at `infra/compose/secrets/documents/keys`, owned by `10001:0`, mode `0440`. With an empty
storage volume run `scripts/document-setup.sh`, then:

```bash
docker compose -f infra/compose/docker-compose.yml --profile documents run --rm -T --no-deps --user "$(id -u):0" -v "$TOVARYN_BACKUP_DIR/documents:/backup:ro" tovaryn-document-scan-worker node apps/api/dist/worker/document-files-main.js restore /backup
```

Run the comparison check before letting anyone back in.

## Changing the document key

New files use the first line of `infra/compose/secrets/documents/keys`; the others still
open older files. **Never remove a line** while any file uses it.

1. Add a line at the top: a new id such as `k2`, a colon, and `openssl rand -base64 32`.
   Do it in an editor with `sudo`, so that the key is not kept in the shell's history.
2. Move the old `~/.tovaryn/document.keys` aside, run `scripts/document-setup.sh` to make
   a new copy, and replace the copy kept elsewhere.
3. Restart the API and the scan worker, then run the comparison check and the drill.

Older files keep their old key. If a key has leaked, this protects new files only;
encrypting the old ones again is not built.

## Another storage provider

Files move unchanged, because they are already encrypted.

1. Run the storage tests against the new provider. Give TOVARYN an account with the same
   rules: add, read and list; no delete; no write without `If-None-Match`.
2. Switch documents off. Back up, then point the storage settings at the new provider.
3. Run `restore` as above, then the comparison check, and switch documents on.

## Evidence, 2026-12-31

On a Mac (amd64), with the same Compose services and eight made-up 10 MB files:

- The account could add, read and list. Deleting and replacing were refused.
- Scans took 1.7 seconds in the middle and 2.9 at most. The scanner used about 1 GB, and
  did not use more while reloading the same signatures.
- With nine-day-old signatures the worker refused to scan, as intended.
- The drill restored and opened all eight files in 18 seconds. With one file removed and
  one altered it failed and named both. A wrong key opened none.

### Reference server, 2026-12-31 (release `7fac5a1`): gate NOT met

Documents were on for about eight minutes, with made-up files, then switched off.

| Limit | Result | |
|---|---|---|
| Swap grows by 200 MB at most | 237 MB after the uploads; 470 MB after the backup and restore drill | **Failed** |
| At least 2.5 GB of memory available | 4.7 GB at the lowest through the uploads | Held |
| 10 MB scan within 60 s, 95th percentile | 8.1 s, waiting time included | Held |
| No container stopped for lack of memory | None | Held |
| Other workloads keep their CPU | 103% of one CPU before (30 minutes), 94% during | Too short to judge |
| 24 hours | Stopped early: swap had already passed its limit | Not done |

- Swap rose about 145 MB during the first signature update and 95 MB more during the uploads.
  Most of the server's swap belongs to other workloads and Fineract. It had 3.15 GB of 4 GB
  in use before documents were switched on and 3.6 GB afterwards.
- The scanner peaked at 1.9 GB (1.8 GiB) during a real signature update, then held about 1 GiB.
  The website and the API each peaked at about 215 MB.
- Storage tests 9 of 9 and scanner tests 6 of 6 passed on arm64.
- All 24 uploads were scanned, four of them sent at once through the website. The backup
  copied 24 files, and the drill restored and opened all of them in 25 seconds.
- Left in place, stopped: the three containers, their volumes, the key and the document types.
  The backup folder holds the 24 files (241 MB). `smoke.sh`, `auth-smoke.sh`,
  `web-login-smoke.sh` and J1 to J6 passed with documents off again.
- Samples: `~/.tovaryn/capacity/documents/` on the server.

Try again on a larger server, or after the owner decides on a different limit.
