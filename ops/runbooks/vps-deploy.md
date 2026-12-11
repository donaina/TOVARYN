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

A changed `Caddyfile` needs `docker compose up -d --force-recreate caddy`:
the file is bind-mounted, and `tar` replaces it with a new inode.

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

Not yet evidence for Gate G4: capacity has not been measured.
