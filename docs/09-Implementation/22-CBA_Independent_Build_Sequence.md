# 22 — CBA-Independent Build Sequence

## Purpose

Record a re-sequencing of the practical backlog (`15-Practical_Engineering_Backlog.md`)
so that the parts of TOVARYN that do **not** depend on a Core Banking Application can
be built before a test core exists. This changes the *build order* only; every
ticket keeps its original acceptance evidence.

## Why this is safe

`docs/07-Database/02-Data_Ownership_Model.md` and
`docs/04-Architecture/01-System_Context.md` §7.1/§7.2 place the following under
**TOVARYN**: workflow instances and tasks, approvals, cases, operational requests,
audit, notification jobs/outbox, integration metadata and TOVARYN configuration.

None of those require a core banking system to design or implement. Only the
records the CBA owns — ledger balances, core account state, loans, deposits,
interest, posted transactions and general ledger — require the core, and TOVARYN
never owns them (`01-System_Context.md` §7.1).

The AGENTS.md constraints are preserved unchanged: no CBA write, no funds
movement, and no invented CBA semantics. Everything genuinely CBA-derived stays
behind B03. This also advances the "works with any CBA" requirement recorded in
issue #6 by building the vendor-neutral plane first.

## Splits

Two tickets currently gate the spine on B03 but are only *partly* CBA-derived.
They are split, not redefined:

| Ticket | CBA-independent half (runs now) | CBA-derived half (stays behind B03) |
|---|---|---|
| **B04** | **B04a** — cases, approvals/rejection, list queues, permissions, idempotency, error/`UNKNOWN` states, operation IDs | **B04b** — onboarding and savings-application field specifics |
| **B05** | **B05a** — data model, state diagrams and migration plan for `requests`, `approvals`, `operations`, `cases`, `audit`, `outbox`, `idempotency`, `profile_config` | **B05b** — `external_links` and CBA-owned field mapping |

Several further splits have since been made for the same reason — each separates
a vendor-neutral mechanism from the configured or deployed thing that uses it:

| Ticket | CBA-independent half | Deferred half |
|---|---|---|
| **B08** | **B08a** — authorization model, permission catalog, server-side enforcement, pluggable token verifier, with no identity provider | **B08b** — Keycloak realm, OIDC session and JWT claim mapping |
| **B13** | **B13a** — the pure request/approval state machine and its rules; **B13b** — the durable PostgreSQL store with optimistic compare-and-swap; **B13c** — audit and outbox emission from the durable transitions | *(nothing deferred)* |
| **B14** | **B14a** — durable API idempotency (key scope, fingerprint, atomic claim, retention); **B14b** — transactional outbox, publisher lease/claim and crash recovery, consumer-inbox deduplication | *(nothing deferred)* |
| **B25** | **B25a** — the case spine: record, lifecycle, assignment, SLA/age, authorized API, idempotent mutations and same-transaction audit | **B25b** — internal comments, append-only evidence and the annotation surface; customer-facing send stays behind B27 |
| **B27** | **B27a** — notification core: governed templates, tenant-scoped intent, sandbox provider, dispatch, bounded retries and separate delivery/receipt evidence; **B27b.1** — deployable worker loop and policy configuration | **B27b.2** — business-event triggers and known-vs-provisional timing |
| **B28** | **B28a** — read-only notification worker backlog/failure snapshot with optional threshold exits | **B28b** — full metrics, dashboards, alert routing, unknown-outcome/auth-denial signals and Fineract health; blocked on B17/B26 and a CBA health source |

The B14 halves are both CBA-independent; splitting them kept each change reviewable
and let B14a's migration land before B14b depended on it. They are recorded here
because B14a and B14b are the same backlog row (`15-Practical_Engineering_Backlog.md`
B14), and no new ticket IDs are invented by splitting it.

## Re-sequenced order (reference MVP)

**CBA-independent spine — buildable with no core:**

```
B05a → B06 → B07 → B08 → B12 → B13 → B14 → B13c → B25 → B27 → (B28a)
```

**Still gated on a deployed core (B00 → B02 → B03):**

```
B02, B03, B04b, B05b, B09, B10, B11, B15, B18–B24, B29, B32, B34–B38
```

B17 (unknown-outcome operator path) and B16 depend on a CBA write (B15), so they
stay gated even though their UI/workflow halves are neutral; their screens may be
prototyped against the CBA-independent state machine but not released.

## Status (2026-10-23)

| Ticket | State |
|---|---|
| B05a, B06, B07 | Implemented and locally verified. |
| B04a (request contract) | Contract implemented. **B04a.1** implements the read-only detail and tenant queue routes; **B04a.2** implements the reviewed maker withdrawal command with idempotency and transactional evidence; **B04a.3** implements the request assignment command with `request.assign` and transactional evidence; **B04a.4** implements the request rejection command with `workflow.approve`, maker-checker separation, idempotency and transactional evidence; **B04a.5** implements the request creation command with `request.create`, input validation, idempotency and transactional evidence; **#71** implements the read-only operation status route (`GET /api/v1/operations/{operationId}`) with `operation.view` capability and tenant isolation. Approval route remains unmounted; approval needs B15. |
| B08a (authorization core) | Implemented; real claim mapping and Keycloak remain B08b. |
| B12 (audit) | Implemented: append-only writer, redaction, authorized query. **B12.2a** adds per-category retention configuration, append-only policy versions, legal holds and a read-only eligibility status; no duration is seeded and no deletion path exists. **B12.2a.1** corrects eligibility and time-scoped holds to `recorded_at` and indexes `(tenant_id, recorded_at, id)`. **B12.2b** (deletion/archival) remains blocked on the append-only/operator-role design and **D15**; [ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) and the [B12.2b design](23-Audit_Retention_Deletion_Design.md) are proposed/draft, not accepted. |
| B13a, B13a.1, B13b | Implemented. |
| B13c (workflow evidence) | Implemented: every durable `assign`/`approve`/`reject`/`withdraw` writes the state change, an append-only audit event and a transactional outbox event in one transaction. Withdrawal (B04a.2), assignment (B04a.3), rejection (B04a.4) and creation (B04a.5) now have HTTP command paths; approve does not. |
| B14a, B14b, B14b.1 | Implemented. |
| B12.1 | Implemented: the query echoes its effective window. |
| B25a (case spine) | Implemented: lifecycle, assignment, SLA/age, idempotent mutations, same-transaction audit. |
| B25b (case annotations) | Implemented: internal comments and append-only evidence references; customer-facing send stays behind B27. |
| B27a (notification core) | Implemented: governed templates, intent + outbox + audit in one transaction, sandbox email adapter, bounded retries, append-only attempts and separate receipts. Production channels, consent and provisional customer wording remain D16. |
| B27b.1 (notification worker loop) | Implemented: strict configuration, non-overlapping polling, bounded retry/lease policy, graceful shutdown, one-shot smoke mode and structured logs. Claims only `notification.request.created`. |
| B27b.2 (notification triggers) | Blocked. The request workflow emits audit/outbox events (B13c) and withdrawal has an HTTP command path (B04a.2), but there is still no approval/execution command path, no operation lifecycle (B15), and recipient/consent policy is **D16**. |
| B28a (worker status snapshot) | Implemented: read-only `REPEATABLE READ` snapshot of notification outbox/request backlog, stale `SENDING`, retrying and bounded recent failures; optional thresholds exit `1`. No address, variables, template body, error message or port. |
| B28b / full B28 | Blocked. Unknown-outcome operator signals need B17/B15, operations queues/dashboards need B26, and there is no Fineract health source. |
| B08b | Gated on a Keycloak realm; the Docker engine is unavailable here. |
| CBA boundary (issue #6) | Enforced. Neutral `CbaAdapter` seam/capability manifest in `@tovaryn/contracts`, neutral dynamic loader `loadCbaAdapter`, concrete Fineract adapter factory `createAdapter` with health observation in `packages/adapter-fineract`, runtime adapter injection `cbaAdapter` in `apps/api` with health checks in `/health/ready`, no direct app adapter dependencies, neutral OpenAPI wording, leakage guards, and neutral `probe:cba` runner. Operation method contracts remain gated on B03 probes. |

**Sequencing note.** The first pass built B13 and B14 before B12, despite the order
above. The consequence was real: the early stores persisted transitions and
idempotency decisions with no audit evidence. B12 added the append-only writer and
later slices (B25, B27) write audit in the same transaction. **B13c** has now
retrofitted the B13 workflow store: every durable transition writes audit and
outbox evidence in the same transaction. The missing HTTP command path, the
operation lifecycle (B15) and **D16** still block B27b.2; the producer gap no
longer does. Future slices follow the order above rather than the order that
happens to be convenient.

## First slice

**B06 — PostgreSQL baseline, roles, migrations and migration smoke/rollback
notes.** Implemented against the CBA-independent tables only (B05a), run with a
test-only containerised PostgreSQL, with completion evidence = "rebuild from an
empty database works".

## Consequences and boundaries

- B04a/B05a must mark CBA-owned fields as **external references**, never as
  authoritative copies (`02-Data_Ownership_Model.md` §3).
- If a B03 probe later contradicts a B04a/B05a assumption, the correction is
  additive (an external link or field mapping) rather than a rewrite — this is
  why the split is safe.
- Gate status reporting must state which tickets are CBA-independent; a green
  CBA-independent gate is **not** evidence that any CBA interaction works.
- No new ticket IDs are invented; this document only splits and reorders existing
  ones.
