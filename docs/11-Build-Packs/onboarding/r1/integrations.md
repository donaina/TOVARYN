# Onboarding integrations — r1

## Provider

Apache Fineract `1.17.0-SNAPSHOT` (commit `bfdc70c`, closest tag `1.16.1`), verified via B03 deployed-version contract probes on the Oracle VPS. Sanitized request/response/error fixtures at `b02/fixtures/probe-results.md`. Auth: Basic `mifos`/`password` (synthetic default), tenant header `Fineract-Platform-TenantId: default`, base path `/fineract-provider/api/v1` over HTTPS `:8443`.

## Client search probe (issue #140, 2026-12-11)

Read-only GETs against the deployed `bfdc70c` on the reference VPS, with six synthetic clients:

| Request | Result |
|---|---|
| `GET /clients?query=<name>` | **Ignored**: all 6 clients returned |
| `GET /clients?displayName=Syn` / `ynthetic` / `Ada S` | Substring match: 3 / 3 / 1 |
| `GET /clients?displayName=SYNTHETIC` / `syn` | 0: case-sensitive |
| `GET /clients?lastName=<exact>` / `firstName=Dayo&lastName=<exact>` | 1 |
| `GET /clients?lastName=Journey` (prefix) / lower-cased exact | 0: exact, case-sensitive |
| `GET /clients?officeId=1&lastName=<exact>` | 1 |
| `GET /clients?externalId=<id>` | 1 |
| `GET /clients?displayName=Synthetic&limit=2&offset=2` | 1 (third match): paginates |

Consequences, fixed in #140:

- **Customer search:** it sent `query`, so it returned every client. It now sends `displayName`, a case-sensitive substring filter.
- **Duplicate check before client create:** it sent `query` with `limit=100`, so it saw only the first 100 clients and could miss an existing match. It now narrows with exact `firstName`, `lastName` and `officeId`, and still compares the results exactly.

## Savings product probe (issue #141, 2026-12-11)

Probed on the deployed build from inside the API container, with synthetic data only.

| Request | Result |
|---|---|
| `GET /savingsproducts` | 200, unpaginated array. Fields include `id`, `name`, `shortName`, `currency`, `nominalAnnualInterestRate`; **no status, active flag, close date or office** |
| `GET /savingsproducts?officeId=1` | Same list: `officeId` is ignored |
| `GET /savingsproducts/{id}` / unknown id | 200 / 404 `error.msg.savingproduct.id.invalid` |
| `GET /offices` / `GET /offices/{unknown}` | 200 `[1]` / 404 `error.msg.office.id.invalid` |
| `POST /savingsaccounts` for a **pending** client | 403 `error.msg.client.not.active.exception` |
| `GET /savingsaccounts/template?clientId=&productId=` | 200 for a pending client (no status check); 404 for an unknown client; **500** for an unknown product |

The write probe created one pending synthetic client (`tovaryn-synth-probe-pending-*`, id 8); the
application for it was refused, so nothing else was created.

How the adapter uses this:

- **Catalogue:** every listed product is `is_active: true` and `approval_required`; the build has no product status, and #140 showed every application is submitted, then approved, then activated.
- **Office:** the core does not restrict products by office. An office route checks the office exists (404 otherwise) and returns the whole catalogue. A bank that restricts products by office needs a TOVARYN rule or a different core, and a decision first.
- **Eligibility:** `GET /savingsproducts/{id}` (404 if unknown), then `GET /clients/{id}` (404 if unknown). Eligible only when the client status code is `clientStatusType.active`. The template endpoint is not used because an unknown product makes it answer 500.

## Office, legal form and phone probe (issue #185, 2026-12-30)

Read-only GETs against the deployed build from inside the API container,
synthetic data only.

| Request | Result |
|---|---|
| `GET /offices` | 200, unpaginated array: one office, `id` 1, `name` "Head Office" |
| `GET /clients/template` | 200; `clientLegalFormOptions` is `[{id: 1, value: "Person"}, {id: 2, value: "Entity"}]` |
| `GET /clients/{id}` | `mobileNo` is a string for clients 1 and 2 and **absent** for 4, 5 and 6 |

How the adapter uses this: offices and legal forms are read each time and kept
nowhere. The phone number is masked inside the adapter to its last four digits,
or fully when it has fewer than eight; an absent one is null.

## Capability

`client.create`, `savings.product.read` and `reference.read` are declared in `CBA_CAPABILITIES` (`@tovaryn/contracts`). The concrete adapter lives in `packages/adapter-fineract`; business apps depend only on the neutral `CbaAdapter` seam (`packages/contracts`).

## This slice

Zero direct adapter dependency. The onboarding policy config never calls Fineract, never reads Fineract state, and never writes to it. All CBA-derived behavior (client-create adapter execution, durable external link, preflight enquiry, post-write read-back, UNKNOWN resolution) is B19 and stays behind B03.

## Neutrality guards

Contract tests guard against vendor names leaking into neutral surfaces and against direct adapter package dependencies in business apps. No vendor names appear in the policy config or the OpenAPI contract surface.

## Deferred to B19 (behind B03)

- Exact client-create endpoint semantics, field mapping, idempotency/finality and status enquiry (grounded in B03 probes only; no invented Fineract semantics).
- Timeout-after-write is `UNKNOWN` until resolved by operator enquiry or evidence; never replayed blindly.
- Duplicate client creation prevented via external link + read-back, not blind retry.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
