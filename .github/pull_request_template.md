<!--
TOVARYN pull request. Follow docs/09-Implementation/21-GitHub_Delivery_Workflow.md.
Keep this PR to one bounded slice. Do not invent CI or deployment evidence.
Never include secrets, real customer data or unredacted probe output.
-->

## Scope

- Linked issue: #
- Stage / wave: <!-- S0–S5 or W0–W15 -->
- Ticket / module slice: <!-- e.g. B04 -->
- PRD / requirement IDs:
- Risk class: <!-- low, or high: security | financial | migration | deployment -->

## What changed

<!-- code, contracts, migrations, UX, telemetry, runbook, docs -->

## Requirement and decision links

- ADR(s):
- Contract pack / OpenAPI / event schema:
- Decision register rows (D01–D30):

## Commands run (paste real output)

| Command | Result |
|---|---|
| `npm ci` | |
| `npm run lint` | |
| `npm run typecheck` | |
| `npm test` | |
| `npm run build` | |

## Tests

- Positive:
- Negative / denial (tenant, branch, object, role):
- Duplicate / idempotency:
- Concurrency:
- Timeout / `UNKNOWN` outcome:
- Failure injection / restart:

## Security and sensitive data

- [ ] No credentials, secrets, keys or real customer data in the diff or artifacts
- [ ] Server-side authorization enforced; maker ≠ checker where applicable
- [ ] Logs redact sensitive fields; correlation ID present
- [ ] Dependency / secret scan reviewed or triaged (link the ticket)

## Migration / recovery

- Migration and rollback or forward-fix:
- External side effect / `UNKNOWN` outcome recovery:

## Gate

- Gate: <!-- PASS / FAIL / NOT RUN (reason) -->
- Evidence links:
- Open risks / blocked decisions:
- Reviewer / gate owner:
