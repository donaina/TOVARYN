# Build status — 2026-10-23

Local verification only. GitHub Actions cannot start for this repository (account
minutes/billing), so **no run below is a CI pass and no release gate has been
passed**. All data is synthetic; no institution data, core-banking connection or
production banking operation is enabled.

## Implemented and locally verified

- **B01** repository scaffold, workspace packages, lint/typecheck/test/build.
- **Governance artifacts (issue #54)** reproducible release manifest generated
  from 366 tracked files and test-enforced for path, checksum and version drift;
  `docs/11-Build-Packs/` index created. No module release pack is approved and no
  release baseline is claimed.
- **Web security baseline (issue #5)** Next.js 16.4.2 and React 19.3.1;
  `npm audit --audit-level=high` reports 0 vulnerabilities. The placeholder page
  still builds and serves; `apps/web/next.config.ts` disables Next's automatic
  app-local agent-file generation. This is not a production web release.
- **B05a/B06** CBA-independent PostgreSQL baseline, migration runner and
  verification (`0001` baseline; migrations through `0012`).
- **B07** API foundation: request/correlation ids, boundary handling, standard
  error envelope, redacted access logs, health/readiness.
- **B04a** request contract: rejection, tenant-scoped request/approval queue,
  `expected_version`/`request_version`, and explicit `request.assign`
  permission.
- **B04a.1** read-only request routes: authorized tenant-scoped detail and queue,
  bounded oldest-first cursor pagination, status/type/assignee filters, latest
  operation reference on detail, and API plus PostgreSQL tests.
- **B04a.2** maker withdrawal: authenticated but object-controlled, required
  `expected_version` and `Idempotency-Key`, one transaction for the state change,
  audit event, outbox event and idempotency record, and side-effect-free same-key
  replay. Approval, rejection and creation routes remain unmounted; rejection
  still needs product/integration review and approval needs B15.
- **B04a.3** request assignment route (issue #64): authorized with `request.assign`,
  required `expected_version` and `Idempotency-Key`, one transaction for the
  state change, `request.assigned` audit event, `workflow.instance.assigned` outbox
  event and idempotency record, and side-effect-free same-key replay. The status
  remains `PENDING_APPROVAL`. Approval, rejection and creation routes remain unmounted;
  rejection still needs product/integration review and approval needs B15.
- **B04a.4** request rejection route (issue #67): authorized with `workflow.approve`
  permission and scoped by tenant and branch, requires non-maker checker (maker-checker
  separation: maker self-rejection is denied with 409 `BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN`),
  enforces `expected_version` and non-blank `decision_note` (1–1000 characters),
  forbidding extra fields. Required `Idempotency-Key` with operation `request.reject`.
  One transaction persists the `REJECTED` terminal state, `request.rejected` audit
  event, `workflow.instance.rejected` outbox event, and completed idempotency
  record. Same-key replay returns `200 OK` with `PhoneChangeRejectionReceipt`.
  Approval and creation routes remain unmounted; approval needs B15.
- **B04a.5** request creation route (issue #69): authorized with `request.create`
  permission and scoped by tenant and branch, validates `new_phone` (5–32 chars),
  non-blank `reason_code` and `evidence_reference`, strictly forbidding extra fields.
  Required `Idempotency-Key` header with operation `request.create`. One transaction
  persists the new `operational_request` row (`PENDING_APPROVAL`, `version: 0`,
  maker recorded), `request.created` audit event, `workflow.instance.created` outbox
  event, and completed idempotency record. Replay with identical key returns
  `201 Created` with `PhoneChangeRequestReceipt`. Approval route remains unmounted
  (gated on B15).
- **B04a / #71** read-only operation status route: authorized `GET /api/v1/operations/{operationId}`
  with `operation.view` capability and tenant scoping. Validates UUID format (400
  `BANKOS_VALIDATION_ERROR` with `invalid_format`), enforces tenant isolation on PostgreSQL
  query, and projects the wire `Operation` schema (`id`, `status`, `created_at`, `updated_at`,
  `request_id`, and optional `external_reference`). Tested across route unit tests, OpenAPI
  contract test, and database integration store tests.
- **CBA boundary (issue #6)** fully enforces the vendor-neutral boundary:
  neutral `CbaAdapter` seam, capability manifest and descriptor validation in
  `@tovaryn/contracts`; neutral dynamic adapter loader (`loadCbaAdapter`);
  runtime adapter injection (`cbaAdapter`) in `apps/api` observing dependency
  health in `/health/ready` without vendor leakage; concrete Apache Fineract
  reference adapter (`createAdapter`) in `packages/adapter-fineract` with health
  check probe and descriptor; neutral `probe:cba` runner with adapter-owned
  probe; contract tests guarding against vendor names in neutral surfaces and
  direct adapter package dependencies in business apps. Operation method
  contracts remain gated on B03 deployed-version probes.
- **B08a** authorization core: pluggable token verifier, deny-by-default
  permissions, tenant and branch scope, maker/checker distinction. Real claim
  mapping and Keycloak remain B08b.
- **B12** append-only audit: `audit_event`, database-enforced mutation
  resistance, write-time redaction, transactional writer, authorized bounded
  query and self-audit.
- **B13a/B13a.1/B13b** request/approval state machine, withdrawal, durable
  compare-and-swap store.
- **B13c** workflow evidence: every durable `assign`, `approve`, `reject` and
  `withdraw` writes the state change, an append-only audit event and a
  transactional outbox event in one transaction. Evidence failure rolls the
  transition back; concurrent decisions produce one evidence pair. Withdrawal
  (B04a.2), assignment (B04a.3), rejection (B04a.4) and creation (B04a.5) now
  have HTTP command paths; approve does not.
- **B14a** durable idempotency records.
- **B14b/B14b.1** transactional outbox, publisher lease/claim, consumer inbox,
  and the reviewed envelope extension.
- **B12.1** audit query window/filter echo.
- **B12.2a** retention configuration and legal hold: per-category policy with
  active/archive durations, immutable version rows, audited create/update and
  hold lifecycle, and a read-only tenant-scoped eligibility status CLI. No
  duration is seeded, policies default to disabled, and no deletion or archival
  path exists. **B12.2b** remains blocked on the append-only/operator-role design
  and **D15**.
- **B12.2a.1** retention clock correction (issue #62): the read-only cutoff and
  time-scoped legal-hold predicate now use database-controlled `recorded_at`, not
  producer-supplied `occurred_at`. Added
  `0012_audit_recorded_time_index.sql` and regression tests for backdated and
  late-ingested events. No deletion, role grant or duration is added.
- **B25a** minimal case spine: lifecycle, assignment, SLA/age, idempotent
  mutations and same-transaction audit.
- **B25b** case annotations: internal comments and append-only evidence
  references, idempotent and audited; customer-facing send remains B27.
- **B27a** notification core: governed seeded templates, tenant-scoped intent,
  deterministic email sandbox, bounded retries, append-only delivery attempts and
  separate receipts. The intent, `notification.request.created` outbox event and
  audit event commit together; acceptance is not reported as delivery.
  Production channels, consent, provisional customer wording and provider
  selection remain **D16**.
- **B27b.1** notification worker process: strict environment validation,
  non-overlapping polling, only `notification.request.created` claims, bounded
  lease/retry policy, graceful shutdown, one-shot smoke mode and structured logs
  that omit contact data. Business-event triggers remain B27b.2.
- **B28a** read-only notification worker status snapshot: outbox/request backlog,
  oldest pending/claimed age, stale `SENDING`, retrying and bounded recent
  failures; optional thresholds exit `1`. It opens no port and selects no address,
  variables, template body or error message. Full B28 remains blocked.

Current local evidence: `npm run verify` passes lint, typecheck, 378/378 pure
tests and the build. The B12.2a.1 gate passed `npm run test:db` 213/213 against a
disposable PostgreSQL 18.6, applying all twelve migrations from empty in its
scratch databases and exercising the migration upgrade path. The two retention
regressions prove that a backdated `occurred_at` is not eligible and that a
time-scoped hold follows `recorded_at`. The earlier docs-only B12.2b design slice
re-ran `npm run verify` (347/347) but did not run the database suite because the
disposable server was down; no code changed in that slice. `npm run db:verify`
still cannot run because the Docker daemon is unavailable in this shell
(`postgres:16-alpine` cannot be started); `psql` is also not installed on `PATH`.
That is a missing local tool, not a passing gate.

## Blocked

- **B00** VPS inventory: script prepared, not run on the Oracle VPS.
- **B02/B03** Fineract test core and deployed-version contract probes: need a
  human shell with environment access; Docker is unavailable here.
- **B08b** Keycloak realm and OIDC session: needs a running identity provider.
- **B05b/B09/B10/B11/B15** and the remaining CBA-derived work: gated on B03.
- **B12.2b** audit retention deletion/archival: decision register D15 must supply
  durations and the append-only/operator-role design must be reviewed before a
  deletion job is enabled. B12.2a configuration, holds and status are implemented.
  The proposed boundary is ADR-0013 and the B12.2b design; both are
  proposed/draft, not accepted. The B12.2a.1 eligibility clock correction is
  implemented; deletion must use the same `recorded_at` clock.
- **B27b.2** business-event triggers and known-vs-provisional timing: the
  request workflow emits audit/outbox events (B13c) and withdrawal has an HTTP
  command path, but there is still no approval/execution command path, no
  operation lifecycle (B15), and recipient/consent policy is **D16**.
- **B28b / full B28** metrics, dashboards, alert routing, unknown-outcome and
  auth-denial signals and core-banking adapter health: B17/B26 are not built and
  there is no CBA health source. B28a only provides a one-shot
  notification-worker snapshot.

## Boundaries

- The CBA remains authoritative for client, account, product and financial
  records. TOVARYN owns workflow, approval, request, case, audit and integration
  metadata only.
- No CBA write path is implemented. No funds movement, ledger posting, automatic
  activation, KYC approval or compliance conclusion exists.
- See `docs/09-Implementation/22-CBA_Independent_Build_Sequence.md` for the order
  and `docs/09-Implementation/16-IDE_Build_Handoff.md` for the stage gate.
