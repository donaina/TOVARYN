# Build status — 2026-12-10

Local verification only. GitHub Actions cannot start for this repository (account
minutes/billing), so **no run below is a CI pass and no release gate has been
passed**. All data is synthetic; no institution data, core-banking connection or
production banking operation is enabled.

> **Read [Known gaps](#known-gaps-2026-12-10) first.** Tickets B15, B19 and B22
> added CBA adapter write methods but nothing called them. Issue #126 adds the
> approval→execution worker; it is verified against PostgreSQL with a synthetic
> adapter only, not against Fineract or the deployed stack.

## Implemented and locally verified

- **B00** VPS inventory — all six workflow phases completed read-only against
  ubuntu@132.226.80.40 (Oracle A1 ARM64, Ubuntu 24.04.4 LTS, kernel
  6.17.0-1011-oracle): system resources, storage/filesystems, network/ports,
  Docker/workloads, SSH/security, backup/capacity. Nothing modified on the VPS.
  Workflow execution ID wf_deb58e56-0ab. Docker 29.6.1 / Compose v5.3.1 available
  on the VPS (~19 containers incl. PostgreSQL on :59027, MySQL, Redis, Portainer,
  Caddy, Aeroplane control plane, Cloudflare Tunnel). Disk: 150G root, 68G used
  (46%), /var/lib/docker 39G. RAM 11Gi (3.5Gi used). Cron: root bearer-token curl
  to circuitvrse.co/api/cron/sweep every 2 min; ubuntu jobs every 15 min, weekly
  docker prune at 3 AM Sun, daily job-pipeline at 7 AM. ufw active, iptables INPUT
  DROP, password auth disabled, fail2ban not installed. No /backups or /opt/backups;
  /var/backups ~2.5MB standard dpkg/apt. Phase 6 exited code 1 only because
  `sudo du -sh /app` failed (/app absent) — all needed inventory data captured
  before failure; benign, no data loss.
- **B01** repository scaffold, workspace packages, lint/typecheck/test/build.
- **B02** Fineract test core on VPS: disposable `apache/fineract:bfdc70c39d3c6c85927d68f316eb3d565894f729` (arm64) + `postgres:16-alpine` running on `ubuntu@132.226.80.40` via Docker Compose at `~/.tovaryn/b02/docker-compose.yml`. Fineract version `1.17.0-SNAPSHOT` (commit `bfdc70c`, closest tag `1.16.1`). Healthcheck fixed (was `curl` on `:8080`, image has neither; now `wget --no-check-certificate` on `https://localhost:8443/fineract-provider/actuator/health`). Container is `healthy`. PostgreSQL on `:5432` is `healthy`. Tenant `default` configured with `tenant_server_connections.schema_password` as valid Jasypt ciphertext (iv||salt||ciphertext byte order, master password `fineract`). `m_tenant` view maps tenants→connections. Synthetic tenant/office seeded.
- **B03** Deployed-version contract probes completed against running Fineract on VPS. Verified: client search/read/create/update, client-account overview, savings product read, savings application create/read. Savings accounts are created in `submitted.and.pending.approval` state (`approved: false`, `active: false`) — separate approval/activation required. Clients are created immediately `Active`. Sanitized fixtures saved at `b02/fixtures/probe-results.md`. Fineract version `1.17.0-SNAPSHOT` captured. Auth: Basic `mifos`/`password` (synthetic, default), tenant header `Fineract-Platform-TenantId: default`, base path `/fineract-provider/api/v1` over HTTPS `:8443`. No CBA write implementation yet — probes only.
- **B04** Versioned TOVARYN OpenAPI contracts for onboarding (client creation) and savings application journeys (J2/J3 from the Expanded Reference MVP), grounded in the verified B03 deployed-version probe results. Adds `POST /api/v1/onboarding/clients` and `POST /api/v1/savings-applications` with approve/reject/assign/withdraw sub-routes, following the same maker-checker pattern as B04a phone-change contracts. Request bodies mirror verified core-banking mandatory fields (firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale for onboarding; clientId, productId, dateFormat, locale, submittedOnDate for savings application) plus TOVARYN-owned `evidence_reference` and `reason_code`. No vendor names leak into the neutral contract surface. Idempotency-Key (8–255 chars), `expected_version` optimistic locking, non-blank `decision_note` for approve/reject, maker/checker separation (approve/reject require non-maker; withdraw requires maker). Error envelope reuses existing `BANKOS_*` codes. Version bumped to `0.9.0-draft` per OpenAPI Governance §35. Contract lint passes; all 397 contract tests pass; local verify gate green. **Contracts only — no CBA write path implemented, no automatic activation.** Linked issue #80, branch `feature/B04-onboarding-savings-contract`.
- **Governance artifacts (issue #54)** reproducible release manifest generated
  from 391 tracked files and test-enforced for path, checksum and version drift;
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
- **B11** customer 360 web frontend (issue #87, branch `feature/B11-customer-360-web`, PR #88 merged): Next.js staff frontend for customer discovery (J1 journey) — dev login, nav shell, customer search, customer 360 detail, linked accounts. Dev/mock bearer-token verifier used since B08b Keycloak OIDC is not provisioned. Reads only through the CBA adapter seam; masked identifiers and source attribution displayed.
- **B15** phone-change adapter write + approve endpoint (issue #89, branch `feature/B15-phone-change-adapter-write`): Added `changePhone` to the Fineract CBA adapter (`PUT /api/v1/clients/{clientId}` with `mobileNo` only), following verified B03 probe semantics — expected-state check (read before write), no-op when value already current, approved-field update, read-back verification, UNKNOWN outcome on read-back failure or unconfirmed value (never blindly retry). Wired into `createAdapter()` return object. Added `approve` command method to `RequestCommandService` (operation `request.approve`, maker-checker separation via `handleWorkflowCommand`, idempotency, one-transaction state+audit+outbox+key). Mounted `POST /api/v1/phone-change-requests/{requestId}/approve` guarded by `protect(verifier, "workflow.approve")`, returning 202 `PhoneChangeApprovalReceipt` (`status: "PENDING"`, `operation_id`, `request_version`). Approval authorizes downstream CBA execution; does not assert the write succeeded. **Correction (2026-12-10):** no downstream executor exists — nothing calls `changePhone`, no `operation` row is created, and the receipt's `operation_id` is the request id. See Known gaps.
  - `npm run typecheck`: pass (6/6 workspaces)
  - `npm run lint`: pass (5/5 workspaces)
  - `npm test`: pass (416 tests)
  - `npm run build`: pass (5/5 workspaces)
- **B16** phone-change web UX (branch `feature/B16-phone-change-web-ux`): Next.js staff frontend for the phone-change maker-checker journey — maker request submission (`/customers/[customerId]/phone-change-requests/create`) with customer lookup, masked new phone, evidence reference, and request reference/receipt; checker queue (`/operational-requests`) listing PENDING_APPROVAL requests; checker detail/decision (`/operational-requests/[requestId]`) with approve/reject, decision note, expected_version optimistic locking, operation_id and outcome_status display; "Request phone change" link on customer detail; "Approval queue" nav link. Updated dev verifier with distinct `dev-token-maker` (`request.create`, `request.view`, `customer.read`) and `dev-token-checker` (`workflow.approve`, `request.view`, `customer.read`, `operation.view`) principals. Extended `apps/web/lib/api.ts` with phone-change request client functions (create, approve, reject), operational request queue/detail/operation client functions, `generateIdempotencyKey()` and `maskPhone()`. Synthetic data only; no CBA write path.
  - `npm run typecheck`: pass (6/6 workspaces)
  - `npm run lint`: pass (5/5 workspaces)
  - `npm test`: pass (432 tests)
  - `npm run build`: pass (5/5 workspaces)
  - Release manifest regenerated to version 0.14.0-draft.
- **B17** operator enquiry and resolution of UNKNOWN operations (ticket B17, branch `feature/B17-operator-resolution-worker`): operator can enquire into an operation stuck in UNKNOWN after a timed-out CBA write (records findings via append-only audit + transactional outbox, operation stays UNKNOWN) and resolve it (SUCCEEDED or FAILED with a decision note and evidence reference, compare-and-swaps the operation row only while `status='UNKNOWN' AND resolved_at IS NULL`, syncs `operational_request.outcome_status`). Dual-control policy enforced in domain and re-checked at the HTTP boundary: the resolver must not be the operation's initiator (checker who approved the request) or the maker of the underlying request (`BANKOS_WORKFLOW_SELF_RESOLUTION_FORBIDDEN`, 409). Idempotency-Key required; one transaction couples state, audit, outbox and idempotency record; a timeout after a CBA write is UNKNOWN until resolved by operator enquiry or evidence — never replayed blindly. Added `operation.enquire`/`operation.resolve` permissions to `staff.operations_manager`; migration `0014_operation_resolution.sql` adds `resolved_at`, `resolved_by`, `resolution_note`, `resolution_evidence_reference` and `operation_unresolved_idx` (worker-alert query for oldest unresolved operations). Mounted `POST /api/v1/operations/{operationId}/enquire` and `POST /api/v1/operations/{operationId}/resolve` (unmounted without `DATABASE_URL`). New operation-resolution worker polls `operation_unresolved_idx` for the oldest unresolved UNKNOWN operations and records a durable `operation.resolution.alerted` outbox event per operation; within a process run it dedups repeat alerts, and across a restart it re-alerts operations that accumulated while the worker was down (recovery after restart). The worker never replays the write and never resolves on its own. New worker config, dedicated worker loop, worker main entrypoint, package scripts, alert batch persistence, route unit tests (15), DB integration test, and adapter write-injection tests covering timeout-before-send, timeout-after-write, duplicate approval and contradictory read-back.
  - `npm run typecheck`: pass (6/6 workspaces)
  - `npm run lint`: pass (5/5 workspaces)
  - `npm test`: pass (462 tests)
  - `npm run build`: pass (5/5 workspaces)
  - Release manifest regenerated to version 0.14.0-draft.
- **B18** onboarding contract and policy config — CBA-independent half (ticket B18, branch `feature/B18-onboarding-policy-config`, issue #94): module contract pack at `docs/11-Build-Packs/onboarding/r1/` (README, permissions matrix, state machine, data design, integrations, security-and-operations) recording scope, authority/trust, permissions, state machine, HTTP contracts, events/jobs, data design, external adapters, UX/accessibility, threat/failure model, nonfunctional, observability/operations and acceptance sections, with unresolved bank/vendor facts recorded as blockers deferred to B19/B20 behind B03. Pure domain module `apps/api/src/domain/onboarding-policy.ts` (`OnboardingPolicyConfig`/`OnboardingPolicyConfigInput`, `OnboardingPolicyValidationError`, `validateOnboardingPolicyConfig()`, `DEFAULT_ONBOARDING_POLICY`, `validateOnboardingCreateRequest(body, config)`) governing the J2 minimum fields (firstname, lastname, active, officeId, legalFormId, dateFormat, activationDate, locale, evidence_reference, reason_code), officeId required positive integer, duplicate-screening keys (firstname+lastname+officeId policy default), evidence_reference required, and consent/KYC placeholders explicitly `verified: false` (unverified, never a compliance conclusion). Rejects unknown fields (`additionalProperties: false`), enforces minimum fields, validates officeId as a positive integer, requires non-blank evidence_reference, records consent_kyc unverified. No new table, no migration, no CBA adapter, no network, no CBA write path — all CBA-derived behavior (client-create adapter execution, durable external link, preflight enquiry, post-write read-back, UNKNOWN resolution) is B19 and stays behind B03 per the CBA-independent build sequence. Linked issue #94, branch `feature/B18-onboarding-policy-config`.
  - `npm run typecheck`: pass (6/6 workspaces)
  - `npm run lint`: pass (5/5 workspaces)
  - `npm test`: pass (477 tests; 15 new onboarding-policy tests)
  - `npm run build`: pass (5/5 workspaces)
  - Release manifest regenerated to version 0.14.0-draft.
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

## Reference release B19–B33 (merged 2026-12-07/08)

Recorded from the merged commits; local verification only.

- **B19** (PR #97) `createClient` adapter write: validation, read-before-write
  duplicate check, `POST` client, read-back, SUCCEEDED/UNKNOWN classification;
  onboarding command routes (`POST /api/v1/onboarding/clients` + approve/reject/
  assign/withdraw). Adapter method is **not invoked** by the approve route.
- **B20** (PRs #99, #100) onboarding maker/checker web screens.
- **B21** (PR #102) savings product catalogue contract; `createSavingsApplication`
  adapter write with read-back and injection tests.
- **B22** (PR #104) savings application command routes with idempotency,
  `expected_version` and maker-checker. Adapter method is **not invoked**.
- **B23** (PR #106) savings application screens and status history.
- **B24** (PR #108) route-level fault and concurrency tests for the onboarding
  and savings command routes (service faults, unknown idempotency outcome,
  self-approval, stale version, non-maker withdrawal). These test the routes,
  not a CBA write.
- **B26** (PR #110) case screens, operations queues and dashboard counts.
- **B28** (PR #113) tenant-scoped metrics view (outbox backlog, unknown
  operations, notification failures, CBA health, in-memory auth-denial counter).
- **B29** (PR #115) ARM64 Dockerfiles and Compose stack: Caddy TLS ingress,
  Keycloak, three PostgreSQL databases, Fineract, API, worker and web on four
  networks; only Caddy publishes ports. No deployment of this stack to the VPS
  is recorded.
- **B30** (PR #117) `scripts/backup.sh` / `scripts/restore.sh`. Tests cover the
  restore-manifest helpers; no restore into a clean stack is recorded.
- **B31** (PR #119) `scripts/ci/` pipeline mirror, migration dry run, deploy,
  rollback and smoke scripts. Not run in CI (Actions unavailable).
- **B32** (PR #121) E2E J1–J6, permission matrix, failure injection and
  concurrent load — all **in-process** against `createApp` with faked services
  and a fake `fetch`, not the deployed stack.
- **B33** (PR #123) Stage 4 release review
  (`docs/10-Operations/15-Release_Review.md`). It recorded GO with 640/640, but
  the merged tree failed the manifest test and several evidence items were
  overstated; corrected under issue #124. Gate G4 was **not met** then; the owner recorded GO for synthetic use on 2026-12-13 (#151).

## Known gaps (2026-12-10)

Found by an independent check of `main` at bb75887 (issue #124):

1. **No CBA execution path.** `changePhone`, `createClient` and
   `createSavingsApplication` (`packages/adapter-fineract/src/write.ts`) are
   called only by tests. Approval transitions `operational_request` and
   returns `operation_id` = request id. No production code inserts `operation`
   or `external_link` rows, so the B17 UNKNOWN-resolution path has no source of
   UNKNOWN operations outside tests. **Addressed by issue #126** (see below);
   still unverified against a live Fineract and not deployed.
2. **Dev token verifier in the API entry point.** The API used
   `createDevVerifier()` for every route, in any environment. **Fixed by issue
   #130**: the API refuses to start without
   `TOVARYN_AUTH_MODE`, refuses `dev` when `NODE_ENV=production`, and in `oidc`
   mode verifies signed JWTs. B08b (issue #135) adds the Keycloak realm, clients,
   claim mappers and synthetic users; real tokens verify on the VPS
   (`scripts/ci/auth-smoke.sh`, 14/14). Issue #137 adds the web sign-in
   (server-side PKCE session, same-origin API proxy); a browser-equivalent
   sign-in passes for all three synthetic users on the VPS.
3. **Gate G4 evidence missing:** J1–J6 against the deployed VPS stack, a
   recorded clean restore with recovery time, and VPS headroom with the stack
   running.
4. **No CI run.** GitHub Actions remains unavailable; every result here is local.
5. **B17 operator resolution was broken against a real database** (found while
   building #126). `resolve` passed its SQL parameters shifted by one, the
   `enquire`/`resolve` outbox event types failed the three-part §4 naming rule,
   and a replayed resolve reported the resolver's staff id instead of their
   subject. **Fixed by issue #128**: outbox events are now
   `operation.resolution.enquired` / `operation.resolution.resolved` (audit
   actions unchanged), and a contract test scans the API source so an invalid
   outbox name fails `npm test` without a database.
6. **`npm run test:db` was already failing on `main`.** #126 fixed the
   migration list; #128 fixes the remaining fixture bugs (missing
   `requestType`, swapped helper arguments, Date-vs-string and index-list
   assertions). With both, `test:db` passes 272/272 on a disposable
   PostgreSQL 16.
7. **No worker ran in the Compose stack, and the stack could not start.**
   Found while fixing auth: `docker compose config` rejected the file
   (`platform` inside `build:`, `ports:` set to null), the API image failed to
   compile (packages were not built first), the API listened on loopback only
   so Caddy could not reach it, and its healthcheck probed `localhost`, which
   resolves to IPv6 in Alpine. **Fixed by issue #130**: all of the
   above, real notification and resolution workers, the execution worker behind
   the `cba-writes` profile, and `FINERACT_AUTH_HEADER_FILE` support in the
   adapter. Verified by `docker compose config` and by building and starting
   the API image locally (emulated arm64); the full stack has not run on the
   VPS.

## Reference VPS deployment (issue #133, 2026-12-11)

The full Compose stack runs on the reference VPS: Caddy, the three databases,
Keycloak, Fineract, the API, the notification worker and the resolution
worker, all healthy. `deploy.sh` applied migrations 0001–0015 and
`smoke.sh` passed 12/12. `/health/ready` reports ready through Caddy, and only
loopback ports 18080/18443 are bound. See `ops/runbooks/vps-deploy.md` for the
layout and evidence.

Getting there needed fixes to defects already in the repository:
- the invalid Caddyfile;
- build contexts pointing at `infra/`;
- Keycloak's admin exposure, start-dev mode and missing healthcheck;
- `*_FILE` variables that Keycloak and Fineract ignore;
- the missing Fineract tenant database;
- Fineract's expired built-in certificate (replaced by a private internal CA);
- a wrong adapter health URL;
- a secret unreadable by the API user;
- CI scripts running from the wrong directory;
- deploy never creating `schema_migrations`.

Fineract's zombie leak (healthcheck children under a Java PID 1) is fixed
with `init: true`.

Still open:
- The CBA-write worker runs on the synthetic VPS since 2026-12-11, with the
  owner's go-ahead for synthetic data only (#140). `tovaryn-web` runs since #137.
- **Correction (2026-12-30):** the J1–J6 result below is API level. The web pages were
  not exercised, and a walkthrough found broken screens. Fixed in #161, #163 and #165,
  with tests that render the real pages against the real API routes. Deployed to the
  VPS as `6cb924f`; J1–J6 with CBA writes passed 56/56 on that release.
- J1–J6 pass on the VPS against synthetic Fineract data
  (`scripts/seed-synthetic-fineract.mjs`), **with real CBA writes**:
  `scripts/ci/journeys-smoke.mjs --writes` 53/53 and without writes 43/43 (#140).
  J2 created one client, J3 one savings application (left pending approval in the
  CBA) and J4 changed a phone, each executed by the worker and read back. Across
  all runs, 12 operations SUCCEEDED; none FAILED or UNKNOWN; no duplicate client.
- The writes run found two defects, fixed in #140:
  - the adapter searched clients with `query`, which the deployed build ignores,
    so customer search returned every client and the pre-create duplicate check
    saw only the first 100 (now `displayName`, and exact `firstName`/`lastName`/
    `officeId`, from a read-only probe);
  - the web accounts page rendered nothing (it treated `{ items }` as the list).
- `GET /api/v1/savings-products` and the other product reads are contracted but
  not implemented (#141).
- Restore drill (#144): a timed restore into an isolated container passes on the
  VPS (10–14 s) and off-host (about 12 s), with every table's row count matched.
  The drill found that `scripts/restore.sh` would have dropped the live
  database schema; it now restores only into a throwaway `--network none`
  container.
- Capacity measured (#146, `ops/runbooks/vps-deploy.md` §Capacity):
  - memory fits (TOVARYN 2.0 GB idle, 2.5 GB peak; at least 4.5 GB available);
  - **CPU headroom is none**: other workloads keep the 2 vCPUs about 93% busy,
    and ~40 req/s pushes load1 to about 9 and takes CPU from co-tenants;
  - startup: Keycloak 59 s, Fineract 276 s.
  The gate's "safe headroom" is not met for sustained load. Resizing is
  blocked while the account is on the free tier.
- TOVARYN CPU capped (#148, `ops/runbooks/vps-deploy.md` §CPU caps): each
  service has a `cpus` cap (Fineract 0.6, Keycloak 0.5, API 0.4, others ≤ 0.25)
  and `cpu_shares` 256. In the capped run TOVARYN peaked at 84% of one core,
  and co-tenants kept their CPU under load (106% against 94% at idle; it fell
  to 78% uncapped). TOVARYN is slower: p95 770 ms at concurrency 4, and
  Fineract starts in 339 s. Gate met for synthetic use only, not for a pilot.
- **Gate G4: GO for synthetic reference use only**, recorded by the owner (Ayoola Aina) on
  2026-12-13 with all four conditions (`docs/10-Operations/15-Release_Review.md` §11).
  A pilot still needs a larger or dedicated host and the §6 items resolved.
- Savings product reads (#141): the four contracted routes
  (`/savings-products`, `/{productId}`, `/{productId}/eligibility`,
  `/offices/{officeId}/savings-products`) are now served, through a new
  `savings.product.read` adapter capability, with `customer.read`. The web
  savings application form has a product picker and an eligibility check. J3 picks
  the product from the catalogue. A contract test fails if a route the OpenAPI
  declares is not mounted. Probed behaviour, in `onboarding/r1/integrations.md`:
  - the core has no product status or office restriction;
  - eligibility means the client is active.
- A restore drill has run on the host and off-host (#144).
- The host has 2 vCPUs, already at load ≈5 from other workloads.

## Worker authorization re-check (issue #153, 2026-12-13)

- Before any CBA call, the worker re-checks the recorded approval:
  - a recorded checker and decision time;
  - checker ≠ maker, by staff record and by subject;
  - both `ACTIVE` staff in the request's tenant;
  - a `request.approved` and an `operation.execution.created` audit event by that checker;
  - an operation type that matches the request type.

  If any check fails, the operation is `FAILED` with an `authorization_*` type and nothing is sent.
- Tests: unit tests for each rule, plus 7 PostgreSQL tests (forged approval, self-approval,
  disabled maker or checker, cross-tenant checker, type mismatch).
- Limit: the checker's current identity-provider roles and branch scope are not
  re-queried. Revocation works through `staff_user.status`, which has no admin route yet.

## Approval→execution worker (issue #126)

- Migration `0015_operation_execution.sql`: `operational_request.command_payload`
  (validated CBA-bound command; never copied into audit, outbox or logs),
  operation claim/start/completion columns and `failure_type`, a partial unique
  index allowing one live (PENDING/RUNNING) operation per request, and worker
  indexes.
- Create routes store the full command. Onboarding no longer stores `firstname`
  as `customer_reference`; idempotency fingerprints now cover every executed
  field.
- Approve creates the PENDING operation in the approval transaction and returns
  its real `operation_id`.
- `npm run start:operation-execution-worker`: claims and commits RUNNING before
  calling the adapter; SUCCEEDED/FAILED/UNKNOWN recorded with external link,
  request outcome, audit and outbox in one transaction. Definite CBA rejections
  are FAILED; transport/server/unknown errors and unconfirmed results are
  UNKNOWN; abandoned claims become UNKNOWN after the lease. Never retried.
  Runbook: `ops/runbooks/operation-execution-worker.md`.
- Evidence (local, synthetic adapter, disposable PostgreSQL 16): see the #126 PR.

Current local evidence (2026-12-10, issue #124 branch): `npm run verify`
passes — lint 5/5, typecheck 6/6, test 640/640, build 5/5. Before the manifest
fix, `main` gave test 639/640 (stale release manifest). Local run only; not a
CI pass and not Gate G4 evidence.

Earlier local evidence (2026-12-04): `npm run verify` passed lint, typecheck,
477/477 pure tests and the build. B00 inventory is complete and recorded above (nothing
modified on the VPS; read-only run). B02 Fineract test core is running and
healthy on the VPS; B03 deployed-version contract probes are complete with
sanitized fixtures at `b02/fixtures/probe-results.md`. The B12.2a.1 gate passed
`npm run test:db` 213/213 against a disposable PostgreSQL 18.6, applying all
twelve migrations from empty in its scratch databases and exercising the
migration upgrade path. `npm run db:verify` still cannot run in this shell
because the Docker daemon is unavailable (`postgres:16-alpine` cannot be started,
`psql` not on PATH — a missing local tool, not a passing gate).

## Staff web redesign (issue #173, 2026-12-30)

Every staff screen uses one stylesheet (`apps/web/app/globals.css`) and shared
components. Approvals and cases show the list beside the open item; Home leads
with waiting requests and changes the core never confirmed. Accounts and savings
applications moved onto the customer's page; their old addresses redirect there.
Deployed to the reference VPS on 2026-12-30 as `c7b826b`, with the Keycloak
sign-in theme (#174). On the VPS: smoke, auth, web sign-in (maker and checker)
and J1–J6 without core writes (46/46) pass. Not yet done there: sending a savings
application or a new customer from the web form and following it to the core.

Faults found and fixed with it:

- The savings application form posted to a route that does not exist
  (`/customers/{id}/savings-applications`), so it could never be submitted from
  the web. It now uses `/savings-applications`, with a page test through the
  real route.
- New-customer and savings forms sent `yyyy-MM-dd` dates while declaring
  `dd MM yyyy` by default. They now declare the format they send.
- A customer's savings page listed every customer's applications.
- Customer search called the core banking system on every keystroke.

What is left is in `docs/09-Implementation/25-Pending_Work.md`.

## Staff screens completed (issues #179, #181, #183, #185, 2026-12-30)

Merged as PRs #180, #182, #184 and #186, and deployed to the reference VPS on
2026-12-30 as `746a4ed`, after an encrypted backup. Synthetic data only; no run is
a CI pass. On the VPS: `smoke.sh` and `auth-smoke.sh` (14) pass,
`web-login-smoke.sh` 15/15, J1–J6 46/46 without CBA writes, and 15 read-only
checks of the new routes, including refusals for another tenant, a maker on the
audit trail and an anonymous caller. All 54 existing requests took their reason
from the audit trail.

- **#179:** withdraw and assign with a staff list, the reason on a request, a
  customer's cases, and buttons that follow permissions. Migration 0016.
- **#181:** checking and settling an unconfirmed change, and the audit trail.
  `/enquire` and `/resolve` are now in the contract.
- **#183:** notifications list, read only. Migration 0017.
- **#185:** offices, legal forms and the current phone number read through the
  adapter (probed read-only on the synthetic core), and a list of reasons per
  institution. Migration 0018.

Not done: no institution has approved a list of reasons, so staff type them.
Offices, legal forms and the masked phone number were read through the deployed
API, but nobody has yet used the new screens in a browser on the VPS. No change
there is unconfirmed, so settling one has only been tried locally.

## Blocked

- **B08b** Keycloak realm and OIDC session: needs a running identity provider.
- **B09** and the remaining CBA-derived work: gated on B03 probes being complete (B03 probes done; write implementation remains gated on B04 contracts).
- **B05b** `external_links` table and CBA-owned field mapping (issue #80, branch `feature/B04-onboarding-savings-contract`): implemented migration `0013_external_links.sql` linking TOVARYN records (operational_request, case_record) to CBA-side identifiers (client, savings_account) with copy registration (source_system, source_entity_type, source_entity_id, source_updated_at, copied_at, freshness_status) per LDM §3/§11/§13 and Data_Ownership_Model §31. Added `client.create` and `savings.application.create` to `CBA_CAPABILITIES` in `@tovaryn/contracts`. Added `x-cba-owned: true` extensions to CBA-owned fields in `ClientOnboardingCreate` and `SavingsApplicationCreate` OpenAPI schemas. Migration test added to `tests/db/migrations.test.mjs`. **No CBA write path implemented — external link registry only.**
- **B12.2b** audit retention deletion/archival: decision register D15 must supply
  durations and the append-only/operator-role design must be reviewed before a
  deletion job is enabled. B12.2a configuration, holds and status are implemented.
  The proposed boundary is ADR-0013 and the B12.2b design; both are
  proposed/draft, not accepted. The B12.2a.1 eligibility clock correction is
  implemented; deletion must use the same `recorded_at` clock.
- **B27b.2** business-event triggers and known-vs-provisional timing: the
  request workflow emits audit/outbox events (B13c) and approve has an HTTP
  route, but nothing executes an approved request or creates an operation
  lifecycle (Known gap 1), and recipient/consent policy is **D16**.
- **B28b / full B28** metrics, dashboards, alert routing, unknown-outcome and
  auth-denial signals and core-banking adapter health: B17/B26 are not built and
  there is no CBA health source. B28a only provides a one-shot
  notification-worker snapshot.

## Boundaries

- The CBA remains authoritative for client, account, product and financial
  records. TOVARYN owns workflow, approval, request, case, audit and integration
  metadata only.
- Adapter write methods exist but no CBA write path is wired end to end. No funds movement, ledger posting, automatic
  activation, KYC approval or compliance conclusion exists.
- See `docs/09-Implementation/22-CBA_Independent_Build_Sequence.md` for the order
  and `docs/09-Implementation/16-IDE_Build_Handoff.md` for the stage gate.
