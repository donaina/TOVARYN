# Reference VPS deployment (issue #133)

How the full Compose stack was first deployed to the shared reference VPS on
2026-12-11, and how to repeat it. Synthetic data only. The host runs many
unrelated workloads: touch nothing outside `~/tovaryn/stack` and the
`tovaryn-*` containers, `tovaryn_*` volumes and networks.

## Layout

| Item | Value |
|---|---|
| Release directory | `~/tovaryn/stack` (a `git archive` of the deployed commit; `.release` holds its short SHA) |
| Compose project | `tovaryn` (`COMPOSE_PROJECT_NAME` in `infra/compose/.env`) |
| Ingress | Caddy on `127.0.0.1:18080` (HTTP→HTTPS) and `127.0.0.1:18443` (TLS). Host 80/443 belong to another service. Not reachable from outside. |
| Keycloak public URL | `https://localhost:18443/auth` (through an SSH tunnel) |
| TLS | Caddy: self-signed `localhost` pair in volume `tovaryn_caddy-certs`. Fineract: certificate from the private internal CA (`scripts/gen-internal-tls.sh`). |
| Staff web | `https://localhost:18443/web/` through the SSH tunnel; sign in as a synthetic user (password in `.env`) |
| CBA writes | `tovaryn-operation-execution-worker` (profile `cba-writes`): running since 2026-12-11 for the **synthetic** Fineract only. Stop: `docker compose --profile cba-writes stop tovaryn-operation-execution-worker` |

The earlier B02 Fineract stack (`~/.tovaryn/b02`, project `b02`) was stopped
with `docker compose -p b02 down`; its volumes `b02_*` are kept. Its compose
file gained `init: true` first (backup `docker-compose.yml.bak-20261211`).

## Deploy or update

From a workstation, ship the commit (the VPS needs no GitHub access):

```bash
git archive --format=tar.gz -o stack.tgz <commit>
scp -i <key> stack.tgz ubuntu@<vps>:/tmp/tovaryn-stack.tgz
```

On the VPS:

```bash
cd ~/tovaryn/stack && tar xzf /tmp/tovaryn-stack.tgz && rm /tmp/tovaryn-stack.tgz
cd infra/compose && docker compose build tovaryn-api tovaryn-worker tovaryn-operation-resolution-worker tovaryn-web
cd ~/tovaryn/stack && scripts/ci/deploy.sh && scripts/ci/smoke.sh
scripts/seed-synthetic-identities.sh && scripts/ci/auth-smoke.sh
scripts/ci/web-login-smoke.sh synthetic.maker
(cd infra/compose && docker compose exec -T tovaryn-api node --input-type=module - < ../../scripts/seed-synthetic-fineract.mjs)
node scripts/ci/journeys-smoke.mjs        # J1–J6; no CBA writes without --writes
```

Run these one after another. `auth-smoke.sh` tries a wrong password for
`synthetic.maker` on purpose, and Keycloak then refuses that user for a moment, so
a script running at the same time fails with `no token … (401)` (seen 2026-12-30).

`web-login-smoke.sh` signs in and out as the named user. On 2026-12-30 that user's
open browser session ended at the same time, so expect to sign in again after it.

A changed `Caddyfile` needs `docker compose up -d --force-recreate caddy`:
the file is bind-mounted, and `tar` replaces it with a new inode.

The sign-in theme (issue #174) needs two steps the first time only:
`docker compose up -d --wait keycloak` to add its mount, which signs nobody in
until Keycloak is healthy again (about a minute), then
`scripts/apply-login-theme.sh`, because an existing realm ignores changes to the
realm file. To undo it, run the same `kcadm.sh update` with `loginTheme=`.
Done on the VPS on 2026-12-30.

`tar` never removes a file that a release deleted, and a leftover can break the
build: on 2026-12-30 two old case pages clashed with their replacements. The build
failed before anything was restarted. After unpacking and before building, list
what the release deleted (on the workstation, `<old>` from `.release`) and move
those files out of `~/tovaryn/stack`:

```bash
git diff --no-renames --diff-filter=D --name-only <old> <new>
```

`tar` overwrites tracked files only; `infra/compose/.env` and
`infra/compose/secrets/` persist between releases.

## First-time setup (already done on the reference VPS)

1. Generate `infra/compose/.env` and `infra/compose/secrets/*` on the host with
   random values (`openssl rand`); the values never leave the host. Passwords in
   `.env` must equal the files in `secrets/` (see `infra/compose/README.md`).
2. `scripts/gen-internal-tls.sh` (needs `FINERACT_TLS_KEYSTORE_PASSWORD` in `.env`).
3. `sudo chown 10001:10001 infra/compose/secrets/FINERACT_AUTH_HEADER && sudo chmod 0400 …`
4. Self-signed Caddy pair into the `tovaryn_caddy-certs` volume (`tls.crt`, `tls.key`).
5. `WEB_SESSION_SECRET` in `.env` (`openssl rand -hex 32`).
6. B08b realm values in `.env`: `TOVARYN_PUBLIC_ORIGIN`,
   `TOVARYN_API_CLIENT_SECRET`, `TOVARYN_E2E_CLIENT_SECRET`,
   `TOVARYN_SYNTHETIC_USER_PASSWORD` (generated with `openssl rand`).
7. A db-fineract volume created before `fineract-init/` existed needs
   `CREATE DATABASE fineract_default OWNER fineract;` once.

## Reaching it

```bash
ssh -i <key> -L 18443:127.0.0.1:18443 ubuntu@<vps>
curl -k https://127.0.0.1:18443/health/ready
```

## Evidence, 2026-12-11 (release `56b3d91`)

- `scripts/ci/deploy.sh`: migrations 0001–0015 applied; `/health/live` OK.
- `scripts/ci/smoke.sh`: 12/12 PASS.
- `/health/ready` through Caddy: `ready` (database and CBA up; adapter→Fineract
  TLS verified against the internal CA).
- Anonymous API call: 401. `/auth/realms/master/.well-known/openid-configuration`:
  200, issuer `https://localhost:18443/auth/realms/master`. `/auth/admin/`: 404.
- 18080/18443 listen on 127.0.0.1 only; not reachable from outside.
- Capacity with the stack running: 2 vCPU, 11.6 GiB RAM; TOVARYN containers
  ≈2.2 GiB (Fineract 1.65 GiB, Keycloak 0.32 GiB); host available memory
  ≈5.0 GiB; load average ≈5 on 2 cores (other workloads); disk 55% used,
  69 GiB free.

B08b, 2026-12-11: realm `tovaryn` imported, identities seeded,
`scripts/ci/auth-smoke.sh` 14/14. It covers token issue, a wrong password,
anonymous and tampered tokens, role-based denials, cross-tenant denial and a
case created by the maker.

Web sign-in, 2026-12-11 (#137): `tovaryn-web` is healthy (≈52 MiB), and
`scripts/ci/web-login-smoke.sh` passes 15/15 for `synthetic.maker`,
`synthetic.checker` and `synthetic.compliance`. The script follows the
Keycloak form, the callback, the httpOnly cookies, a proxied read and a
role-checked write, refuses a cross-origin write, and checks logout.

Synthetic CBA data and J1–J6, 2026-12-11 (#140): the seed created one
savings product (id 1, USD, 0%), three synthetic clients (ids 1–3) and one
submitted application (id 1), all through the Fineract API; a second run
created nothing. `node scripts/ci/journeys-smoke.mjs` passes 41/41 without CBA
writes: J1 reads from the real Fineract; J2–J4 maker-checker rules are
enforced and rejected requests queue no operation; J5 case lifecycle; J6
counts, metrics, queue and audit with denials. The first run found the
dashboard-counts 500 (fixed in #140).

CBA writes, 2026-12-11 (#140): with the owner's go-ahead, the
`cba-writes` worker was started on the synthetic VPS. `journeys-smoke.mjs
--writes` passes 53/53 and the no-writes run 43/43. J2/J3/J4 approvals are
accepted (202) and executed by the worker; the CBA holds exactly one client per
J2 run, one more pending application per J3 run, and client 3's new phone.
Across the runs, 12 operations are SUCCEEDED; none FAILED or UNKNOWN. The
first writes run found the ignored `query` search parameter (customer search
returned every client); a read-only probe and the fix are recorded in
`docs/11-Build-Packs/onboarding/r1/integrations.md`.

Restore drill, 2026-12-11 (#144): backups go to `~/.tovaryn/backups`, and the
key to `~/.tovaryn/backup.key` (0600, outside the stack directory). Restores
into an isolated container pass on this host (10–14 s) and off-host. See
`ops/runbooks/backup-restore.md`.

## Capacity, 2026-12-11 (#146)

`scripts/ci/capacity-run.sh` samples the host every 3 s
(`capacity-sample.sh`) through each phase:
- idle;
- restarting Keycloak, Fineract and the API one at a time;
- a bounded load probe (`load-probe.mjs`): real tokens, CBA reads, TOVARYN
  reads and case writes, no CBA writes. The probe stops before the next step
  if host load1 exceeds 8, errors exceed 5%, or p95 exceeds 5 s.

Results are in `~/.tovaryn/capacity/<run>/`.

**Host:** 2 vCPU (Arm Neoverse-N1), 12 GB RAM, 4 GB swap with about 2.9 GB in
use before the run.

| Phase | Host CPU avg / max | load1 max | Mem available min | TOVARYN CPU avg / max (% of one core) | TOVARYN mem max | Other workloads CPU avg |
|---|---|---|---|---|---|---|
| Idle | 93.5 / 100% | 5.97 | 4781 MB | 3.7 / 19% | 2038 MiB | 162% |
| Keycloak restart | 97.6 / 100% | 9.42 | 5066 MB | 37 / 70% | 1863 MiB | 137% |
| Fineract restart | 95.5 / 100% | 8.85 | 4933 MB | 61 / 131% | 2183 MiB | 102% |
| Load (c = 1, 2, 4) | 91.0 / 99.9% | 8.79 | 4592 MB | 73 / 112% | 2539 MiB | 78% |

- **Startup to healthy:** Keycloak 59 s, Fineract 276 s, API 6 s.
- **Memory, idle → peak:**
  - Fineract 1270 → 1763 MiB;
  - Keycloak 497 → 541 MiB;
  - API 36 → 72 MiB;
  - each database ≤ 81 MiB;
  - web 46 MiB;
  - each worker ≤ 23 MiB.

| Concurrency | req/s | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|
| 1 | 13.8 | 20 ms | 190 ms | 312 ms | 0% |
| 2 | 37.8 | 25 ms | 192 ms | 284 ms | 0% |
| 4 | 42.0 | 48 ms | 352 ms | 681 ms | 0% |

The probe stopped before concurrency 8 (load1 8.79 > 8). At concurrency 4,
CBA reads were the slow path: accounts p95 631 ms and search p95 333 ms,
against at most 131 ms for TOVARYN's own routes. Afterwards `smoke.sh` and
J1–J6 passed. The probe left 139 synthetic `LOAD_PROBE` cases.

**Headroom judgement (synthetic use):**
- **Memory: sufficient.** At least 4.5 GB stayed available at every peak.
- **CPU: none.** Other workloads keep the 2 vCPUs about 93% busy before
  TOVARYN runs. Startup and modest load (about 40 req/s from four clients)
  push load1 to about 9 and take CPU from the co-tenants: their share fell
  from about 162% to 78% during the probe.
- **Verdict (uncapped):** the stack fits for demonstrations and light synthetic testing.
  It does **not** meet the capacity gate's "safe headroom" for sustained load
  without affecting other workloads. Per
  `docs/09-Implementation/14-Oracle_VPS_Deployment_Plan.md` §Capacity gate,
  move a component (Fineract is the largest) or use a larger shape. Do not
  trim durability or audit.

### Resizing for CPU headroom (owner decision, 2026-12-11)

The owner chose a larger shape over moving a component. The instance is
`VM.Standard.A1.Flex`, 2 OCPU / 12 GB, in `phx` (AD-3), read from the
instance metadata service.

**Status: blocked (2026-12-11).** The owner cannot resize while the account
is on the free tier. The capacity gate stays **not met** for sustained load.
The procedure below applies once a larger shape is available.

**Target:** 4 OCPU / 24 GB. That roughly doubles CPU, with no other change to
TOVARYN. Oracle's Always Free A1 allowance has been 4 OCPU / 24 GB in total per
tenancy; check the tenancy's limits and billing before saving, because anything
above the allowance is billed.

**Before resizing:**
- Changing a Flex shape's OCPUs or memory **reboots the instance**. Every
  workload on the host stops for the reboot, not only TOVARYN.
- Docker starts at boot (`systemctl is-enabled docker` = `enabled`). All
  `tovaryn-*` containers use `restart: unless-stopped`, so they come back
  without action. Fineract takes about 5 minutes to become healthy.
- Some **other workloads' containers have restart policy `no`** and will stay
  stopped after the reboot: `echo-postgres-1`, `echo-redis-1`, `echo-nats-1`
  (the other `echo-*` services depend on them), `kobo-insights-web-1`,
  `kobo-insights-api-1`, `tender_taussig` and `adoring_thompson`. Their owners
  need to start them again. TOVARYN runs never touch them.
- Take a fresh backup first: `scripts/backup.sh`.

**Resize (owner, in the Oracle Cloud console):**
1. Compute → Instances → select the instance.
2. More actions → Edit → Edit shape.
3. Keep `VM.Standard.A1.Flex`; set OCPUs to 4 and memory to 24 GB.
4. Save changes, which reboots the instance.

**After resizing:**
1. Confirm `nproc` = 4 and `free -g` shows about 23 GB.
2. Wait until every `tovaryn-*` container is healthy.
3. Run `scripts/ci/smoke.sh`, `scripts/ci/auth-smoke.sh` and
   `scripts/ci/journeys-smoke.mjs`.
4. Re-run `scripts/ci/capacity-run.sh` and record the new results here.
   The gate passes only if idle CPU leaves headroom and the probe completes
   every step without slowing the other workloads.

### CPU caps (#148, 2026-12-11)

Resizing is blocked, so every TOVARYN service now has a hard `cpus` cap and
`cpu_shares: 256` (other containers default to 1024). The other workloads win
any contention, and TOVARYN slows down instead. Defaults are in
`docker-compose.yml` and can be raised from `.env` (`TOVARYN_CPUS_*`,
`TOVARYN_CPU_SHARES`) on a dedicated host. Applied caps, in CPUs:

| Fineract | Keycloak | API | Caddy, db-tovaryn, db-fineract | Web | db-keycloak, each worker |
|---|---|---|---|---|---|
| 0.6 | 0.5 | 0.4 | 0.25 each | 0.2 | 0.1 each |

Check them with
`docker inspect -f '{{.HostConfig.NanoCpus}} {{.HostConfig.CpuShares}}' <container>`.
Fineract's healthcheck `start_period` is 600 s and Keycloak's is 180 s, so a
capped start is not marked unhealthy. A full recreate took 486 s.

**Capped capacity run** (`~/.tovaryn/capacity/20261211T153559Z/`, same
procedure as above):

| Phase | Host CPU avg / max | load1 max | Mem available min | TOVARYN CPU avg / max | TOVARYN mem max | Other workloads CPU avg |
|---|---|---|---|---|---|---|
| Idle | 62.4 / 94.5% | 4.64 | 5257 MB | 3 / 8% | 1795 MiB | 94% |
| Keycloak restart | 75.7 / 87.7% | 4.83 | 5151 MB | 37 / 54% | 1955 MiB | 90% |
| Fineract restart | 83.8 / 92.4% | 6.73 | 5275 MB | 52 / 69% | 1729 MiB | 84% |
| Load (c = 1, 2, 4) | 86.6 / 100% | 9.48 | 4993 MB | 41 / 84% | 1959 MiB | 106% |
| Cool-down | 94.7 / 100% | 9.81 | 4803 MB | 4 / 13% | 1958 MiB | 150% |

- **Startup to healthy:** Keycloak 47 s, Fineract 339 s (276 s uncapped),
  API 7 s.

| Concurrency | req/s | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|
| 1 | 10.7 | 24 ms | 281 ms | 445 ms | 0% |
| 2 | 27.2 | 31 ms | 276 ms | 468 ms | 0% |
| 4 | 19.7 | 94 ms | 770 ms | 1271 ms | 0% |

The probe stopped after concurrency 4 (load1 9.81 > 8). During that step the
other workloads ran at 120–150% while TOVARYN was held to 30–50%. CBA reads were
the slowest calls: search p95 1046 ms and accounts p95 1161 ms. TOVARYN's own
routes stayed at or below 221 ms. Afterwards `smoke.sh`, `auth-smoke.sh` and
J1–J6 (43 checks) passed, and every container was healthy.

**Judgement:**
- **Co-tenants are protected.** TOVARYN peaked at 84% of one core (112%
  uncapped). The other workloads' CPU did not fall under TOVARYN load: 106%
  average against 94% at idle. In the uncapped run it fell from 162% to 78%.
  Their idle use differed between the runs, so the within-run comparison is
  the evidence.
- **TOVARYN is slower under contention.** Throughput fell at concurrency 4,
  and p95 rose to 770 ms.
- **Gate:** met for **synthetic demonstration and testing only**, with caps
  applied. It is **not** met for a pilot or sustained load. That needs a larger
  or dedicated host, where the caps can be raised.

## Cases, 2027-01-01 (release `f77b83f`)

Owner's go-ahead: deploy and load the made-up lists, synthetic server only.

- **Before:** release `7fac5a1`. An encrypted backup was taken, and migrations 0022–0025
  applied cleanly to a restored copy of it.
- **Deploy:** 25 migrations, every TOVARYN container healthy. Documents stay off.
- **Before loading:** `smoke.sh`, `auth-smoke.sh`, `web-login-smoke.sh` (maker) and J1–J6
  passed. A second backup, `b30-20270101T031006Z`, passed a full restore (39 tables,
  2133 rows).
- **Loading:** run twice. The second run left every list row unchanged.
- **After loading:** `smoke.sh` 13, `auth-smoke.sh` 14, `web-login-smoke.sh` 15 for each of
  the three staff, J1–J6 46 (without CBA writes). All passed.
- **Who sees what**, each person's whole list compared with the database:

| Person | Sees | Cases |
|---|---|---|
| `synthetic.maker` | `north`, not restricted | 4 of 297 |
| `synthetic.checker` | every case | 297 of 297 |
| `synthetic.compliance` | `north` and `south`, restricted too | 6 of 297 |

  Also checked: opening a case in another branch is refused (403), as is an unlisted type
  (400); a case in another branch or a restricted case reads as not found (404); a complaint
  opens with a deadline.

**Do not roll back past `f77b83f`.** Branches, a restricted case and a complaint now exist.
Fix forward; the rollback images tagged `7fac5a1` are no longer safe to use.

Not done: a load run with the lists loaded, a CBA write (`--writes`), and a look at the
screens on this server in a browser. 291 older cases have no branch, so only the checker sees them.

`restore.sh` reports a false failure when the backup is older than the migrations it
applies: it compares the migration count with the backup's. Everything else in that
rehearsal passed.
