# Onboarding data design — r1

## Entities reused (TOVARYN-owned)

No new table is introduced in this slice. The onboarding request reuses the existing durable tables:

| Table | Owner | Relevant fields | Introduced |
|---|---|---|---|
| `operational_request` / request | TOVARYN | id, request_id, version, status, maker_subject, requested_by, tenant_id, branch_id, operation_type, external_reference | B05a/B13 |
| `idempotency` | TOVARYN | (institution, actor, operation, key), payload fingerprint | B14a |
| `outbox_event` | TOVARYN | aggregate_type, aggregate_id, event_type, event_version, payload, occurred_at, correlation_id | B14b |
| `consumer_inbox` | TOVARYN | deduplication of delivered events | B14b |
| `audit_event` | TOVARYN | append-only, write-time redacted, actor/tenant/object/correlation | B12 |

## Onboarding policy config (this slice, in-code only)

`apps/api/src/domain/onboarding-policy.ts` holds pure policy configuration and validation, no database, no CBA adapter:

| Config field | Value / rule |
|---|---|
| `minimumFields` | firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale, evidence_reference, reason_code |
| `officeRequired` | true; officeId validated as a positive integer |
| `duplicateScreeningKeys` | firstname + lastname + officeId (policy default; actual screening deferred to B19/B20 behind B03) |
| `evidenceReferenceRequired` | true |
| `consentKyc` | `{ present: true, verified: false }`; explicitly `unverified`, not a compliance conclusion |

## CBA-owned fields

Fields sourced from the core-banking contract (B03 probes) carry `x-cba-owned: true` in the OpenAPI contract: firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale. TOVARYN stores them as request input only and never as authoritative core-banking copies. Field mapping and durable external links are deferred to B05b/B19.

## Migrations

No new migration in this slice. Existing migrations through `0014_operation_resolution.sql` cover the reused tables. A persisted onboarding-policy table, if added later, requires its own migration, data-owner review and a migration smoke/rollback test.

## Classification, encryption, retention

No secrets, full identity numbers, PAN or unnecessary PII in logs, events or the policy config. `evidence_reference` is a reference to authorization-scoped verification evidence, not raw identity documents. Retention follows B12 (audit) and B12.2a (per-category policy); no duration is seeded here; no deletion or archival path exists in this slice.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
