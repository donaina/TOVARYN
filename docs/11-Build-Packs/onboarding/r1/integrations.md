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

## Capability

`client.create` is declared in `CBA_CAPABILITIES` (`@tovaryn/contracts`). The concrete adapter lives in `packages/adapter-fineract`; business apps depend only on the neutral `CbaAdapter` seam (`packages/contracts`).

## This slice

Zero direct adapter dependency. The onboarding policy config never calls Fineract, never reads Fineract state, and never writes to it. All CBA-derived behavior (client-create adapter execution, durable external link, preflight enquiry, post-write read-back, UNKNOWN resolution) is B19 and stays behind B03.

## Neutrality guards

Contract tests guard against vendor names leaking into neutral surfaces and against direct adapter package dependencies in business apps. No vendor names appear in the policy config or the OpenAPI contract surface.

## Deferred to B19 (behind B03)

- Exact client-create endpoint semantics, field mapping, idempotency/finality and status enquiry (grounded in B03 probes only; no invented Fineract semantics).
- Timeout-after-write is `UNKNOWN` until resolved by operator enquiry or evidence; never replayed blindly.
- Duplicate client creation prevented via external link + read-back, not blind retry.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
