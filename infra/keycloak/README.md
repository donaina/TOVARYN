# Keycloak (B08b)

`import/tovaryn-realm.json` defines the **synthetic reference** realm. Keycloak
imports it on first start (`start --import-realm`, see
`infra/compose/docker-compose.yml`) and leaves an existing realm untouched
afterwards, so changes to this file need an explicit realm update or a fresh
`db-keycloak` volume.

## What the realm contains

| Item | Value |
|---|---|
| Realm | `tovaryn` (issuer `${KEYCLOAK_PUBLIC_URL}/realms/tovaryn`) |
| Roles | The API's `PROVISIONAL_ROLES`: `staff.operations_officer`, `staff.operations_manager`, `staff.compliance_officer`, `staff.platform_administrator`. The API derives permissions from them (`apps/api/src/auth/model.ts`). **Provisional, not an approved role matrix.** |
| `tovaryn-api` | Audience only: no login flow. |
| `tovaryn-web` | Public client, authorization code + PKCE S256, no password grant. Redirects only to `${TOVARYN_PUBLIC_ORIGIN}/web/*`. |
| `tovaryn-e2e` | Confidential, password grant, for scripted synthetic tests (`scripts/ci/auth-smoke.sh`). **Remove before any institution use.** |
| Claims | `aud=tovaryn-api`, `tenant_id` and `branch_ids` (user attributes, admin-only), `roles` (realm roles), `kind=staff`. These are the names `DEFAULT_CLAIM_MAPPING` reads. |
| Users | `synthetic.maker` (officer), `synthetic.checker` (manager), `synthetic.compliance` (compliance). Fixed ids, so token `sub` is stable; `scripts/seed-synthetic-identities.sh` creates the matching `staff_user` rows. |
| Hardening | No self-registration, brute-force protection, 5-minute access tokens, refresh-token rotation, password length ≥ 12. |

Secrets and passwords are placeholders (`${TOVARYN_*}`) that Keycloak resolves
from its environment at import; the values live only in `infra/compose/.env`
on the host.

## After a fresh deploy

```bash
scripts/seed-synthetic-identities.sh   # tenant + staff_user rows
scripts/ci/auth-smoke.sh               # real tokens through Caddy; 14 checks
```

## Not yet done

- The web app does not run an OIDC session yet (its image also does not build).
- Production identity federation, MFA and the real role matrix are B34/B35
  decisions with an institution.
