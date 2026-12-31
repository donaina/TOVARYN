# Compose

Reference deployment stack for TOVARYN on the Oracle A1 Ubuntu VPS (ARM64)
(ticket B29). This is a synthetic-data test deployment only — no production
banking data, no real institution credentials.

## Stack

| Service | Network | Public port | Role |
|---|---|---|---|
| caddy | public + app | 80, 443 (loopback only) | TLS ingress, reverse proxy |
| db-tovaryn | data (internal) | none | TOVARYN PostgreSQL |
| db-keycloak | data (internal) | none | Keycloak PostgreSQL |
| db-fineract | data (internal) | none | Fineract PostgreSQL |
| keycloak | integration + data (internal) | none | OIDC identity provider |
| fineract | integration + data (internal) | none | CBA test instance |
| tovaryn-api | app + data + integration | none | TOVARYN API |
| tovaryn-worker | data (internal) | none | Notification dispatcher (API image) |
| tovaryn-operation-resolution-worker | data (internal) | none | Alerts on UNKNOWN operations; never calls the CBA |
| tovaryn-operation-execution-worker | data + integration | none | Executes approved requests against the CBA. Profile `cba-writes` only |
| document-store | documents (internal) | none | Encrypted document files. Profile `documents` only |
| document-scanner | scan (internal) + scanner_updates | none | Virus scanner. The only service with a way out to the internet by design. Profile `documents` only |
| tovaryn-document-scan-worker | data + documents + scan | none | Sends files to the scanner and records the result. Profile `documents` only |
| tovaryn-web | app (internal) | none | Next.js staff frontend under `/web`; server-side OIDC sign-in and same-origin API proxy (#137) |

## Identity and authentication

The API refuses to start unless `TOVARYN_AUTH_MODE` is set. Compose sets
`oidc`, and `.env` must provide `OIDC_ISSUER`: the exact `iss` claim Keycloak
puts in tokens, which is its public URL plus `/realms/<realm>`. Keys are
fetched from `http://keycloak:8080/realms/${KEYCLOAK_REALM}/...` over the
private integration network. The dev stub (`TOVARYN_AUTH_MODE=dev`) is refused
when `NODE_ENV=production`. The realm, its clients and the claim mapping are
still B08b; until they exist, no token will verify and every protected route
answers 401.

## Secret files and permissions

Compose (outside Swarm) bind-mounts each secret file with its host owner and
mode. The PostgreSQL containers read theirs as root before dropping privileges,
so mode 0600 for the deploying user works. The API image runs as uid 10001, so
the secrets it reads must belong to that uid:

```bash
sudo chown 10001:10001 infra/compose/secrets/FINERACT_AUTH_HEADER
sudo chmod 0400 infra/compose/secrets/FINERACT_AUTH_HEADER
```

`INTERNAL_CA.crt` (public) and `FINERACT_TLS.p12` (password-protected; Fineract
runs as `nobody`) are 0644. Generate them with `scripts/gen-internal-tls.sh`.

## Networks

- `tovaryn_public` — Caddy only; the single public entry point (80/443).
- `tovaryn_app` — API, worker, web; internal application communication.
- `tovaryn_data` — databases only; internal, no host ports.
- `tovaryn_integration` — Fineract and Keycloak; Keycloak admin and Fineract
  ports are not publicly exposed.

## Startup

1. Copy `infra/compose/.env.example` to `infra/compose/.env` and fill in
   synthetic values. Never commit `.env`.
2. Create `infra/compose/secrets/` files referenced by the compose file
   (DB_PASSWORD, KEYCLOAK_DB_PASSWORD, KEYCLOAK_ADMIN_PASSWORD,
   FINERACT_DB_PASSWORD, FINERACT_AUTH_HEADER).
3. Place TLS certificate/key at `infra/compose/secrets/certs/tls.crt` and
   `tls.key` (self-signed for internal test use; replace with private CA
   certs for institution deployment).
4. Start the stack:
   ```
   docker compose -f infra/compose/docker-compose.yml up -d
   ```
5. Verify all services are healthy:
   ```
   docker compose -f infra/compose/docker-compose.yml ps
   ```

## Startup order (enforced by `depends_on` + healthchecks)

db-tovaryn → db-keycloak → db-fineract → keycloak → fineract → tovaryn-api → tovaryn-worker

Caddy starts after tovaryn-api is healthy. The web service starts after
the API is healthy.

## Security

- Only Caddy publishes host ports (80/443 on 127.0.0.1).
- All internal service ports are unpublished; Caddy proxies over Docker
  networks.
- Keycloak admin console is not exposed publicly.
- Secrets are injected via Docker secrets at startup, never committed.
- No credentials, production customer records or private keys in this repo.

## ARM64

All images pin `platform: linux/arm64` and are built/tested on ARM64
for the Oracle A1 VPS.
