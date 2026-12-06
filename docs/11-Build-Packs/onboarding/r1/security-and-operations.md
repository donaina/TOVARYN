# Onboarding security and operations — r1

## Assets

Onboarding request metadata, evidence reference, decision notes, audit and outbox events.

## Attackers

Unauthorized staff, cross-tenant callers, a maker attempting self-approval, replay attackers.

## Trust boundaries

- API boundary: untrusted input validated; standard `ErrorEnvelope` without leaking object existence.
- CBA adapter seam: no bypass; neutral `CbaAdapter` only.
- Policy config boundary: pure in-memory logic, no side effects, no database, no network.

## Threat mitigations

- Deny-by-default authorization (B08a); tenant and branch scoping; object-level re-check before execution.
- Maker/checker separation; self-approval and self-rejection forbidden (409).
- Idempotency key + payload fingerprint defeat duplicate submissions.
- `expected_version` optimistic locking defeats lost updates.
- `additionalProperties: false` and strict field validation reject unknown fields.
- No CBA write, no funds movement, no automatic activation, no KYC approval, no compliance conclusion in this slice.

## Dependency outages

None in this slice (pure config, no dependencies). CBA outage handling (UNKNOWN, operator resolution, never blind retry) is B15/B17.

## Partial success

N/A (no write in this slice).

## Operator path

B17 operator enquiry/resolution for UNKNOWN operations; not part of this slice.

## Logs, metrics, traces

Validation outcomes are reported through the standard redacted access log at the API boundary. No secrets or full sensitive fields are logged. The policy config emits no metrics or traces of its own.

## Alert thresholds / dashboards / runbooks

None introduced in this slice. Operator runbook for UNKNOWN resolution is B17/B28.

## Release / rollback

Code-only change with no migration and no data change. Rollback = redeploy the previous version.

## Feature flag

None.

## Support owner

Engineering Lead.

## Ports

No databases, Fineract, Keycloak administration, container management or debug ports are exposed publicly. No change to other workloads on the Oracle VPS.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
